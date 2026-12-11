import {
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  equalDirectorDraftValue,
  isDirectorThreeSceneRequest,
  MUSIC_STORYBOARD_SHADER_KEYS,
  MUSIC_TRANSITION_STYLES,
  sanitizeStoryboardShader,
} from '@prism-reel/shared';
import type {
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicStoryboardSection,
  MusicVisualBackgroundImage,
  MusicVisualCoverAsset,
  MusicVisualScene,
  MusicVisualStoryboard,
  ThemePalette,
} from '@prism-reel/shared';
import {
  buildRuleBasedStoryboard,
  compressImageToCoverDataUrl,
  computeSmartCoverPlacement,
  detectAudioSections,
  extractCoverPaletteFromImage,
  generateProceduralCoverDataUrl,
  loadImageFromDataUrl,
  loadThreeModule,
  evaluateStoryboardAtTime,
  sceneUsesThree,
  observeDirectorImage,
  renderSceneThumbnail,
  resolveAnchorCoordinates,
  resolveCoverAsset,
  resolveStoryboardConfig,
} from '@/engine';
import { runAgentCoverAdvice, runAgentMusicRequest, runAgentStoryboardPlan } from '@/utils';
import { applyStudioCoverSettings, pauseStudioStoryboard } from './studio-media-tools';
import { waitForDirectorOperation } from '@/utils/modules/agent-turn-runner';
import { formatStoryboardSectionBackground } from '../../../utils/format-helpers';
import type { StudioCoverStoryboardInputs, StudioStoryboardOptions } from '@/types';

/**
 * 管理封面解码、智能择位与分镜生成。通过序号丢弃已过期的异步结果。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioCoverStoryboard = (inputs: StudioCoverStoryboardInputs) => {
  const { liveCover, activeStoryboardSectionId } = inputs;
  const liveStoryboard = computed<MusicVisualStoryboard>(() =>
    resolveStoryboardConfig(inputs.liveScene.value.storyboard)
  );
  const hasActiveStoryboard = computed<boolean>(
    () => liveStoryboard.value.enabled && liveStoryboard.value.sections.length > 0
  );
  const activeStoryboardSection = computed<MusicStoryboardSection | null>(() => {
    if (!hasActiveStoryboard.value) {
      return null;
    }
    return (
      liveStoryboard.value.sections.find((item) => item.id === activeStoryboardSectionId.value) ??
      liveStoryboard.value.sections[0] ??
      null
    );
  });
  const activeStoryboardSummary = computed<string>(() => {
    const section = activeStoryboardSection.value;
    return section ? `${section.label} · ${formatStoryboardSectionBackground(section)}` : '';
  });
  const isPlanningStoryboard = ref(false);
  const storyboardStatusMessage = ref('');
  const isResolvingCover = ref(false);
  const coverStatusMessage = ref('');
  const coverCandidates = shallowRef<MusicCoverCandidate[]>([]);
  let loadedCoverImage: HTMLImageElement | null = null;
  let loadedCoverDataUrl = '';
  let coverDecodeSeq = 0;
  let coverResolveSeq = 0;
  let storyboardPlanSeq = 0;
  let resumingStoryboardSeq: number | undefined;

  /**
   * 用场景绑定的位图更新项目缩略图。原图未解码或截帧失败时保留已保存的封面。
   */
  const buildProjectThumbnailPatch = (scene: MusicVisualScene): { coverDataUrl?: string } => {
    const backgroundImage = inputs.getBackgroundImageForScene(scene);
    if (scene.shaderId === 'image-backdrop' && !backgroundImage) return {};

    const coverDataUrl = renderSceneThumbnail(scene, 480, 300, backgroundImage);
    return coverDataUrl ? { coverDataUrl } : {};
  };

  /**
   * 异步同步封面图像解码缓存（非响应式普通变量，绝不污染 60fps rAF 渲染循环）
   */
  const syncCoverImageCache = async (dataUrl: string): Promise<HTMLImageElement | null> => {
    const trimmed = dataUrl.trim();
    if (!trimmed) {
      coverDecodeSeq += 1;
      loadedCoverImage = null;
      loadedCoverDataUrl = '';
      return null;
    }
    if (trimmed === loadedCoverDataUrl && loadedCoverImage) {
      return loadedCoverImage;
    }

    const seq = ++coverDecodeSeq;
    const img = await loadImageFromDataUrl(trimmed);
    if (seq !== coverDecodeSeq) {
      return null;
    }
    loadedCoverImage = img;
    loadedCoverDataUrl = img ? trimmed : '';
    if (img && liveCover.value.enabled) {
      inputs.requestStaticRedraw();
    }
    return img;
  };

  /**
   * 压缩封面图并萃取暗场协调色板，确保落盘 SQLite 体积紧凑且离线导出零外部依赖
   */
  const prepareCompressedCoverPayload = async (
    rawDataUrl: string
  ): Promise<{ dataUrl: string; image: HTMLImageElement; extractedPalette?: ThemePalette } | null> => {
    const rawImg = await loadImageFromDataUrl(rawDataUrl);
    if (!rawImg) {
      return null;
    }
    const compressedUrl = compressImageToCoverDataUrl(rawImg, 640, 0.86) || rawDataUrl;
    const finalImg = compressedUrl === rawDataUrl ? rawImg : ((await loadImageFromDataUrl(compressedUrl)) ?? rawImg);
    const extractedPalette = extractCoverPaletteFromImage(finalImg) ?? undefined;
    return {
      dataUrl: compressedUrl,
      image: finalImg,
      ...(extractedPalette ? { extractedPalette } : {}),
    };
  };

  /**
   * 结合当前 WebGL2/Canvas 实拍九宫格亮度分布，向 AI 导演或离线构图引擎求解最佳封面落位与形态
   */
  const resolveSmartPlacementForCurrentStage = async (
    scene = inputs.liveScene.value,
    modelId: string | null = null,
    signal?: AbortSignal
  ) => {
    const metrics = inputs.stageEngine
      ? inputs.stageEngine.sampleCompositionMetrics(
          inputs.previewTimeSec,
          inputs.resolveAudioFrameAt(inputs.previewTimeSec, false),
          scene,
          inputs.buildForegroundOverlay(),
          1
        )
      : null;

    const baselineAdvice = computeSmartCoverPlacement(scene, inputs.hasActiveLyrics.value, metrics);
    const readyModel = inputs.resolveReadyModelProfile(modelId);
    if (!readyModel) {
      return baselineAdvice;
    }

    const aiAdvice = await runAgentCoverAdvice(
      {
        type: 'music-cover-advise',
        requestId: `cover-advise-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        modelId: readyModel.id,
        currentScene: inputs.cloneSceneDraft(scene),
        audioContext: inputs.buildAgentAudioContext(),
        hasLyrics: inputs.hasActiveLyrics.value,
        ...(metrics ? { compositionMetrics: metrics } : {}),
      },
      6_500,
      signal
    );

    if (!aiAdvice) {
      return baselineAdvice;
    }

    // 抖音竖屏安全区硬性守卫：即便模型建议偏右，仍按安全区锚点坐标兜底，绝不遮挡平台交互栏
    const safeCoords =
      scene.aspectRatio === '9:16' && scene.safeAreaPreset === 'douyin'
        ? resolveAnchorCoordinates(
            aiAdvice.placement.anchor === 'top-right' ? 'top-left' : aiAdvice.placement.anchor,
            scene.aspectRatio,
            scene.safeAreaPreset,
            aiAdvice.style
          )
        : { xRatio: aiAdvice.placement.xRatio, yRatio: aiAdvice.placement.yRatio };

    return {
      ...aiAdvice,
      placement: {
        ...aiAdvice.placement,
        xRatio: safeCoords.xRatio,
        yRatio: safeCoords.yRatio,
        reason: aiAdvice.placement.reason || baselineAdvice.placement.reason,
      },
    };
  };

  /**
   * 准备封面像素、构图和署名，供面板与导演在保存时使用。
   */
  const prepareStudioCover = async (
    scene: MusicVisualScene,
    modelId: string | null,
    allowOnline: boolean,
    signal?: AbortSignal
  ) => {
    const project = inputs.activeProject.value;
    if (!project?.audio || !inputs.hasRealAudioTrack.value) return null;
    const trackTitle = inputs.liveTrackTitle.value || project.name;
    const artist = inputs.liveArtist.value;
    const advice = await resolveSmartPlacementForCurrentStage(scene, modelId, signal);
    signal?.throwIfAborted();
    const request = window.electronAPI?.musicVisual?.resolveCover({
      localPath: project.audio.localPath,
      trackTitle,
      artist,
      durationSec: inputs.analyzedDurationSec.value || project.audio.durationSec,
      ...(advice.moodQuery ? { moodKeywords: advice.moodQuery } : {}),
      allowOnline,
    });
    const resolved = request ? await (signal ? waitForDirectorOperation(request, signal) : request) : null;
    signal?.throwIfAborted();
    const primary = resolved?.primary;
    const prepared = await prepareCompressedCoverPayload(
      primary?.dataUrl || generateProceduralCoverDataUrl(trackTitle, artist, scene.palette)
    );
    if (!prepared) return null;
    const cover: MusicVisualCoverAsset = {
      enabled: true,
      source: primary?.dataUrl ? primary.source : 'procedural',
      dataUrl: prepared.dataUrl,
      style: advice.style,
      placementMode: 'auto-ai',
      placement: advice.placement,
      ...(primary?.attribution ? { attribution: primary.attribution } : {}),
      ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
    };
    return {
      cover,
      image: prepared.image,
      candidates: resolved?.candidates ?? [],
      message: resolved?.message ?? '已生成本地程序艺术封套',
    };
  };

  /**
   * 手动启用智能封面。仅当前项目的最新请求可以写入工作区。
   */
  const handleEnableSmartCover = async (): Promise<void> => {
    if (!inputs.hasRealAudioTrack.value || !inputs.hasFirstFrameRendered.value || isResolvingCover.value) return;
    const seq = ++coverResolveSeq;
    const projectId = inputs.activeProject.value?.id;
    isResolvingCover.value = true;
    coverStatusMessage.value = '正在感知当前画布光影暗区并寻找适配封面…';
    try {
      const result = await prepareStudioCover(inputs.liveScene.value, null, true);
      if (!result || seq !== coverResolveSeq || projectId !== inputs.activeProject.value?.id) return;
      loadedCoverImage = result.image;
      loadedCoverDataUrl = result.cover.dataUrl;
      coverCandidates.value = result.candidates;
      coverStatusMessage.value = result.message;
      const nextScene = { ...inputs.liveScene.value, cover: result.cover };
      inputs.liveScene.value = nextScene;
      await inputs.commitProjectPatchNow({ scene: nextScene, ...buildProjectThumbnailPatch(nextScene) });
    } catch {
      if (seq === coverResolveSeq) coverStatusMessage.value = '智能封面匹配遇到异常，可重试或直接点击「本地换图」';
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
        inputs.requestStaticRedraw();
      }
    }
  };

  /**
   * 一键关闭智能封面，回到最纯净的 WebGL2 光影舞台
   */
  const handleDisableCover = async (): Promise<void> => {
    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...prevScene,
      cover: {
        ...currentCover,
        enabled: false,
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      ...buildProjectThumbnailPatch(nextScene),
    });
  };

  /**
   * 依据当前最新画布内容重新执行 AI 构图择位（切换着色器、画幅或安全区后随时一键重算）
   */
  const handleRecomputeCoverPlacement = async (): Promise<void> => {
    if (!liveCover.value.enabled || isResolvingCover.value) {
      return;
    }
    const seq = ++coverResolveSeq;
    isResolvingCover.value = true;
    try {
      const advice = await resolveSmartPlacementForCurrentStage();
      if (seq !== coverResolveSeq || !inputs.activeProject.value) {
        return;
      }
      const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
      const nextCover: MusicVisualCoverAsset = {
        ...resolveCoverAsset(prevScene.cover),
        enabled: true,
        style: advice.style,
        placementMode: 'auto-ai',
        placement: advice.placement,
      };
      const nextScene: MusicVisualScene = {
        ...prevScene,
        cover: nextCover,
      };
      inputs.liveScene.value = nextScene;
      inputs.requestStaticRedraw();
      await inputs.commitProjectPatchNow({ scene: nextScene });
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
        inputs.requestStaticRedraw();
      }
    }
  };

  /**
   * 切换智能封面前景融合形态（3D 悬浮卡 / 真封面黑胶 / 电影徽标）
   */
  const handleSelectCoverStyle = async (style: MusicCoverStyle): Promise<void> => {
    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const currentCover = resolveCoverAsset(prevScene.cover);
    if (!currentCover.enabled || currentCover.style === style) {
      return;
    }
    const nextScene = applyStudioCoverSettings(inputs.liveScene.value, { style });
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 手动切换智能封面落位锚点（立即按画幅与安全区计算防越界坐标）
   */
  const handleSelectCoverAnchor = async (anchor: MusicCoverAnchor): Promise<void> => {
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    if (!currentCover.enabled) {
      return;
    }
    const nextScene = applyStudioCoverSettings(inputs.liveScene.value, { anchor });
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 实时微调智能封面尺寸缩放比例并防抖落盘
   */
  const handleUpdateCoverScale = (scale: number): void => {
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    if (!currentCover.enabled) {
      return;
    }
    const nextScene = applyStudioCoverSettings(inputs.liveScene.value, { scale });
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    inputs.scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 从候选封面条中一键切换当前封面并重算封面协调配色
   */
  const handleSelectCoverCandidate = async (candidate: MusicCoverCandidate): Promise<void> => {
    const projectId = inputs.activeProject.value?.id ?? '';
    if (!projectId) {
      return;
    }
    const seq = ++coverResolveSeq;
    const prepared = await prepareCompressedCoverPayload(candidate.dataUrl);
    if (!prepared || seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    loadedCoverImage = prepared.image;
    loadedCoverDataUrl = prepared.dataUrl;
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        enabled: true,
        source: candidate.source,
        dataUrl: prepared.dataUrl,
        ...(candidate.attribution ? { attribution: candidate.attribution } : {}),
        ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene }, projectId);
  };

  /**
   * 响应用户输入中/英文意境关键词在免 Key Openverse CC 图库重新搜索候选封面
   */
  const handleSearchCover = async (query: string): Promise<void> => {
    const coverApi = window.electronAPI?.musicVisual;
    if (!coverApi?.searchCover || isResolvingCover.value) {
      return;
    }
    const seq = ++coverResolveSeq;
    isResolvingCover.value = true;
    coverStatusMessage.value = '正在免 Key Openverse CC 图库检索意境封面…';
    try {
      const result = await coverApi.searchCover({
        query,
        trackTitle: inputs.liveTrackTitle.value || inputs.activeProject.value?.name || '',
        artist: inputs.liveArtist.value,
        limit: 4,
      });
      if (seq !== coverResolveSeq) {
        return;
      }
      coverStatusMessage.value = result.message;
      if (result.candidates.length > 0) {
        coverCandidates.value = result.candidates;
        if (result.primary) {
          await handleSelectCoverCandidate(result.primary);
        }
      }
    } catch {
      if (seq === coverResolveSeq) {
        coverStatusMessage.value = '当前无法连接 Openverse 意境图库，请检查网络或使用「本地换图」';
      }
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
      }
    }
  };

  /**
   * 读取用户选择的本地自定义封面图片（JPG/PNG/WebP），压缩后本地持久化并即时应用
   */
  const handleUploadCustomCover = async (file: File): Promise<void> => {
    const projectId = inputs.activeProject.value?.id ?? '';
    if (!projectId) {
      return;
    }
    const seq = ++coverResolveSeq;
    const rawUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
    if (seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    if (!rawUrl) {
      coverStatusMessage.value = '读取本地图片失败，请选择有效的 JPG / PNG / WebP 图片';
      return;
    }

    const prepared = await prepareCompressedCoverPayload(rawUrl);
    if (seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    if (!prepared) {
      coverStatusMessage.value = '图片解码失败，请更换一张本地封面图';
      return;
    }

    loadedCoverImage = prepared.image;
    loadedCoverDataUrl = prepared.dataUrl;
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        enabled: true,
        source: 'custom',
        dataUrl: prepared.dataUrl,
        ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
      },
    };
    delete nextScene.cover?.attribution;
    inputs.liveScene.value = nextScene;
    coverStatusMessage.value = `已载入本地封面：${file.name}`;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene }, projectId);
  };

  /**
   * 可选将当前封面萃取的深暗协调色板一键同步到舞台背景与强调色（绝不自动强行覆盖用户调色）
   */
  const handleApplyCoverPalette = async (): Promise<void> => {
    const extracted = liveCover.value.extractedPalette;
    if (!extracted) {
      return;
    }
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      palette: { ...extracted },
    };
    inputs.liveScene.value = nextScene;
    coverStatusMessage.value = '已将封面主色调同步至当前舞台色板';
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      ...buildProjectThumbnailPatch(nextScene),
    });
  };

  /**
   * 校验每份曲目源码。使用相同源码的段落共用一次编译和最多两次反思。
   * 单份源码无法修复时，仅该源码关联的段落采用离线视觉补丁。
   */
  const validateStoryboardShaders = async (
    plan: MusicVisualStoryboard,
    baseline: MusicVisualStoryboard,
    scene: MusicVisualScene,
    modelId: string,
    signal?: AbortSignal,
    options?: StudioStoryboardOptions
  ): Promise<MusicVisualStoryboard> => {
    options?.onStatus?.('正在编译校验曲目专属着色器…');
    const engine = inputs.stageEngine;
    const customShaders: Record<string, string> = {};
    const compiled = new Map<string, string | undefined>();
    for (const key of MUSIC_STORYBOARD_SHADER_KEYS) {
      const original = sanitizeStoryboardShader(plan.customShaders?.[key]);
      if (!engine || !original) continue;
      if (!compiled.has(original)) {
        let shader = original;
        let result = engine.compileCustomShader(shader);
        for (let attempt = 1; !result.ok && attempt <= 2; attempt += 1) {
          options?.onStatus?.(`正在修复曲目专属着色器（第 ${attempt} 次）…`);
          const repair = await runAgentMusicRequest(
            {
              type: 'studio-reflect',
              studioId: 'music-visual',
              kind: 'code-compile',
              requestId: `storyboard-repair-${crypto.randomUUID()}`,
              modelId,
              originalPrompt: options?.prompt || plan.summary || '保持当前曲目的专属分镜美学。',
              currentScene: scene,
              failedShader: shader,
              compileError: result.error ?? 'WebGL2 编译失败。',
              attempt,
            },
            { signal }
          ).catch(() => null);
          signal?.throwIfAborted();
          const repaired = sanitizeStoryboardShader(repair?.patch?.customFragmentShader);
          if (repaired) {
            shader = repaired;
            result = engine.compileCustomShader(shader);
          }
        }
        compiled.set(original, result.ok ? shader : undefined);
      }
      const ready = compiled.get(original);
      if (ready) customShaders[key] = ready;
    }

    const paired = MUSIC_STORYBOARD_SHADER_KEYS.filter((key) => key in customShaders);
    if (!paired.length) {
      return { ...baseline, summary: '专属着色器未通过编译，已使用安全的离线分镜。' };
    }
    const fallbackById = new Map(baseline.sections.map((section) => [section.id, section.scenePatch.shaderId]));
    return {
      ...plan,
      customShaders,
      sections: plan.sections.map((section) => {
        const { customShaderKey, ...patch } = section.scenePatch;
        const onlyMain = paired.length === 1 && !plan.customShaders?.chorus && paired[0] === 'main';
        const key = customShaderKey ?? 'main';
        return {
          ...section,
          scenePatch:
            customShaders[key] || onlyMain
              ? { ...patch, shaderId: 'custom', customShaderKey: onlyMain ? 'main' : key }
              : { ...patch, shaderId: fallbackById.get(section.id) ?? 'prism-aurora' },
        };
      }),
    };
  };

  /**
   * 依据真实音频和当前背景选择分镜模式。图片只从本项目解码，模型只负责运镜与画面表达。
   */
  const prepareStudioStoryboard = async (
    scene: MusicVisualScene,
    modelId: string | null,
    signal?: AbortSignal,
    options?: StudioStoryboardOptions
  ): Promise<MusicVisualStoryboard | null> => {
    const track = inputs.audioPlayer.track;
    const projectId = inputs.activeProject.value?.id;
    if (!inputs.hasRealAudioTrack.value || !track || !projectId) return null;

    options?.onStatus?.('正在分析曲式能量段…');
    const sections = detectAudioSections(track, inputs.liveTrim.value, inputs.liveLyrics.value);
    if (!sections.length) return null;
    const prompt = options?.prompt ?? '';
    const requestedMode = options?.mode;
    const assets = inputs.projectImageAssets.value;
    const keepOriginal =
      /(?:保持|保留|不要换|不换|别换|只用).{0,9}(?:原图|这张|背景图|图片)|(?:原图|背景图|图片).{0,7}(?:不变|别换|不要换)/.test(
        prompt
      );
    const preserveSettings = /(?:设置|参数).{0,5}(?:不变|保持原样|别改|不要改)/.test(prompt);
    const allowMultipleImages =
      !keepOriginal &&
      !options?.requiredImageAssetId &&
      /(?:多图|多张图|两张图|几张图|轮换图片|切换图片|图片混剪)/.test(prompt);
    const original = scene.backgroundImage;
    const targetId = options?.requiredImageAssetId ?? original?.assetId;
    const imageMode =
      Boolean(targetId) &&
      (Boolean(options?.requiredImageAssetId) ||
        keepOriginal ||
        requestedMode === 'image-cinema' ||
        scene.shaderId === 'image-backdrop');
    const model = inputs.resolveReadyModelProfile(modelId);
    const mode = imageMode
      ? 'image-cinema'
      : scene.shaderId === 'custom-3d' || requestedMode === 'song-custom-3d' || isDirectorThreeSceneRequest(prompt)
        ? 'song-custom-3d'
        : 'song-custom';
    const imageList = imageMode
      ? [
          ...assets.filter((asset) => asset.assetId === targetId),
          ...assets.filter((asset) => asset.assetId !== targetId),
        ]
          .filter((asset) => allowMultipleImages || asset.assetId === targetId)
          .slice(0, 4)
      : [];
    const targetAsset = imageList.find((asset) => asset.assetId === targetId);
    const primaryImage: MusicVisualBackgroundImage | undefined =
      original?.assetId === targetId
        ? original
        : targetAsset
          ? {
              ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
              assetId: targetAsset.assetId,
              fileName: targetAsset.fileName,
              width: targetAsset.width,
              height: targetAsset.height,
              attribution: targetAsset.attribution,
            }
          : undefined;
    const workingScene: MusicVisualScene =
      mode === 'image-cinema' && primaryImage
        ? { ...scene, shaderId: 'image-backdrop', backgroundImage: primaryImage }
        : scene;
    const baseline = buildRuleBasedStoryboard(workingScene, sections);
    if (mode === 'image-cinema' && primaryImage) {
      baseline.imageAssets = [primaryImage];
      for (const section of baseline.sections) {
        const camera = section.scenePatch.backgroundImagePatch;
        section.scenePatch = preserveSettings
          ? {
              shaderId: 'image-backdrop',
              backgroundImagePatch: {
                assetId: primaryImage.assetId,
                drift: camera?.drift,
                beatZoom: camera?.beatZoom,
                panParallax: camera?.panParallax,
              },
            }
          : { ...section.scenePatch, backgroundImagePatch: { ...camera, assetId: primaryImage.assetId } };
      }
    }
    if (!model) return baseline;

    options?.onStatus?.(mode === 'song-custom' ? '正在构思整曲视觉剧本与编写专属着色器…' : '正在编排整曲视觉与转场…');
    const primaryBitmap = imageMode && targetId ? await inputs.syncBackgroundImageCache(projectId, targetId) : null;
    signal?.throwIfAborted();
    const plan = await runAgentStoryboardPlan(
      {
        type: 'music-storyboard-plan',
        requestId: `storyboard-${crypto.randomUUID()}`,
        modelId: model.id,
        currentScene: workingScene,
        audioContext: inputs.buildAgentAudioContext(),
        detectedSections: sections,
        storyboardMode: mode,
        projectAssets: imageList,
        imageObservation:
          primaryBitmap && targetId
            ? (observeDirectorImage(primaryBitmap, targetId, workingScene) ?? undefined)
            : undefined,
        directorPrompt: options?.prompt,
      },
      mode === 'image-cinema' ? 30_000 : 90_000,
      signal
    );
    signal?.throwIfAborted();
    if (!plan?.enabled || !plan.sections.length) return baseline;
    if (mode === 'song-custom-3d') {
      const spec = workingScene.custom3dScene ?? plan.custom3dScene;
      if (!spec || !inputs.stageEngine) return baseline;
      const firstScene = evaluateStoryboardAtTime(
        { ...workingScene, storyboard: plan },
        plan.sections[0]!.startSec
      ).activeScene;
      const meta = { trackTitle: inputs.liveTrackTitle.value, artist: inputs.liveArtist.value };
      options?.onStatus?.('正在试渲染 3D 分镜舞台…');
      let candidate: MusicVisualScene = { ...firstScene, shaderId: 'custom-3d', custom3dScene: spec };
      let compiled = await inputs.stageEngine.compileCustom3DScene(candidate, meta);
      for (let attempt = 1; !workingScene.custom3dScene && !compiled.ok && attempt <= 2; attempt += 1) {
        signal?.throwIfAborted();
        const repair = await runAgentMusicRequest(
          {
            type: 'studio-reflect',
            studioId: 'music-visual',
            kind: 'scene-3d-compile',
            requestId: `storyboard-three-${crypto.randomUUID()}`,
            modelId: model.id,
            originalPrompt: options?.prompt ?? '保留当前歌曲的 3D 舞台设计。',
            failedScene: candidate.custom3dScene!,
            compileError: compiled.error ?? '3D 分镜无法渲染。',
            currentScene: workingScene,
            attempt,
          },
          { signal }
        ).catch(() => null);
        if (repair?.patch?.custom3dScene && inputs.stageEngine) {
          candidate = { ...candidate, custom3dScene: repair.patch.custom3dScene };
          compiled = await inputs.stageEngine.compileCustom3DScene(candidate, meta);
        }
      }
      signal?.throwIfAborted();
      if (!compiled.ok) return { ...baseline, summary: '3D 舞台未通过试渲染，已保留安全分镜。' };
      return {
        ...plan,
        ...(workingScene.custom3dScene ? {} : { custom3dScene: candidate.custom3dScene }),
      };
    }
    if (mode === 'song-custom')
      return validateStoryboardShaders(plan, baseline, workingScene, model.id, signal, options);
    if (mode !== 'image-cinema' || !primaryImage) return plan;

    const usedImages = new Set(plan.sections.map((section) => section.scenePatch.backgroundImagePatch?.assetId));
    const imageAssets: MusicVisualBackgroundImage[] = [primaryImage];
    for (const asset of imageList) {
      if (asset.assetId === targetId || !usedImages.has(asset.assetId)) continue;
      const bitmap = await inputs.syncBackgroundImageCache(projectId, asset.assetId);
      signal?.throwIfAborted();
      if (bitmap)
        imageAssets.push({
          ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
          assetId: asset.assetId,
          fileName: asset.fileName,
          width: asset.width,
          height: asset.height,
          attribution: asset.attribution,
        });
    }
    return {
      ...plan,
      imageAssets,
      sections: plan.sections.map((section, index) => {
        const baselineCamera = baseline.sections[index]?.scenePatch.backgroundImagePatch;
        const camera = section.scenePatch.backgroundImagePatch;
        const assetId = imageAssets.find((image) => image.assetId === camera?.assetId)?.assetId ?? primaryImage.assetId;
        return {
          ...section,
          scenePatch: preserveSettings
            ? {
                shaderId: 'image-backdrop',
                backgroundImagePatch: {
                  assetId,
                  drift: camera?.drift ?? baselineCamera?.drift,
                  beatZoom: camera?.beatZoom ?? baselineCamera?.beatZoom,
                  panParallax: camera?.panParallax ?? baselineCamera?.panParallax,
                },
              }
            : {
                ...section.scenePatch,
                shaderId: 'image-backdrop',
                backgroundImagePatch: { ...baselineCamera, ...camera, assetId },
              },
        };
      }),
    };
  };

  /**
   * 基于真实音频离线能量曲线切分歌曲结构段，并调用 AI 导演（或零模型离线能量导演）一键编排整曲情绪分镜
   */
  const handleGenerateStoryboard = async (): Promise<void> => {
    if (!inputs.hasRealAudioTrack.value || !inputs.audioPlayer.track || isPlanningStoryboard.value) {
      return;
    }

    const seq = ++storyboardPlanSeq;
    isPlanningStoryboard.value = true;
    storyboardStatusMessage.value = '正在离线分析曲目低频能量曲线与鼓点边界…';

    try {
      await inputs.loadModels(true).catch(() => undefined);
      if (seq !== storyboardPlanSeq || !inputs.activeProject.value) return;
      const finalStoryboard = await prepareStudioStoryboard(inputs.liveScene.value, null, undefined, {
        onStatus: (message) => {
          if (seq === storyboardPlanSeq) storyboardStatusMessage.value = message;
        },
      });
      if (!finalStoryboard || seq !== storyboardPlanSeq || !inputs.activeProject.value) return;

      const nextScene: MusicVisualScene = {
        ...inputs.cloneSceneDraft(inputs.liveScene.value),
        storyboard: finalStoryboard,
      };
      inputs.liveScene.value = nextScene;
      storyboardStatusMessage.value =
        finalStoryboard.advisor === 'ai-director'
          ? `AI 导演已完成 ${finalStoryboard.sections.length} 段整曲分镜编排，点击段落即可直达切景预览`
          : `已按离线能量与鼓点编排 ${finalStoryboard.sections.length} 段分镜，点击段落即可预览与调整转场`;

      inputs.renderStageAt(inputs.previewTimeSec, inputs.isPlaying.value);
      await inputs.commitProjectPatchNow({
        scene: nextScene,
        ...buildProjectThumbnailPatch(nextScene),
      });
    } catch {
      if (seq === storyboardPlanSeq) {
        storyboardStatusMessage.value = '整曲分镜编排遇到异常，请稍后重试';
      }
    } finally {
      if (seq === storyboardPlanSeq) {
        isPlanningStoryboard.value = false;
      }
    }
  };

  /**
   * 关闭整曲情绪分镜，恢复单场景基准舞台配置
   */
  const handleDisableStoryboard = async (): Promise<void> => {
    const nextScene = pauseStudioStoryboard(inputs.liveScene.value);
    inputs.liveScene.value = nextScene;
    activeStoryboardSectionId.value = null;
    storyboardStatusMessage.value = '';
    inputs.directorBaseFeedback.value = '';
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      ...buildProjectThumbnailPatch(nextScene),
    });
  };

  /**
   * 先在当前项目中恢复分镜引用的位图，再持久化启用状态。切换项目或更换分镜后忽略迟到结果。
   */
  const handleResumeStoryboard = async (): Promise<void> => {
    const projectId = inputs.activeProject.value?.id;
    const scene = inputs.liveScene.value;
    const storyboard = scene.storyboard;
    const seq = storyboardPlanSeq;
    if (
      !projectId ||
      !inputs.hasRealAudioTrack.value ||
      !storyboard?.sections.length ||
      storyboard.enabled ||
      isPlanningStoryboard.value ||
      resumingStoryboardSeq === seq
    )
      return;

    const isCurrent = () =>
      seq === storyboardPlanSeq &&
      inputs.activeProject.value?.id === projectId &&
      inputs.hasRealAudioTrack.value &&
      equalDirectorDraftValue(storyboard, inputs.liveScene.value.storyboard);

    resumingStoryboardSeq = seq;
    storyboardStatusMessage.value = '';
    try {
      const assetIds = new Set(storyboard.imageAssets?.map((image) => image.assetId));
      if (scene.shaderId === 'image-backdrop' && scene.backgroundImage) {
        assetIds.add(scene.backgroundImage.assetId);
      }
      if (assetIds.size) {
        storyboardStatusMessage.value = '正在加载分镜引用的本地图片…';
        const images = await Promise.all([...assetIds].map((id) => inputs.syncBackgroundImageCache(projectId, id)));
        if (!isCurrent()) return;
        if (images.some((image) => !image)) {
          storyboardStatusMessage.value = '分镜引用的本地图片缺失或无法读取，请恢复原素材或重新编排分镜。';
          return;
        }
      }

      const enabledStoryboard = { ...storyboard, enabled: true };
      if (sceneUsesThree({ ...scene, storyboard: enabledStoryboard })) {
        try {
          await loadThreeModule();
        } catch {
          if (isCurrent()) storyboardStatusMessage.value = '无法加载 3D 舞台，请稍后重试。';
          return;
        }
        if (!isCurrent()) return;
      }
      const next = { ...inputs.liveScene.value, storyboard: enabledStoryboard };
      const saved = await inputs.commitProjectPatchNow({ scene: next, ...buildProjectThumbnailPatch(next) }, projectId);
      if (!isCurrent()) return;
      if (!saved) {
        storyboardStatusMessage.value = '未能保存分镜恢复结果，请重试。';
        return;
      }
      inputs.liveScene.value = { ...inputs.liveScene.value, storyboard: enabledStoryboard };
      storyboardStatusMessage.value = '';
      inputs.directorBaseFeedback.value = '已重新启用原有分镜。';
      inputs.requestStaticRedraw();
    } finally {
      if (resumingStoryboardSeq === seq) resumingStoryboardSeq = undefined;
    }
  };

  /**
   * 点击分镜段落直达对应时间点预览（暂停态自动跨过入段转场窗，立即展示该段完整视觉）
   */
  const handleSeekStoryboardSection = (section: MusicStoryboardSection): void => {
    const sections = liveStoryboard.value.sections;
    const idx = sections.findIndex((item) => item.id === section.id);
    const span = Math.max(0.2, section.endSec - section.startSec);
    const settledOffset = idx > 0 ? Math.min(section.transitionSec + 0.12, span * 0.45) : Math.min(0.4, span * 0.2);
    const targetSec = inputs.isPlaying.value
      ? section.startSec
      : Math.min(section.endSec - 0.08, section.startSec + settledOffset);
    inputs.handleSeekTo(targetSec);
  };

  /**
   * 循环切换指定分镜段落的入段双着色器转场效果（溶解 → 闪切 → 推拉）并持久化
   */
  const handleCycleStoryboardTransition = async (sectionId: string): Promise<void> => {
    const current = resolveStoryboardConfig(inputs.liveScene.value.storyboard);
    if (!current.enabled || current.sections.length === 0) {
      return;
    }

    const nextSections = current.sections.map((section) => {
      if (section.id !== sectionId) {
        return section;
      }
      const curIdx = MUSIC_TRANSITION_STYLES.indexOf(section.transition);
      const nextTransition = MUSIC_TRANSITION_STYLES[(curIdx + 1) % MUSIC_TRANSITION_STYLES.length] ?? 'crossfade';
      return {
        ...section,
        transition: nextTransition,
      };
    });

    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      storyboard: {
        ...current,
        sections: nextSections,
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 从底部极简情绪分镜条一键唤起右侧「AI 增强」控制抽屉
   */
  const handleOpenStoryboardControl = (): void => {
    inputs.activePopover.value = null;
    inputs.isAiEnhanceDrawerOpen.value = true;
  };
  return {
    liveCover,
    prepareStudioCover,
    prepareStudioStoryboard,
    liveStoryboard,
    hasActiveStoryboard,
    activeStoryboardSection,
    activeStoryboardSummary,
    isPlanningStoryboard,
    storyboardStatusMessage,
    activeStoryboardSectionId,
    isResolvingCover,
    coverStatusMessage,
    coverCandidates,
    get loadedCoverImage() {
      return loadedCoverImage;
    },
    set loadedCoverImage(value) {
      loadedCoverImage = value;
    },
    get loadedCoverDataUrl() {
      return loadedCoverDataUrl;
    },
    set loadedCoverDataUrl(value) {
      loadedCoverDataUrl = value;
    },
    get coverDecodeSeq() {
      return coverDecodeSeq;
    },
    set coverDecodeSeq(value) {
      coverDecodeSeq = value;
    },
    get coverResolveSeq() {
      return coverResolveSeq;
    },
    set coverResolveSeq(value) {
      coverResolveSeq = value;
    },
    get storyboardPlanSeq() {
      return storyboardPlanSeq;
    },
    set storyboardPlanSeq(value) {
      storyboardPlanSeq = value;
    },
    syncCoverImageCache,
    handleEnableSmartCover,
    handleDisableCover,
    handleRecomputeCoverPlacement,
    handleSelectCoverStyle,
    handleSelectCoverAnchor,
    handleUpdateCoverScale,
    handleSelectCoverCandidate,
    handleSearchCover,
    handleUploadCustomCover,
    handleApplyCoverPalette,
    handleGenerateStoryboard,
    handleDisableStoryboard,
    handleResumeStoryboard,
    handleSeekStoryboardSection,
    handleCycleStoryboardTransition,
    handleOpenStoryboardControl,
  };
};
