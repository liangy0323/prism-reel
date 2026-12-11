import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type {
  MusicAssetAttribution,
  MusicProjectImageAssetSummary,
  MusicVisualProject,
  MusicVisualScene,
} from '@prism-reel/shared';

import { loadImageFromBytes } from '@/engine';
import type { ComposerAttachment } from '@/types';

/**
 * 单个制作会话最多常驻内存的已解码背景位图数量（LRU 淘汰时自动保护当前正在渲染的场景图片）
 */
const MAX_DECODED_IMAGE_CACHE_SIZE = 12;

/**
 * 项目受控本地图片背景资产的依赖集合
 */
export interface UseStudioBackgroundAssetsDeps {
  activeProject: ShallowRef<MusicVisualProject | null>;
  liveScene: Ref<MusicVisualScene>;
  requestStaticRedraw: () => void;
  /**
   * 可选字节解码器注入（默认使用引擎内 `loadImageFromBytes`，单元测试可注入模拟解码器）
   */
  decodeImageBytes?: (bytes: Uint8Array, mimeType: string) => Promise<HTMLImageElement | null>;
}

/**
 * 安全读取主进程音乐视效 IPC 桥接（兼容纯 Node 测试或非桌面浏览器预览态）
 */
const getMusicVisualApi = () => (typeof window !== 'undefined' ? window.electronAPI?.musicVisual : undefined);

/**
 * 构造按项目与受控资产 ID 唯一隔离的缓存键
 */
export const buildBackgroundAssetCacheKey = (projectId: string, assetId: string): string =>
  `${projectId.trim()}:${assetId.trim()}`;

/**
 * 管理音乐视效制作页的受控本地图片背景资产列表与按 `projectId:assetId` 精确索引的非响应式位图缓存
 *
 * 严格遵循性能铁律与状态隔离原则：
 * - 全部已解码 `HTMLImageElement` 存放在普通 JS `Map`（非 Vue 响应式），按 `${projectId}:${assetId}` 精确查询；
 * - **导入附件 ≠ 切换舞台背景**：导入并预解码新图片只会存入该图片专属槽位，绝不覆盖当前正在展示的背景位图，也不触发舞台重绘；
 * - 预览、缩略图与导出均必须按目标场景快照的 `projectId + scene.backgroundImage.assetId` 精确取图；
 * - 仅当解码完成的目标恰好是当前打开项目且为当前 `liveScene` 正在使用的 `image-backdrop` 资产时，才请求静态重绘。
 */
export const useStudioBackgroundAssets = (deps: UseStudioBackgroundAssetsDeps) => {
  const projectImageAssets = shallowRef<MusicProjectImageAssetSummary[]>([]);
  const decodeBytes = deps.decodeImageBytes ?? loadImageFromBytes;

  const state: {
    decodedImages: Map<string, HTMLImageElement>;
    inFlightDecodes: Map<string, Promise<HTMLImageElement | null>>;
    sessionEpoch: number;
    listSeq: number;
    memoryMeta: Map<string, MusicProjectImageAssetSummary>;
  } = {
    decodedImages: new Map(),
    inFlightDecodes: new Map(),
    sessionEpoch: 0,
    listSeq: 0,
    memoryMeta: new Map(),
  };

  /**
   * 同步更新项目资产清单中的单条记录（去重并保持最新在前）
   */
  const upsertProjectAsset = (asset: MusicProjectImageAssetSummary): void => {
    const others = projectImageAssets.value.filter((item) => item.assetId !== asset.assetId);
    projectImageAssets.value = [asset, ...others];
  };

  /**
   * 返回当前正在舞台渲染中的受控背景缓存键（用于 LRU 淘汰保护与按需重绘判定）
   */
  const getActiveSceneCacheKey = (): string => {
    const projectId = deps.activeProject.value?.id ?? '';
    const scene = deps.liveScene.value;
    if (!projectId || scene.shaderId !== 'image-backdrop') {
      return '';
    }
    const assetId = scene.backgroundImage?.assetId?.trim() ?? '';
    return assetId ? buildBackgroundAssetCacheKey(projectId, assetId) : '';
  };

  /**
   * 活跃分镜涉及的全部镜头在播放期间常驻，避免导入新图后把中间段落淘汰。
   */
  const getActiveStoryboardCacheKeys = (): string[] => {
    const projectId = deps.activeProject.value?.id;
    const storyboard = deps.liveScene.value.storyboard;
    if (!projectId || !storyboard?.enabled) return [];
    return (storyboard.imageAssets ?? []).map(({ assetId }) => buildBackgroundAssetCacheKey(projectId, assetId));
  };

  /**
   * 向非响应式 LRU 缓存写入位图，超出容量时优先淘汰最久未用的非活跃图片
   */
  const putDecodedImage = (key: string, image: HTMLImageElement): void => {
    if (state.decodedImages.has(key)) {
      state.decodedImages.delete(key);
    }
    state.decodedImages.set(key, image);

    if (state.decodedImages.size <= MAX_DECODED_IMAGE_CACHE_SIZE) {
      return;
    }

    const activeKeys = new Set([getActiveSceneCacheKey(), ...getActiveStoryboardCacheKeys()]);
    for (const candidateKey of state.decodedImages.keys()) {
      if (state.decodedImages.size <= MAX_DECODED_IMAGE_CACHE_SIZE) {
        break;
      }
      if (candidateKey === key || activeKeys.has(candidateKey) || state.memoryMeta.has(candidateKey)) {
        continue;
      }
      state.decodedImages.delete(candidateKey);
    }
  };

  /**
   * 按目标场景快照与项目 ID 精确读取已解码的背景位图（零响应式读取，供 60fps 舞台、缩略图与导出任务使用）
   *
   * @param scene 目标场景快照（只有 `shaderId === 'image-backdrop'` 且具备有效 `assetId` 时才会返回位图）
   * @param projectId 可选归属项目 ID；省略时取当前打开的项目 ID
   */
  const getBackgroundImageForScene = (
    scene: MusicVisualScene,
    projectId: string = deps.activeProject.value?.id ?? ''
  ): HTMLImageElement | null => {
    if (!projectId || scene.shaderId !== 'image-backdrop') {
      return null;
    }
    const assetId = scene.backgroundImage?.assetId?.trim() ?? '';
    if (!assetId) {
      return null;
    }
    const key = buildBackgroundAssetCacheKey(projectId, assetId);
    const cached = state.decodedImages.get(key) ?? null;
    if (cached) {
      // 刷新 LRU 热度，确保活跃版本与常用对比版本不被淘汰。
      state.decodedImages.delete(key);
      state.decodedImages.set(key, cached);
    }
    return cached;
  };

  /**
   * 清理非内存预览态的位图缓存（切项目或卸载时释放大图内存，不影响磁盘持久化资产）
   */
  const clearLoadedBackgroundImage = (): void => {
    state.sessionEpoch += 1;
    state.inFlightDecodes.clear();
    for (const key of Array.from(state.decodedImages.keys())) {
      if (!state.memoryMeta.has(key)) {
        state.decodedImages.delete(key);
      }
    }
  };

  /**
   * 按项目 ID 与受控资产 ID 读取并解码背景图片到专属槽位；绝不污染其他资产的缓存槽位
   *
   * 仅当目标资产恰好是当前打开项目且当前 `liveScene` 正在使用的图片背景时，才请求一次静态重绘。
   *
   * @param projectId 归属项目 ID
   * @param assetId 受控图片资产 ID
   */
  const syncBackgroundImageCache = async (projectId: string, assetId: string): Promise<HTMLImageElement | null> => {
    const normalizedProjectId = projectId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedProjectId || !normalizedAssetId) {
      return null;
    }

    const cacheKey = buildBackgroundAssetCacheKey(normalizedProjectId, normalizedAssetId);
    const existing = state.decodedImages.get(cacheKey);
    if (existing) {
      putDecodedImage(cacheKey, existing);
      if (getActiveSceneCacheKey() === cacheKey || getActiveStoryboardCacheKeys().includes(cacheKey)) {
        deps.requestStaticRedraw();
      }
      return existing;
    }

    const pending = state.inFlightDecodes.get(cacheKey);
    if (pending) {
      return pending;
    }

    const api = getMusicVisualApi();
    if (!api?.readImageAsset) {
      return null;
    }

    const epoch = state.sessionEpoch;
    const decodeTask = (async (): Promise<HTMLImageElement | null> => {
      try {
        const payload = await api.readImageAsset({ projectId: normalizedProjectId, assetId: normalizedAssetId });
        const decoded = await decodeBytes(payload.data, payload.mimeType);
        if (epoch !== state.sessionEpoch || deps.activeProject.value?.id !== normalizedProjectId) {
          return null;
        }
        if (!decoded) {
          return null;
        }

        putDecodedImage(cacheKey, decoded);
        upsertProjectAsset({
          assetId: payload.assetId,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          width: payload.width,
          height: payload.height,
          byteLength: payload.byteLength,
          ...(payload.attribution ? { attribution: { ...payload.attribution } } : {}),
        });

        if (getActiveSceneCacheKey() === cacheKey || getActiveStoryboardCacheKeys().includes(cacheKey)) {
          deps.requestStaticRedraw();
        }
        return decoded;
      } catch {
        return null;
      }
    })();

    state.inFlightDecodes.set(cacheKey, decodeTask);
    void decodeTask.finally(() => {
      if (state.inFlightDecodes.get(cacheKey) === decodeTask) {
        state.inFlightDecodes.delete(cacheKey);
      }
    });
    return decodeTask;
  };

  /**
   * 打开或切换项目时，加载可用素材列表及当前舞台和分镜引用的位图。
   */
  const hydrateBackgroundAssetsForProject = async (project: MusicVisualProject): Promise<void> => {
    const seq = ++state.listSeq;
    projectImageAssets.value = [];
    clearLoadedBackgroundImage();

    const api = getMusicVisualApi();
    if (api?.listImageAssets) {
      try {
        const listed = await api.listImageAssets(project.id);
        if (seq !== state.listSeq || deps.activeProject.value?.id !== project.id) {
          return;
        }
        projectImageAssets.value = listed;
      } catch {
        // 列表读取异常不阻塞制作页进入。
      }
    } else {
      const memEntries: MusicProjectImageAssetSummary[] = [];
      for (const [key, meta] of state.memoryMeta.entries()) {
        if (key.startsWith(`${project.id}:`)) {
          memEntries.push(meta);
        }
      }
      projectImageAssets.value = memEntries;
    }

    const assets = new Set(
      (project.scene.storyboard?.enabled ? (project.scene.storyboard.imageAssets ?? []) : []).map(
        (image) => image.assetId
      )
    );
    if (project.scene.backgroundImage && project.scene.shaderId === 'image-backdrop') {
      assets.add(project.scene.backgroundImage.assetId);
    }
    await Promise.all([...assets].map((assetId) => syncBackgroundImageCache(project.id, assetId)));
  };

  /**
   * 将通用输入框传来的单个图片附件校验落盘并真解码验证到该图片专属缓存槽位
   *
   * 注意：本方法只负责资产准备与校验，**绝不切换当前已应用的舞台背景，也不触发舞台重绘**。
   */
  const importImageAttachmentToProject = async (
    projectId: string,
    attachment: ComposerAttachment,
    attribution?: MusicAssetAttribution
  ): Promise<{ asset: MusicProjectImageAssetSummary; image: HTMLImageElement }> => {
    const api = getMusicVisualApi();

    if (api?.importImageAsset) {
      let summary: MusicProjectImageAssetSummary;
      if (attachment.localPath) {
        summary = await api.importImageAsset({
          projectId,
          sourcePath: attachment.localPath,
          fileName: attachment.name,
          ...(attribution ? { attribution } : {}),
        });
      } else if (attachment.file) {
        const buf = await attachment.file.arrayBuffer();
        summary = await api.importImageAsset({
          projectId,
          bytes: new Uint8Array(buf),
          fileName: attachment.name,
          ...(attribution ? { attribution } : {}),
        });
      } else {
        throw new Error(`无法读取图片「${attachment.name}」，请通过「选文件」重新选择本地图片。`);
      }

      upsertProjectAsset(summary);
      const decoded = await syncBackgroundImageCache(projectId, summary.assetId);
      if (!decoded) {
        throw new Error(`图片「${summary.fileName}」解码失败，无法渲染到舞台，请更换有效的 PNG / JPG / WebP 图片。`);
      }
      return { asset: summary, image: decoded };
    }

    // 纯 Web 预览调试兜底（无 Electron 主进程桥接时仅在当前会话内存中解码，同样严格按 projectId:assetId 隔离）
    if (!attachment.file) {
      throw new Error('纯浏览器调试模式无法直接按磁盘路径读取图片，请通过「选文件」或拖拽上传图片文件。');
    }

    const buf = await attachment.file.arrayBuffer();
    const decoded = await decodeBytes(new Uint8Array(buf), attachment.file.type || 'image/png');
    if (!decoded) {
      throw new Error(`图片「${attachment.name}」无法解码，请更换有效的 PNG / JPG / WebP 图片。`);
    }

    const assetId = `memimg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const mimeType: MusicProjectImageAssetSummary['mimeType'] =
      attachment.mimeType === 'image/jpeg' || attachment.mimeType === 'image/webp' ? attachment.mimeType : 'image/png';
    const summary: MusicProjectImageAssetSummary = {
      assetId,
      fileName: attachment.name,
      mimeType,
      width: decoded.naturalWidth,
      height: decoded.naturalHeight,
      byteLength: attachment.size,
      ...(attribution ? { attribution: { ...attribution } } : {}),
    };
    const cacheKey = buildBackgroundAssetCacheKey(projectId, assetId);
    state.memoryMeta.set(cacheKey, summary);
    putDecodedImage(cacheKey, decoded);
    upsertProjectAsset(summary);
    return { asset: summary, image: decoded };
  };

  /**
   * 卸载页面时作废在途异步加载并释放全部位图引用
   */
  const disposeBackgroundAssets = (): void => {
    state.listSeq += 1;
    state.sessionEpoch += 1;
    state.inFlightDecodes.clear();
    state.decodedImages.clear();
    state.memoryMeta.clear();
    projectImageAssets.value = [];
  };

  const hasLoadedBackgroundImage: ComputedRef<boolean> = computed(
    () => deps.liveScene.value.shaderId === 'image-backdrop' && Boolean(deps.liveScene.value.backgroundImage?.assetId)
  );

  return {
    projectImageAssets,
    hasLoadedBackgroundImage,
    getBackgroundImageForScene,
    syncBackgroundImageCache,
    hydrateBackgroundAssetsForProject,
    importImageAttachmentToProject,
    clearLoadedBackgroundImage,
    disposeBackgroundAssets,
  };
};
