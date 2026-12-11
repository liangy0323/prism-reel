import { equalDirectorDraftValue, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prism-reel/shared';
import { computeSmartCoverPlacement, createPostFxForPreset, resolveLyricScale, resolvePostFxConfig } from '@/engine';
import type {
  MusicPostFxConfig,
  MusicVisualScene,
  MusicDirectorScenePatch,
  MusicProjectImageAssetSummary,
} from '@prism-reel/shared';

/**
 * 判断当前草稿是否完整匹配历史版本，包含封面、字幕、分镜与背景图署名。
 * 旧版快照省略的后期字段继续按引擎默认值解释，高频编辑优先比较常用滑块。
 */
export const matchesDirectorVersion = (snapshot: MusicVisualScene, live: MusicVisualScene): boolean => {
  if (snapshot === live) return true;
  if (snapshot.intensity !== live.intensity || snapshot.speed !== live.speed || snapshot.lyricScale !== live.lyricScale)
    return false;
  return (
    equalDirectorDraftValue(snapshot, live, 'postFx') &&
    (snapshot.postFx === live.postFx ||
      equalDirectorDraftValue(resolvePostFxConfig(snapshot.postFx), resolvePostFxConfig(live.postFx)))
  );
};

/**
 * 判断历史版本是否对应当前舞台。恢复旧版时保留的暂停分镜只影响后续编辑，不接管舞台。
 */
export const matchesRestoredDirectorScene = (snapshot: MusicVisualScene, live: MusicVisualScene): boolean => {
  if (matchesDirectorVersion(snapshot, live)) return true;
  return (
    !snapshot.storyboard?.enabled &&
    live.storyboard?.enabled === false &&
    matchesDirectorVersion(snapshot, { ...live, storyboard: snapshot.storyboard })
  );
};

/**
 * 合并后期预设和手动控制值。切换预设时先采用该档的默认参数。
 */
export const applyStudioPostFx = (base: MusicVisualScene, patch: Partial<MusicPostFxConfig>): MusicPostFxConfig =>
  resolvePostFxConfig({
    ...(patch.preset ? createPostFxForPreset(patch.preset) : resolvePostFxConfig(base.postFx)),
    ...patch,
  });

/**
 * 校正歌词与水印控制值，使导演和手动面板写入相同的场景字段。
 */
export const applyStudioSceneText = (
  scene: MusicVisualScene,
  patch: Pick<MusicDirectorScenePatch, 'lyricScale' | 'lyricOffsetSec' | 'channelWatermark'>
): MusicVisualScene => ({
  ...scene,
  ...(patch.lyricScale !== undefined ? { lyricScale: resolveLyricScale(patch.lyricScale) } : {}),
  ...(patch.lyricOffsetSec !== undefined ? { lyricOffsetSec: Math.max(-10, Math.min(10, patch.lyricOffsetSec)) } : {}),
  ...(patch.channelWatermark !== undefined ? { channelWatermark: patch.channelWatermark.trim().slice(0, 40) } : {}),
});

/**
 * 手动调整和导演共用画幅归约。画幅改变时根据新舞台比例重新计算自动封面的位置。
 */
export const applyStudioAspectRatio = (
  scene: MusicVisualScene,
  aspectRatio: MusicVisualScene['aspectRatio'],
  hasLyrics: boolean
): MusicVisualScene => {
  if (aspectRatio === scene.aspectRatio) return scene;
  const result = { ...scene, aspectRatio };
  if (result.cover?.enabled && result.cover.placementMode === 'auto-ai') {
    result.cover = { ...result.cover, placement: computeSmartCoverPlacement(result, hasLyrics).placement };
  }
  return result;
};

/**
 * 将 AI 导演返回的结构化场景补丁安全合并到当前场景快照
 *
 * - 支持程序化着色器、自定义 GLSL 与内置本地图片背景（`image-backdrop`）；
 * - 若宿主已明确确认目标背景素材 `requiredBackgroundAssetId`，当模型返回冲突替代着色器（如 `ink-landscape`）
 *   或不一致的 `assetId` 时严格拒绝补丁并说明原因，绝不静默用程序画面顶替用户指定的图片；
 * - 校验图片背景引用的 `assetId` 必须真实存在于当前项目已导入资产或已有背景中，杜绝虚构素材 ID。
 */
export const mergeDirectorPatchIntoScene = (
  base: MusicVisualScene,
  patch: MusicDirectorScenePatch,
  prompt: string,
  cloneScene: (scene: MusicVisualScene) => MusicVisualScene,
  projectAssets: readonly MusicProjectImageAssetSummary[] = [],
  preferredAssetId?: string,
  requiredBackgroundAssetId?: string,
  hasLyrics = false
): { scene: MusicVisualScene | null; invalidReason?: string } => {
  const cloned = cloneScene(base);

  // 1. 强约束校验：本轮用户已明确指定目标图片作背景时，严禁接受冲突的替代着色器或错误素材 ID
  if (requiredBackgroundAssetId) {
    const requiredAsset = projectAssets.find((item) => item.assetId === requiredBackgroundAssetId);
    const requiredLabel =
      requiredAsset?.fileName ??
      (base.backgroundImage?.assetId === requiredBackgroundAssetId ? base.backgroundImage.fileName : '指定图片');

    if (patch.shaderId !== undefined && patch.shaderId !== 'image-backdrop') {
      return {
        scene: null,
        invalidReason: `本轮已明确指定使用图片「${requiredLabel}」作为背景，但模型返回了替代程序化场景（${patch.shaderId}），已拒绝该冲突补丁并保留原画面。`,
      };
    }

    if (patch.customFragmentShader) {
      return {
        scene: null,
        invalidReason: `本轮已明确指定使用图片「${requiredLabel}」作为背景，但模型返回了自定义着色器源码，已拒绝该冲突补丁并保留原画面。`,
      };
    }

    if (patch.backgroundImage?.assetId && patch.backgroundImage.assetId !== requiredBackgroundAssetId) {
      return {
        scene: null,
        invalidReason: `模型引用的图片素材（${patch.backgroundImage.assetId}）与本轮指定的「${requiredLabel}」不一致，已拒绝该冲突补丁并保留原画面。`,
      };
    }
  }

  const requestsImageBackdrop =
    Boolean(requiredBackgroundAssetId) || patch.shaderId === 'image-backdrop' || patch.backgroundImage !== undefined;
  const nextShaderId = requestsImageBackdrop && !patch.shaderId ? 'image-backdrop' : (patch.shaderId ?? base.shaderId);

  let nextBackgroundImage = cloned.backgroundImage;

  if (nextShaderId === 'image-backdrop') {
    const requestedAssetId =
      patch.backgroundImage?.assetId ??
      requiredBackgroundAssetId ??
      base.backgroundImage?.assetId ??
      preferredAssetId ??
      '';
    if (!requestedAssetId) {
      return {
        scene: null,
        invalidReason: '当前项目尚未导入可用背景图片，请先通过输入框「选文件」或拖入本地图片。',
      };
    }

    const matchedAsset = projectAssets.find((item) => item.assetId === requestedAssetId);
    const sameAsCurrent = base.backgroundImage?.assetId === requestedAssetId;
    if (!matchedAsset && !sameAsCurrent) {
      return {
        scene: null,
        invalidReason: '导演引用的图片素材未在当前项目中找到，已保留原画面。请先导入目标图片后重试。',
      };
    }

    const baseBg = sameAsCurrent && base.backgroundImage ? base.backgroundImage : null;
    const bgPatch = patch.backgroundImage ?? {};
    const preservedAttribution = matchedAsset?.attribution ?? baseBg?.attribution;
    nextBackgroundImage = {
      ...baseBg,
      assetId: requestedAssetId,
      fileName: matchedAsset?.fileName ?? baseBg?.fileName ?? 'image.png',
      width: matchedAsset?.width ?? baseBg?.width ?? 1920,
      height: matchedAsset?.height ?? baseBg?.height ?? 1080,
      fitMode: bgPatch.fitMode ?? baseBg?.fitMode ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.fitMode,
      focalX: bgPatch.focalX ?? baseBg?.focalX ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalX,
      focalY: bgPatch.focalY ?? baseBg?.focalY ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalY,
      zoom: bgPatch.zoom ?? baseBg?.zoom ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.zoom,
      dim: bgPatch.dim ?? baseBg?.dim ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.dim,
      blur: bgPatch.blur ?? baseBg?.blur ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.blur,
      drift: bgPatch.drift ?? baseBg?.drift ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.drift,
      beatZoom: bgPatch.beatZoom ?? baseBg?.beatZoom ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.beatZoom,
      panParallax: bgPatch.panParallax ?? baseBg?.panParallax ?? DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.panParallax,
      ...(preservedAttribution ? { attribution: { ...preservedAttribution } } : {}),
    };
  }

  const nextCustomShader =
    nextShaderId === 'custom' ? (patch.customFragmentShader ?? base.customFragmentShader) : undefined;

  const merged: MusicVisualScene = {
    ...cloned,
    shaderId: nextShaderId,
    palette: {
      ...base.palette,
      ...(patch.palette ?? {}),
    },
    intensity: patch.intensity ?? base.intensity,
    speed: patch.speed ?? base.speed,
    foregroundMode: patch.foregroundMode ?? base.foregroundMode,
    lyricStyle: patch.lyricStyle ?? base.lyricStyle,
    ...(patch.postFx ? { postFx: applyStudioPostFx(base, patch.postFx) } : {}),
  };

  if (nextCustomShader) {
    merged.customFragmentShader = nextCustomShader;
  } else {
    delete merged.customFragmentShader;
  }

  if (nextShaderId === 'custom-3d') {
    const spec = patch.custom3dScene ?? base.custom3dScene;
    if (!spec) return { scene: null, invalidReason: '3D 舞台缺少完整场景描述。' };
    merged.custom3dScene = spec;
    if (patch.custom3dScene && patch.foregroundMode === undefined) merged.foregroundMode = 'minimal-cinema';
  } else {
    delete merged.custom3dScene;
  }

  if (nextBackgroundImage) {
    merged.backgroundImage = nextBackgroundImage;
  } else {
    delete merged.backgroundImage;
  }

  const next = applyStudioSceneText(
    applyStudioAspectRatio(merged, patch.aspectRatio ?? base.aspectRatio, hasLyrics),
    patch
  );
  return {
    scene: matchesDirectorVersion(base, next) ? base : { ...next, moodPrompt: prompt.trim() || base.moodPrompt },
  };
};
