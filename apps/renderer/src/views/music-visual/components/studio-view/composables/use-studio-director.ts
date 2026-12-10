import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS } from '@prism-reel/shared';
import type {
  AgentChatHistoryTurn,
  AgentMusicAudioContext,
  MusicAssetAttribution,
  MusicCoverCandidate,
  MusicDirectorMessage,
  MusicDirectorScenePatch,
  MusicDirectorShaderStatus,
  MusicProjectImageAssetSummary,
  MusicTransitionStyle,
  MusicVisualBackgroundImage,
  MusicVisualScene,
} from '@prism-reel/shared';

import { confirmDialog } from '@/composables/use-confirm';
import { renderSceneThumbnail } from '@/engine';
import type {
  ComposerAttachment,
  ComposerSubmitPayload,
  PendingStudioDirectorPrompt,
  StudioDirectorInputs,
} from '@/types';
import { AgentRequestError, cancelAgentRequest, runAgentMusicRequest, toIpcPayload } from '@/utils';

/**
 * 宿主侧对本轮指令“是否明确要求使用某张本地图片作背景”的消歧结果
 */
export type ExplicitImageBackgroundIntent =
  | { kind: 'none' }
  | { kind: 'target'; assetId: string; fileName: string }
  | { kind: 'ambiguous'; candidates: MusicProjectImageAssetSummary[] };

/**
 * 安全读取主进程音乐视效 IPC 桥接（兼容纯 Node 测试或非桌面浏览器预览态）
 */
const getMusicVisualApi = () => (typeof window !== 'undefined' ? window.electronAPI?.musicVisual : undefined);

/**
 * 格式化主进程/IPC 异常文案，剥离远程调用前缀
 */
const formatDirectorError = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) {
    const cleaned = error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
    return cleaned || fallback;
  }
  return fallback;
};

/**
 * 将 `data:image/...;base64,...` 转换为浏览器 `File` 对象，供免 Key 意境配图走受控资产导入闭环
 */
const dataUrlToImageFile = (dataUrl: string, rawTitle: string): File => {
  const matched = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!matched) {
    throw new Error('候选配图数据格式不受支持，无法设为舞台背景。');
  }
  const mimeType = matched[1]!.toLowerCase();
  const binaryStr = atob(matched[2]!);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
  const safeBase =
    rawTitle
      .replace(/[<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, '-')
      .trim()
      .slice(0, 40) || 'suggested-backdrop';
  return new File([bytes], `${safeBase}.${ext}`, { type: mimeType });
};

/**
 * 比较两份图片背景配置是否存在实质差异
 */
const isSameBackgroundImage = (
  left: MusicVisualBackgroundImage | undefined,
  right: MusicVisualBackgroundImage | undefined
): boolean => {
  if (!left && !right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  return (
    left.assetId === right.assetId &&
    left.fitMode === right.fitMode &&
    Math.abs(left.focalX - right.focalX) < 1e-4 &&
    Math.abs(left.focalY - right.focalY) < 1e-4 &&
    Math.abs(left.zoom - right.zoom) < 1e-4 &&
    Math.abs(left.dim - right.dim) < 1e-4 &&
    Math.abs(left.blur - right.blur) < 1e-4 &&
    Math.abs(left.drift - right.drift) < 1e-4 &&
    Math.abs(left.beatZoom - right.beatZoom) < 1e-4 &&
    Math.abs(left.panParallax - right.panParallax) < 1e-4
  );
};

/**
 * 允许发往外部图库的摄影氛围词。模型建议和项目上下文仅用于匹配这些预定义词组。
 */
const EXTERNAL_MOOD_QUERY_MAP: readonly [RegExp, string][] = [
  [/午夜|深夜|暗夜|凌晨|黑夜|夜色|失眠|寂寞|night|midnight/i, 'midnight atmospheric dark moody'],
  [/雨|暴雨|梅雨|烟雨|雨滴|窗|rain|drizzle/i, 'rainy night window reflection'],
  [/海|深海|海浪|潮汐|海岸|月海|ocean|sea|wave/i, 'moonlight ocean waves atmospheric'],
  [/樱|樱花|落花|花瓣|春|sakura|cherry/i, 'cherry blossom night soft light'],
  [/星|星空|银河|宇宙|黑洞|流星|star|galaxy|cosmos/i, 'starry night sky nebula'],
  [/日落|落日|黄昏|晚霞|夕阳|余晖|sunset|dusk|golden/i, 'golden hour sunset clouds'],
  [/赛博|霓虹|电音|都市|街头|城市|cyber|neon|city/i, 'neon city street night bokeh'],
  [/森林|山|云|雾|风|清晨|forest|mountain|mist/i, 'misty mountain forest landscape'],
  [/江南|古风|国风|水墨|竹|月|ink|bamboo|ancient/i, 'misty mountain lake ink aesthetic'],
  [/黑胶|咖啡|爵士|慵懒|复古|vinyl|lofi|jazz|retro/i, 'warm vintage ambient lighting'],
  [/雪|冬|冰|极光|snow|winter|aurora/i, 'winter snowfall aurora night'],
  [/孤独|回忆|思念|梦|温柔|治愈|爱|恋|心动|等待|dream|memory|lonely|love/i, 'dreamy minimalist twilight soft light'],
];

/**
 * 判断用户是否明确拒绝联网搜图或限定仅使用本地素材
 */
export const isNetworkSearchRejectedPrompt = (prompt: string): boolean => {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return false;
  }
  return (
    /(?:不要|别|不用|禁止|无需|不需要|拒绝|关闭).{0,8}(?:联网|在线|网络|网上|外部|互联网|上网|外网)/i.test(trimmed) ||
    /(?:离线(?:模式|处理|搜索|搜图|搜|查找|找)|别用网图|不要网图)/.test(trimmed) ||
    /(?:仅|只)(?:允许|能)?(?:在|从|使用|用)?(?:本地|当前项目|项目(?:内|里|中)|已导入)/.test(trimmed) ||
    /(?:在|从)(?:本地(?:图库|素材库|文件夹)?|(?:当前)?项目)(?:里|内|中)?\s*(?:搜索|搜|查找|找|选)/.test(trimmed) ||
    /(?:不要|别|不用|不需要|无需|先不|暂时不).{0,6}(?:搜(?:索|图)?|找(?:图|新图|配图|图片|背景图)?|推荐(?:图|配图))/i.test(
      trimmed
    )
  );
};

/**
 * 把模型建议和项目上下文映射为预定义英文词组，外部查询仅由这些词组组成。
 */
export const buildSanitizedExternalSearchQuery = (
  modelSuggestedQuery: string | undefined,
  contextHints: readonly string[]
): string => {
  const combined = [modelSuggestedQuery, ...contextHints].filter(Boolean).join(' ');
  const phrases = EXTERNAL_MOOD_QUERY_MAP.filter(([pattern]) => pattern.test(combined))
    .slice(0, 2)
    .map(([, phrase]) => phrase);
  return phrases.length > 0 ? `${phrases.join(' ')} cinematic` : 'cinematic atmospheric dark minimal aesthetic';
};

/**
 * 判断用户指令是否明确表达“移除图片 / 切回程序化着色器”
 *
 * 优先级原则：当用户明确指代图片附件或本地图片（如「换成这张山水图做背景」「用这张霓虹图做背景」）时，
 * 山水/霓虹等词汇属于对图片内容的描述，绝不应误判为切回程序着色器；
 * 仅在用户明确移除图片、拒绝使用照片或显式要求程序着色器时才返回 true。
 */
const isRejectingImageBackgroundPrompt = (prompt: string, hasExplicitImageReference: boolean): boolean => {
  if (
    /(?:不要用?|别用|不用|取消|去掉|移除|撤掉|删掉|换掉).{0,8}(?:这张图|那张图|当前图|图片背景|图片|照片|原图|底图)|(?:不要|别|不用)换背景/i.test(
      prompt
    )
  ) {
    return true;
  }

  if (
    /(?:换成|改成|切回|切换到|改用|使用).{0,16}(?:程序(?:化)?(?:背景|着色器)?|着色器|shader|webgl|自定义\s*glsl|内置(?:预设|场景|着色器))/i.test(
      prompt
    )
  ) {
    return true;
  }

  // 若句子里包含对图片附件或本地图片的明确指代（如「换成这张山水图做背景」），禁止用流派名词覆盖图片约束。
  if (hasExplicitImageReference) {
    return false;
  }

  return /(?:换成|改成|切回|切换到|改用).{0,10}(?:极光|水墨|山水|霓虹|雨街|星云|黑洞|云海|熔金)/i.test(prompt);
};

/**
 * 判断用户指令是否明确指代了具体图片或图片素材（如「这张山水图」「那张霓虹图」「第一张」「刚导入的图」）
 */
const hasDirectImageReferenceInPrompt = (
  prompt: string,
  attachedImageAssetIds: readonly string[],
  candidateAssets: readonly MusicProjectImageAssetSummary[]
): boolean => {
  if (attachedImageAssetIds.length > 0) {
    return true;
  }
  if (matchUniqueCandidateAsset(prompt, candidateAssets)) {
    return true;
  }
  return /(?:这|那|该|刚导入的?|上传的?|附加的?)(?:一)?(?:张|幅|个)?[^\s，。！？,!?]{0,8}(?:图(?:片)?|照片|原图|底图|封面)|第\s*[1-4一二三四]\s*张/i.test(
    prompt
  );
};

/**
 * 判断用户指令是否表达“将某张图片设为/换成舞台背景”的执行意图（过滤纯询问与纯分析）
 */
const isRequestingImageAsBackground = (prompt: string, hasExplicitImageReference: boolean): boolean => {
  const trimmed = prompt.trim();
  if (!trimmed || isRejectingImageBackgroundPrompt(trimmed, hasExplicitImageReference)) {
    return false;
  }
  const hasApplyVerb =
    /(?:设为|作为|当作|当成|用作|做成|做成背景|做背景|当背景|设成|换成|改用|使用|用这|用那|用我|用刚|拿这|铺满|上屏|放到背景|放进背景|贴成背景)/i.test(
      trimmed
    );
  const hasImageOrBackdropNoun =
    /(?:背景|底图|图片|照片|原图|这张|那张|第[一二三四1-4]张|图\s*[1-4A-Za-z]|[^\s]{1,6}图)/i.test(trimmed);
  if (hasApplyVerb && hasImageOrBackdropNoun) {
    return true;
  }
  // 简短命令如“背景换图”“图片背景”
  return /^(?:背景换图|换图|图片背景|原图背景)[！!。.]?$/i.test(trimmed);
};

/**
 * 在候选图片资产中尝试依据文件名、去扩展名或序号唯一消歧用户指代的图片
 */
const matchUniqueCandidateAsset = (
  prompt: string,
  candidates: readonly MusicProjectImageAssetSummary[]
): MusicProjectImageAssetSummary | null => {
  const lowerPrompt = prompt.toLowerCase();
  const byName = candidates.filter((item) => {
    const full = item.fileName.trim().toLowerCase();
    const base = full.replace(/\.[^.]+$/, '').trim();
    if (full && lowerPrompt.includes(full)) {
      return true;
    }
    return base.length >= 2 && lowerPrompt.includes(base);
  });
  if (byName.length === 1) {
    return byName[0]!;
  }

  const ordinalRules: Array<[RegExp, number]> = [
    [/第\s*[1一]\s*张|首张|前一张/, 0],
    [/第\s*[2二]\s*张|第二张/, 1],
    [/第\s*[3三]\s*张|第三张/, 2],
    [/第\s*[4四]\s*张|第四张/, 3],
  ];
  const matchedIndices = new Set<number>();
  for (const [pattern, index] of ordinalRules) {
    if (pattern.test(prompt) && index < candidates.length) {
      matchedIndices.add(index);
    }
  }
  if (matchedIndices.size === 1) {
    const [onlyIndex] = matchedIndices;
    return candidates[onlyIndex!] ?? null;
  }
  return null;
};

/**
 * 判断用户指令是否在明确请求“从免费开源图库搜索 / 找 / 推荐新配图”（严格排除拒绝联网、分析本地图及指代本地文件场景）
 */
export const isExplicitImageSearchRequest = (
  prompt: string,
  attachedImageAssetIds: readonly string[],
  projectAssets: readonly MusicProjectImageAssetSummary[]
): boolean => {
  if (attachedImageAssetIds.length > 0) {
    return false;
  }
  const trimmed = prompt.trim();
  if (!trimmed || isNetworkSearchRejectedPrompt(trimmed)) {
    return false;
  }
  if (matchUniqueCandidateAsset(trimmed, projectAssets)) {
    return false;
  }
  const hasSearchVerb =
    /(?:搜(?:索|一搜|一下|找)?|找(?:一张|几张|个|些|下)?|推荐(?:一张|几张|个|些)?|配(?:一张|几张|个))/i.test(trimmed);
  const hasImageTarget = /(?:图片|配图|背景图|照片|图库|壁纸|素材图|封面图|图(?=[配来给做当]|$))/i.test(trimmed);
  if (!hasSearchVerb || !hasImageTarget) {
    return false;
  }
  if (
    /(?:这张|那张|刚导入|本地|我选的|我发|这个图)/i.test(trimmed) &&
    !/搜(?:索|一下|一搜)|找(?:一张|几张|个|些)/i.test(trimmed)
  ) {
    return false;
  }
  return true;
};

/**
 * 宿主侧解析本轮指令是否明确指定了本地图片背景目标，并在多图指代不明时要求先澄清
 *
 * @param prompt 用户本轮输入文本
 * @param attachedImageAssetIds 本轮刚导入成功的图片资产 ID 列表
 * @param projectAssets 当前项目全部已导入可用的图片资产摘要
 * @param currentScene 当前舞台场景（用于区分“已有背景微调”和“多图切换歧义”）
 * @param pendingClarificationCandidates 最近一次澄清消息向用户展示的有序候选列表（确保回复「第一张」按展示顺序精确匹配）
 */
export const resolveExplicitImageBackgroundIntent = (
  prompt: string,
  attachedImageAssetIds: readonly string[],
  projectAssets: readonly MusicProjectImageAssetSummary[],
  currentScene?: MusicVisualScene,
  pendingClarificationCandidates?: readonly MusicProjectImageAssetSummary[]
): ExplicitImageBackgroundIntent => {
  const clarificationPool =
    pendingClarificationCandidates && pendingClarificationCandidates.length > 0
      ? pendingClarificationCandidates
      : projectAssets;
  const hasExplicitRef = hasDirectImageReferenceInPrompt(prompt, attachedImageAssetIds, clarificationPool);

  if (!isRequestingImageAsBackground(prompt, hasExplicitRef)) {
    return { kind: 'none' };
  }

  // 1. 本轮随消息附加了图片附件：优先按本轮附加顺序消歧
  if (attachedImageAssetIds.length > 0) {
    const attachedAssets = attachedImageAssetIds
      .map((id) => projectAssets.find((item) => item.assetId === id))
      .filter((item): item is MusicProjectImageAssetSummary => Boolean(item));

    if (attachedAssets.length === 1) {
      const only = attachedAssets[0]!;
      return { kind: 'target', assetId: only.assetId, fileName: only.fileName };
    }

    if (attachedAssets.length > 1) {
      const unique = matchUniqueCandidateAsset(prompt, attachedAssets);
      if (unique) {
        return { kind: 'target', assetId: unique.assetId, fileName: unique.fileName };
      }
      return { kind: 'ambiguous', candidates: attachedAssets };
    }

    // 附件已落盘但列表尚未刷新时的兜底绑定
    if (attachedImageAssetIds.length === 1) {
      return { kind: 'target', assetId: attachedImageAssetIds[0]!, fileName: '已导入图片' };
    }
    return { kind: 'none' };
  }

  // 2. 存在待完成的澄清候选列表时，严格按先前展示给用户的顺序解析序号或文件名，不受总素材列表排序变化影响
  if (pendingClarificationCandidates && pendingClarificationCandidates.length > 0) {
    const matchedFromClarification = matchUniqueCandidateAsset(prompt, pendingClarificationCandidates);
    if (matchedFromClarification) {
      return {
        kind: 'target',
        assetId: matchedFromClarification.assetId,
        fileName: matchedFromClarification.fileName,
      };
    }
  }

  // 3. 本轮未附加新图，但用户明确提及使用已导入项目图片作背景
  if (projectAssets.length === 0) {
    return { kind: 'none' };
  }

  const matchedByName = matchUniqueCandidateAsset(prompt, projectAssets);
  if (matchedByName) {
    return { kind: 'target', assetId: matchedByName.assetId, fileName: matchedByName.fileName };
  }

  // 若当前场景已经绑定了一张图片，且用户只是对“这张图/当前原图”提要求，则继续沿用当前背景资产
  if (currentScene?.shaderId === 'image-backdrop' && currentScene.backgroundImage?.assetId) {
    const currentBg = currentScene.backgroundImage;
    const asksToSwitchAnother = /(?:换另一张|换一张|切换成另一张|改用另一张|换图)/i.test(prompt);
    if (!asksToSwitchAnother) {
      return { kind: 'target', assetId: currentBg.assetId, fileName: currentBg.fileName };
    }
  }

  if (projectAssets.length === 1) {
    const only = projectAssets[0]!;
    return { kind: 'target', assetId: only.assetId, fileName: only.fileName };
  }

  return { kind: 'ambiguous', candidates: [...projectAssets] };
};

/**
 * 判断导演合并后的候选场景相对基准场景是否产生了真实的视觉变化（防止无实质变更时误建空版本卡）
 */
export const hasDirectorSceneChanged = (base: MusicVisualScene, candidate: MusicVisualScene): boolean => {
  if (base.shaderId !== candidate.shaderId) {
    return true;
  }
  if ((base.customFragmentShader ?? '') !== (candidate.customFragmentShader ?? '')) {
    return true;
  }
  if (
    candidate.shaderId === 'image-backdrop' &&
    !isSameBackgroundImage(base.backgroundImage, candidate.backgroundImage)
  ) {
    return true;
  }
  if (
    base.palette.bg !== candidate.palette.bg ||
    base.palette.c1 !== candidate.palette.c1 ||
    base.palette.c2 !== candidate.palette.c2 ||
    base.palette.c3 !== candidate.palette.c3 ||
    base.palette.accent !== candidate.palette.accent
  ) {
    return true;
  }
  if (Math.abs(base.intensity - candidate.intensity) >= 1e-3 || Math.abs(base.speed - candidate.speed) >= 1e-3) {
    return true;
  }
  if (base.foregroundMode !== candidate.foregroundMode || base.lyricStyle !== candidate.lyricStyle) {
    return true;
  }
  return false;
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
  requiredBackgroundAssetId?: string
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
    moodPrompt: prompt.trim() || base.moodPrompt,
  };

  if (nextCustomShader) {
    merged.customFragmentShader = nextCustomShader;
  } else {
    delete merged.customFragmentShader;
  }

  if (nextBackgroundImage) {
    merged.backgroundImage = nextBackgroundImage;
  } else {
    delete merged.backgroundImage;
  }

  return { scene: merged };
};

/**
 * 管理导演请求、附件图片导入验证、冲突拦截、GLSL 自检修复、免 Key 意境配图推荐、原子化版本快照与对话状态。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioDirector = (inputs: StudioDirectorInputs) => {
  /**
   * 自定义 GLSL 编译失败时的最大静默自动修复次数
   */
  const MAX_GLSL_REPAIR_ATTEMPTS = 2;
  const invokeAgentRequest = inputs.runAgentRequest ?? runAgentMusicRequest;

  const directorMessages = shallowRef<MusicDirectorMessage[]>([]);
  const messageImageSuggestions = shallowRef<Record<string, MusicCoverCandidate[]>>({});
  const applyingSuggestionId = ref<string | null>(null);
  const activeVersionId = ref<string | null>(null);
  const isDirectorGenerating = ref(false);
  const directorStreamingStatus = ref('');
  const directorStreamingReasoning = ref('');
  const directorStreamingText = ref('');
  const directorErrorMessage = ref('');
  const directorErrorNeedsModelConfig = ref(false);

  let activeDirectorRequestId = '';
  let directorSessionSeq = 0;
  let pendingDirectorAfterSettings: PendingStudioDirectorPrompt | null = null;
  let pendingImageClarification: {
    projectId: string;
    candidates: MusicProjectImageAssetSummary[];
  } | null = null;

  /**
   * 获取当前项目尚未完成的多图澄清有序候选列表
   */
  const getActiveClarificationCandidates = (
    projectId: string
  ): readonly MusicProjectImageAssetSummary[] | undefined => {
    if (!pendingImageClarification || pendingImageClarification.projectId !== projectId) {
      return undefined;
    }
    return pendingImageClarification.candidates;
  };

  /**
   * 从本地 SQLite 加载当前项目的 AI 导演历史对话与版本记录
   */
  const loadDirectorHistoryForProject = async (projectId: string): Promise<void> => {
    directorMessages.value = [];
    messageImageSuggestions.value = {};
    applyingSuggestionId.value = null;
    pendingImageClarification = null;
    activeVersionId.value = null;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    const api = getMusicVisualApi();
    if (!api?.listDirectorMessages) {
      return;
    }

    try {
      const history = await api.listDirectorMessages(projectId);
      if (inputs.activeProject.value?.id !== projectId) {
        return;
      }
      directorMessages.value = history;
      const lastVersion = [...history].reverse().find((item) => item.sceneSnapshot !== null);
      activeVersionId.value = lastVersion?.id ?? null;
    } catch {
      // 历史加载失败不阻塞主编辑体验。
    }
  };

  /**
   * 持久化并追加一条 AI 导演对话消息到当前项目流
   */
  const appendDirectorMessageToStore = async (input: {
    projectId: string;
    role: 'user' | 'assistant';
    content: string;
    reasoning?: string;
    versionLabel?: string;
    versionTitle?: string;
    sceneSnapshot?: MusicVisualScene | null;
    shaderStatus?: MusicDirectorShaderStatus;
    modelName?: string;
  }): Promise<MusicDirectorMessage> => {
    const api = getMusicVisualApi();
    if (api?.appendDirectorMessage) {
      const saved = await api.appendDirectorMessage(toIpcPayload(input));
      if (inputs.activeProject.value?.id === input.projectId) {
        directorMessages.value = [...directorMessages.value, saved];
      }
      return saved;
    }

    const fallback: MusicDirectorMessage = {
      id: `local-dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId: input.projectId,
      role: input.role,
      content: input.content,
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
      versionLabel: input.versionLabel ?? '',
      versionTitle: input.versionTitle ?? '',
      sceneSnapshot: input.sceneSnapshot ? inputs.cloneSceneDraft(input.sceneSnapshot) : null,
      shaderStatus: input.shaderStatus ?? 'none',
      modelName: input.modelName ?? '',
      createdAt: Date.now(),
    };
    if (inputs.activeProject.value?.id === input.projectId) {
      directorMessages.value = [...directorMessages.value, fallback];
    }
    return fallback;
  };

  /**
   * 校验当前是否存在已配置凭据的可用本地模型（本地 Ollama 允许无 API Key）
   */
  const resolveReadyModelProfile = (preferredModelId: string | null) => {
    const target =
      (preferredModelId ? inputs.modelList.value.find((item) => item.id === preferredModelId) : null) ??
      inputs.activeModel.value;
    if (!target) {
      return null;
    }
    if (target.provider !== 'ollama' && !target.hasApiKey) {
      return null;
    }
    return target;
  };

  /**
   * 构造发往 AI 导演的当前曲目轻量化上下文（显式标注是否已真实导入音轨，杜绝无音频虚构 8D）
   */
  const buildAgentAudioContext = (): AgentMusicAudioContext => {
    const hasAudio = inputs.hasRealAudioTrack.value || Boolean(inputs.activeProject.value?.audio);
    const lyricSnippet = inputs.liveLyrics.value
      .slice(0, 4)
      .map((line) => line.text)
      .join(' / ');

    return {
      hasRealAudio: hasAudio,
      trackTitle: hasAudio ? inputs.liveTrackTitle.value || inputs.activeProject.value?.name || '未命名曲目' : '',
      artist: hasAudio ? inputs.liveArtist.value : '',
      durationSec: hasAudio
        ? inputs.analyzedDurationSec.value || inputs.activeProject.value?.audio?.durationSec || 0
        : 0,
      bpm: hasAudio ? inputs.analyzedBpm.value || 120 : 120,
      enable8D: hasAudio ? inputs.liveEnable8D.value : false,
      ...(lyricSnippet ? { lyricSnippet } : {}),
    };
  };

  /**
   * 执行一轮真实流式 AI 视觉导演调用，包含多图消歧、冲突拦截、原子保存确认、GLSL 自检修复与意境配图推荐
   */
  const executeDirectorPrompt = async (
    prompt: string,
    modelId: string | null,
    attachedImageAssetIds: readonly string[] = [],
    importWarnings: readonly string[] = []
  ): Promise<void> => {
    const current = inputs.activeProject.value;
    const trimmedPrompt = prompt.trim();
    if (!current || !trimmedPrompt || isDirectorGenerating.value) {
      return;
    }

    const projectId = current.id;
    const sessionSeq = ++directorSessionSeq;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    const attachedNames = attachedImageAssetIds
      .map((id) => inputs.projectImageAssets.value.find((item) => item.assetId === id)?.fileName)
      .filter((name): name is string => Boolean(name));
    const userDisplayContent =
      attachedNames.length > 0 ? `${trimmedPrompt}\n（已附加图片：${attachedNames.join('、')}）` : trimmedPrompt;

    // 1. 宿主先执行联网边界判定、搜图意图识别与多图指代消歧（严格按先前展示给用户的澄清顺序匹配）
    const isNetworkRejected = isNetworkSearchRejectedPrompt(trimmedPrompt);
    const isImageSearchIntent =
      !isNetworkRejected &&
      isExplicitImageSearchRequest(trimmedPrompt, attachedImageAssetIds, inputs.projectImageAssets.value);
    const activeClarification =
      attachedImageAssetIds.length > 0 ? undefined : getActiveClarificationCandidates(projectId);
    const bgIntent = isImageSearchIntent
      ? ({ kind: 'none' } as const)
      : resolveExplicitImageBackgroundIntent(
          trimmedPrompt,
          attachedImageAssetIds,
          inputs.projectImageAssets.value,
          inputs.liveScene.value,
          activeClarification
        );

    // 持久化用户指令到对话流与 SQLite。
    await appendDirectorMessageToStore({
      projectId,
      role: 'user',
      content: userDisplayContent,
    });

    if (bgIntent.kind === 'ambiguous') {
      pendingImageClarification = {
        projectId,
        candidates: bgIntent.candidates.map((item) => ({ ...item })),
      };
      const candidateNames = bgIntent.candidates.map((item, idx) => `${idx + 1}. ${item.fileName}`).join('\n');
      const warnSuffix = importWarnings.length > 0 ? `\n\n提示：${importWarnings.join('；')}` : '';
      await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: `检测到多张可用图片素材，当前画面保持不变：\n${candidateNames}\n\n请告诉我你要将哪一张设为舞台背景（例如直接说“用第一张做背景”或“用 ${bgIntent.candidates[0]?.fileName ?? '第一张'} 做背景”）。${warnSuffix}`,
        sceneSnapshot: null,
        shaderStatus: 'none',
      });
      return;
    }

    const hasExplicitImageReference = hasDirectImageReferenceInPrompt(
      trimmedPrompt,
      attachedImageAssetIds,
      activeClarification ?? []
    );
    if (
      pendingImageClarification?.projectId === projectId &&
      (isRejectingImageBackgroundPrompt(trimmedPrompt, hasExplicitImageReference) ||
        /^(?:取消|放弃)(?:这次|本次)?(?:选图|换图|图片选择)[。！!?？]?$/.test(trimmedPrompt))
    ) {
      pendingImageClarification = null;
    }

    const requiredBackgroundAssetId = bgIntent.kind === 'target' ? bgIntent.assetId : undefined;

    const historyPayload: AgentChatHistoryTurn[] = directorMessages.value.slice(-9, -1).map((item) => ({
      role: item.role,
      content: item.content,
    }));

    isDirectorGenerating.value = true;
    directorStreamingStatus.value = '正在连接 AI 视觉导演进程…';
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';

    const requestId = `dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeDirectorRequestId = requestId;

    try {
      const outcome = await invokeAgentRequest(
        {
          type: 'music-direct',
          requestId,
          modelId,
          prompt: trimmedPrompt,
          history: historyPayload,
          currentScene: inputs.cloneSceneDraft(inputs.liveScene.value),
          audioContext: buildAgentAudioContext(),
          projectAssets: inputs.projectImageAssets.value.map((item) => ({ ...item })),
          ...(attachedImageAssetIds.length > 0 ? { attachedImageAssetIds: [...attachedImageAssetIds] } : {}),
        },
        {
          onStatus: (message) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingStatus.value = message;
            }
          },
          onReasoningDelta: (chunk) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingReasoning.value += chunk;
            }
          },
          onTextDelta: (chunk) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingText.value += chunk;
            }
          },
        }
      );

      if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
        return;
      }

      if (outcome.aborted) {
        directorErrorMessage.value = '已停止本次生成。';
        return;
      }

      const baseSceneSnapshot = inputs.cloneSceneDraft(inputs.liveScene.value);
      let finalScene: MusicVisualScene | null = null;
      let shaderStatus: MusicDirectorShaderStatus = 'none';
      let replyContent = outcome.replyText || directorStreamingText.value.trim();
      let persistFailed = false;

      // 当用户本轮明确在“搜索/找新图配歌”时，拦截模型未换新图却擅自微调当前原图的越权补丁，避免误建垃圾版本卡。
      const effectivePatch = isImageSearchIntent ? null : outcome.patch;

      if (effectivePatch) {
        const mergedResult = mergeDirectorPatchIntoScene(
          baseSceneSnapshot,
          effectivePatch,
          trimmedPrompt,
          inputs.cloneSceneDraft,
          inputs.projectImageAssets.value,
          attachedImageAssetIds[0],
          requiredBackgroundAssetId
        );

        if (!mergedResult.scene) {
          replyContent = [replyContent, mergedResult.invalidReason].filter(Boolean).join('\n\n');
          if (mergedResult.invalidReason) {
            directorErrorMessage.value = mergedResult.invalidReason;
          }
        } else {
          const candidateScene = mergedResult.scene;
          let candidateValid = true;
          let activeBgImage: HTMLImageElement | null = inputs.getBackgroundImageForScene(candidateScene);

          if (candidateScene.shaderId === 'image-backdrop') {
            const targetAssetId = candidateScene.backgroundImage?.assetId ?? '';
            directorStreamingStatus.value = '正在解码并挂载本地背景图片…';
            activeBgImage = await inputs.syncBackgroundImageCache(projectId, targetAssetId);
            if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
              return;
            }
            if (!activeBgImage) {
              candidateValid = false;
              replyContent = [
                replyContent,
                '目标背景图片未能成功解码挂载到舞台，已保留原画面且未创建新版本，请重新选择图片后再试。',
              ]
                .filter(Boolean)
                .join('\n\n');
            } else {
              shaderStatus = 'image-backdrop';
            }
          } else if (candidateScene.shaderId === 'custom') {
            shaderStatus = 'custom-ok';
          } else {
            shaderStatus = 'builtin';
          }

          // 自定义 WebGL2 着色器编译自检与静默自动修复闭环（绝不黑屏）
          if (
            candidateValid &&
            candidateScene.shaderId === 'custom' &&
            candidateScene.customFragmentShader &&
            inputs.stageEngine
          ) {
            directorStreamingStatus.value = '正在执行 WebGL2 着色器编译自检…';
            let activeShaderSource = candidateScene.customFragmentShader;
            let compileResult = inputs.stageEngine.compileCustomShader(activeShaderSource);

            if (!compileResult.ok) {
              let repairedSuccess = false;
              for (let attempt = 1; attempt <= MAX_GLSL_REPAIR_ATTEMPTS; attempt += 1) {
                if (sessionSeq !== directorSessionSeq) {
                  return;
                }
                const repairRequestId = `dir-repair-${Date.now()}-${attempt}`;
                activeDirectorRequestId = repairRequestId;
                directorStreamingStatus.value = `着色器编译异常，正在静默自动修复（第 ${attempt}/${MAX_GLSL_REPAIR_ATTEMPTS} 次）…`;

                const repairOutcome = await invokeAgentRequest(
                  {
                    type: 'music-repair',
                    requestId: repairRequestId,
                    modelId,
                    originalPrompt: trimmedPrompt,
                    failedShader: activeShaderSource,
                    compileError: compileResult.error ?? 'WebGL2 着色器编译失败。',
                    attempt,
                    currentScene: baseSceneSnapshot,
                  },
                  {
                    onStatus: (message) => {
                      if (sessionSeq === directorSessionSeq) {
                        directorStreamingStatus.value = message;
                      }
                    },
                  }
                );

                if (repairOutcome.aborted || sessionSeq !== directorSessionSeq) {
                  directorErrorMessage.value = '已停止着色器自动修复。';
                  return;
                }

                const candidateRepaired = repairOutcome.patch?.customFragmentShader;
                if (!candidateRepaired) {
                  continue;
                }
                activeShaderSource = candidateRepaired;
                compileResult = inputs.stageEngine.compileCustomShader(activeShaderSource);
                if (compileResult.ok) {
                  candidateScene.customFragmentShader = activeShaderSource;
                  shaderStatus = 'custom-repaired';
                  repairedSuccess = true;
                  break;
                }
              }

              if (!repairedSuccess) {
                // 修复上限后兜底保留上一个可用着色器，仅应用安全配色与前景参数，确保零黑屏。
                candidateScene.shaderId = baseSceneSnapshot.shaderId;
                if (baseSceneSnapshot.customFragmentShader) {
                  candidateScene.customFragmentShader = baseSceneSnapshot.customFragmentShader;
                } else {
                  delete candidateScene.customFragmentShader;
                }
                shaderStatus = 'custom-fallback';
                replyContent =
                  `${replyContent}\n\n（自定义着色器经 ${MAX_GLSL_REPAIR_ATTEMPTS} 次自动修复仍未通过 WebGL2 校验，已安全保留原有背景并仅应用配色与律动调整。）`.trim();
              }
            }
          }

          // 严格两阶段提交：确认场景真实变更且本地 SQLite 落盘成功后，再切换舞台并生成带快照的版本卡。
          if (candidateValid && hasDirectorSceneChanged(baseSceneSnapshot, candidateScene)) {
            directorStreamingStatus.value = '正在保存场景到本地项目…';
            const savedProject = await inputs.commitProjectPatchNow(
              {
                scene: candidateScene,
                coverDataUrl: renderSceneThumbnail(
                  candidateScene,
                  480,
                  300,
                  candidateScene.shaderId === 'image-backdrop' ? activeBgImage : null
                ),
                lastModelId: modelId ?? inputs.activeProject.value?.lastModelId ?? null,
              },
              projectId
            );

            if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
              return;
            }

            if (!savedProject) {
              persistFailed = true;
              shaderStatus = 'none';
              inputs.liveScene.value = inputs.cloneSceneDraft(baseSceneSnapshot);
              directorErrorMessage.value = '场景保存失败，原画面与当前版本已保留，请重试。';
              replyContent = '本次视觉方案未能保存到本地项目，已自动保留原画面与当前版本，请稍后重试。';
            } else {
              finalScene = candidateScene;
              inputs.liveScene.value = inputs.cloneSceneDraft(candidateScene);
              if (inputs.hasActiveStoryboard.value) {
                const segName = inputs.activeStoryboardSection.value?.label ?? '当前段落';
                inputs.directorBaseFeedback.value = `已按本轮导演指令更新「项目基准」；当前画面由分镜「${segName}」接管，暂停分镜即可预览基准场景。`;
              } else {
                inputs.directorBaseFeedback.value = '';
              }
              const transitionStyle: MusicTransitionStyle =
                candidateScene.shaderId === 'custom' || candidateScene.shaderId !== baseSceneSnapshot.shaderId
                  ? 'beat-flash'
                  : 'crossfade';
              inputs.startShaderTransition(baseSceneSnapshot, transitionStyle);
            }
          } else if (candidateValid) {
            shaderStatus = 'none';
          }

          // 目标图片确认生效后再消费候选顺序，补丁被拒绝或保存失败时仍可按原序重试。
          if (
            candidateValid &&
            !persistFailed &&
            pendingImageClarification?.projectId === projectId &&
            requiredBackgroundAssetId &&
            candidateScene.shaderId === 'image-backdrop' &&
            candidateScene.backgroundImage?.assetId === requiredBackgroundAssetId
          ) {
            pendingImageClarification = null;
          }
        }
      }

      if (importWarnings.length > 0) {
        replyContent = [replyContent, `提示：${importWarnings.join('；')}`].filter(Boolean).join('\n\n');
      }

      // 仅在用户明确要求联网搜图且未拒绝联网时发起外部开源图库请求；外部参数仅发送提炼后的英文氛围词，严禁透传原始提示词、歌名/歌手或歌词原句。
      let suggestedCandidates: MusicCoverCandidate[] = [];
      if (!finalScene && !persistFailed && !isNetworkRejected && isImageSearchIntent) {
        const searchCoverApi = getMusicVisualApi()?.searchCover;
        if (searchCoverApi) {
          const fallbackLyricHints = inputs.liveLyrics.value
            .slice(0, 3)
            .map((line) => line.text)
            .join(' ');
          const sanitizedQuery = buildSanitizedExternalSearchQuery(outcome.suggestedImageQuery, [
            trimmedPrompt,
            inputs.liveTrackTitle.value,
            fallbackLyricHints,
          ]);
          directorStreamingStatus.value = '正在检索开源 CC 意境配图…';
          try {
            const searched = await searchCoverApi({
              query: sanitizedQuery,
              limit: 4,
            });
            if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
              return;
            }
            suggestedCandidates = searched.candidates.slice(0, 4);
            const hasStaleCannotSearchClaim =
              /(?:没法|无法|不能|没办法).{0,6}(?:联网|搜索|搜图|下载外部图片|获取外部图片)/i.test(replyContent);
            if (suggestedCandidates.length > 0 && (hasStaleCannotSearchClaim || isImageSearchIntent)) {
              const songLabel = inputs.liveTrackTitle.value ? `《${inputs.liveTrackTitle.value}》` : '当前曲目';
              if (hasStaleCannotSearchClaim || effectivePatch === null) {
                replyContent = `已结合${songLabel}的氛围，从开源 CC 图库为你筛选出 ${suggestedCandidates.length} 张可二创意境候选图（当前舞台画面保持不变）。点击下方任意一张即可导入并保留来源署名：`;
              }
            } else if (suggestedCandidates.length === 0) {
              const fallbackNotice =
                '本次开源 CC 图库未检索到符合许可要求的候选图（可能受当前网络波动影响），你可以换个画面氛围词重试，或点击左下角「选文件」导入本地图片。';
              replyContent = hasStaleCannotSearchClaim
                ? fallbackNotice
                : [replyContent, fallbackNotice].filter(Boolean).join('\n\n');
            }
          } catch {
            replyContent = [
              replyContent,
              '开源 CC 图库当前连接超时，你可以稍后重试，或点击左下角「选文件」导入本地图片。',
            ]
              .filter(Boolean)
              .join('\n\n');
          }
        }
      }

      const existingVersionCount = directorMessages.value.filter((item) => item.sceneSnapshot !== null).length;
      const versionLabel = finalScene ? `V${existingVersionCount + 1}` : '';
      const versionTitle = finalScene
        ? outcome.patch?.summary ||
          (finalScene.shaderId === 'image-backdrop'
            ? `图片背景 · ${finalScene.backgroundImage?.fileName.replace(/\.[^.]+$/, '').slice(0, 14) || '原图'}`
            : finalScene.shaderId === 'custom'
              ? 'AI 自定义 WebGL2 场景'
              : trimmedPrompt.slice(0, 16))
        : '';

      const savedAiMsg = await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: replyContent || (finalScene ? '已完成本轮视觉导演编排。' : '已收到，当前舞台画面保持不变。'),
        reasoning: directorStreamingReasoning.value.trim(),
        versionLabel,
        versionTitle,
        sceneSnapshot: finalScene,
        shaderStatus: finalScene ? shaderStatus : 'none',
        modelName: outcome.modelName,
      });

      if (finalScene) {
        activeVersionId.value = savedAiMsg.id;
      } else if (suggestedCandidates.length > 0 && inputs.activeProject.value?.id === projectId) {
        messageImageSuggestions.value = {
          ...messageImageSuggestions.value,
          [savedAiMsg.id]: suggestedCandidates,
        };
      }
    } catch (error) {
      if (sessionSeq !== directorSessionSeq) {
        return;
      }
      if (error instanceof AgentRequestError && (error.code === 'NO_MODEL' || error.code === 'AUTH_ERROR')) {
        directorErrorNeedsModelConfig.value = true;
        if (error.code === 'NO_MODEL') {
          pendingDirectorAfterSettings = {
            projectId,
            prompt: trimmedPrompt,
            modelId,
            attachedImageAssetIds: [...attachedImageAssetIds],
          };
          inputs.openSettings('models');
        }
      }
      directorErrorMessage.value = error instanceof Error ? error.message : 'AI 视觉导演调用失败，请稍后重试。';
    } finally {
      if (sessionSeq === directorSessionSeq) {
        isDirectorGenerating.value = false;
        activeDirectorRequestId = '';
        directorStreamingStatus.value = '';
        directorStreamingReasoning.value = '';
        directorStreamingText.value = '';
      }
    }
  };

  /**
   * 响应通用创作输入框提交：分拣音频与图片附件、执行宿主素材校验落盘，再交由 AI 导演执行
   */
  const handleDirectorSubmit = async (payload: ComposerSubmitPayload): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || isDirectorGenerating.value) {
      return;
    }

    const projectId = current.id;
    const audioAttachments = payload.attachments.filter((item) => item.kind === 'audio');
    const imageAttachments = payload.attachments.filter((item) => item.kind === 'image');

    // 1. 优先导入新附加的本地音频文件
    for (const audioItem of audioAttachments) {
      if (audioItem.file) {
        await inputs.importAudioFileToStudio(audioItem.file);
      }
    }

    if (inputs.activeProject.value?.id !== projectId) {
      return;
    }

    // 2. 逐一校验并落盘导入图片附件（带真解码验证，严禁提前污染当前舞台背景）
    const importedAssetIds: string[] = [];
    const importErrors: string[] = [];

    for (const imageItem of imageAttachments) {
      try {
        const imported = await inputs.importImageAttachmentToProject(projectId, imageItem);
        importedAssetIds.push(imported.asset.assetId);
      } catch (error) {
        importErrors.push(formatDirectorError(error, `图片「${imageItem.name}」读取失败，请重新选择图片。`));
      }
    }

    if (inputs.activeProject.value?.id !== projectId) {
      return;
    }

    const rawPrompt = payload.prompt.trim();

    // 3. 若本次提交了图片附件但全部读取/解码失败，如实向用户反馈失败原因并保留原画面，绝不创建版本卡。
    if (imageAttachments.length > 0 && importedAssetIds.length === 0) {
      const errorSummary = importErrors.join('\n');
      const userLine = rawPrompt || `尝试导入图片：${imageAttachments.map((item) => item.name).join('、')}`;
      await appendDirectorMessageToStore({
        projectId,
        role: 'user',
        content: userLine,
      });
      await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: `${errorSummary}\n\n原画面与当前版本均已保留，请点击输入框左下角「选文件」重新选择有效的 PNG / JPG / WebP 图片。`,
        sceneSnapshot: null,
        shaderStatus: 'none',
      });
      directorErrorMessage.value = importErrors[0] ?? '图片导入失败，请重新选择图片。';
      return;
    }

    const effectivePrompt = rawPrompt || (importedAssetIds.length > 0 ? '请将我刚导入的这张图片设为舞台背景。' : '');
    if (!effectivePrompt) {
      return;
    }

    // 4. 若本轮已存在明确多图歧义，无需依赖模型，直接由宿主先发起澄清
    const precheckIntent = resolveExplicitImageBackgroundIntent(
      effectivePrompt,
      importedAssetIds,
      inputs.projectImageAssets.value,
      inputs.liveScene.value,
      importedAssetIds.length > 0 ? undefined : getActiveClarificationCandidates(projectId)
    );
    if (precheckIntent.kind === 'ambiguous') {
      await executeDirectorPrompt(effectivePrompt, payload.modelId ?? null, importedAssetIds, importErrors);
      return;
    }

    await inputs.loadModels(true).catch(() => undefined);
    if (inputs.activeProject.value?.id !== projectId) return;
    const preferredModelId = payload.modelId ?? inputs.activeModel.value?.id ?? null;
    const readyModel = resolveReadyModelProfile(preferredModelId);

    if (!readyModel) {
      pendingDirectorAfterSettings = {
        projectId,
        prompt: effectivePrompt,
        modelId: preferredModelId,
        attachments: payload.attachments,
        attachedImageAssetIds: [...importedAssetIds],
      };
      directorErrorNeedsModelConfig.value = true;
      directorErrorMessage.value =
        '请先配置一个可用的本地 AI 模型（如 DeepSeek 或 Ollama），保存关闭后将自动续发刚才指令。';
      inputs.openSettings('models');
      return;
    }

    await executeDirectorPrompt(effectivePrompt, readyModel.id, importedAssetIds, importErrors);
  };

  /**
   * 将导演推荐的免版权意境配图导入为项目受控图片资产、确认保存成功后切换为舞台背景并生成版本卡
   */
  const handleApplySuggestedImage = async (candidate: MusicCoverCandidate): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || isDirectorGenerating.value || applyingSuggestionId.value) {
      return;
    }

    const projectId = current.id;
    const sessionSeq = directorSessionSeq;
    applyingSuggestionId.value = candidate.id;
    directorErrorMessage.value = '';

    try {
      const file = dataUrlToImageFile(candidate.dataUrl, candidate.title);
      const attachment: ComposerAttachment = {
        id: `suggest-${candidate.id}`,
        kind: 'image',
        name: file.name,
        size: file.size,
        mimeType: file.type,
        file,
        localPath: null,
      };

      const attribution: MusicAssetAttribution = {
        source:
          candidate.source === 'wikimedia'
            ? 'wikimedia'
            : candidate.source === 'openverse'
              ? 'openverse'
              : candidate.source === 'itunes'
                ? 'itunes'
                : 'local',
        title: candidate.title,
        ...(candidate.creator ? { creator: candidate.creator } : {}),
        ...(candidate.license ? { license: candidate.license } : {}),
        ...(candidate.sourcePageUrl ? { sourcePageUrl: candidate.sourcePageUrl } : {}),
      };

      const imported = await inputs.importImageAttachmentToProject(projectId, attachment, attribution);
      if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
        return;
      }

      const savedAttribution = imported.asset.attribution ?? attribution;
      const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
      const nextScene: MusicVisualScene = {
        ...prevScene,
        shaderId: 'image-backdrop',
        foregroundMode: prevScene.foregroundMode === 'sound-rail' ? 'minimal-cinema' : prevScene.foregroundMode,
        backgroundImage: {
          assetId: imported.asset.assetId,
          fileName: imported.asset.fileName,
          width: imported.asset.width,
          height: imported.asset.height,
          fitMode: 'cover',
          focalX: 0.5,
          focalY: 0.46,
          zoom: 1.04,
          dim: 0.34,
          blur: 0.04,
          drift: 0.28,
          beatZoom: 0.35,
          panParallax: 0.3,
          attribution: { ...savedAttribution },
        },
      };
      delete nextScene.customFragmentShader;

      const savedProject = await inputs.commitProjectPatchNow(
        {
          scene: nextScene,
          coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, imported.image),
        },
        projectId
      );
      if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
        return;
      }
      if (!savedProject) {
        directorErrorMessage.value = '保存意境背景图片失败，当前画面与版本保持不变，请重试。';
        return;
      }

      inputs.liveScene.value = inputs.cloneSceneDraft(nextScene);
      inputs.startShaderTransition(prevScene, 'crossfade');

      const existingVersionCount = directorMessages.value.filter((item) => item.sceneSnapshot !== null).length;
      const cleanTitle = candidate.title.trim().slice(0, 14) || '推荐意境图';
      const sourceLabel =
        savedAttribution.source === 'wikimedia'
          ? 'Wikimedia Commons'
          : savedAttribution.source === 'openverse'
            ? 'Openverse'
            : '开源图库';
      const creditParts = [
        savedAttribution.creator ? `作者：${savedAttribution.creator}` : '',
        savedAttribution.license ? `许可：${savedAttribution.license}` : '',
        `来源：${sourceLabel}`,
      ].filter(Boolean);
      const savedMsg = await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: `已将开源 CC 配图「${candidate.title}」导入项目并设为当前舞台背景（${creditParts.join(' · ')}）。你可以继续让我调整构图焦点、暗场压暗或律动强弱。`,
        versionLabel: `V${existingVersionCount + 1}`,
        versionTitle: `意境背景 · ${cleanTitle}`,
        sceneSnapshot: nextScene,
        shaderStatus: 'image-backdrop',
      });
      activeVersionId.value = savedMsg.id;
    } catch (error) {
      directorErrorMessage.value = formatDirectorError(error, '应用推荐配图失败，请重试。');
    } finally {
      if (applyingSuggestionId.value === candidate.id) {
        applyingSuggestionId.value = null;
      }
    }
  };

  /**
   * 主动中止当前进行中的 AI 视觉导演流式生成
   */
  const handleStopDirector = (): void => {
    if (activeDirectorRequestId) {
      cancelAgentRequest(activeDirectorRequestId);
    }
  };

  /**
   * 一键恢复历史对话中的某一个场景版本快照，先确认背景图可用并持久化到 SQLite，成功后更新舞台
   */
  const handleRestoreVersion = async (message: MusicDirectorMessage): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || !message.sceneSnapshot || isDirectorGenerating.value) {
      return;
    }

    const projectId = current.id;
    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const prevVersionId = activeVersionId.value;
    const restored = inputs.cloneSceneDraft(message.sceneSnapshot);
    // 若当前整曲分镜正在启用而历史快照尚未编排分镜，保留现有分镜层，让恢复历史版本明确作用于「项目基准层」。
    if (prevScene.storyboard?.enabled && !restored.storyboard?.enabled) {
      restored.storyboard = inputs.cloneSceneDraft(prevScene).storyboard;
    }

    let restoredBgImage: HTMLImageElement | null = null;
    if (restored.shaderId === 'image-backdrop') {
      const targetAssetId = restored.backgroundImage?.assetId ?? '';
      restoredBgImage = await inputs.syncBackgroundImageCache(projectId, targetAssetId);
      if (inputs.activeProject.value?.id !== projectId) {
        return;
      }
      if (!restoredBgImage) {
        directorErrorMessage.value = '该版本引用的本地背景图片已缺失，无法恢复原图画面，请重新导入图片。';
        return;
      }
    }

    const savedProject = await inputs.commitProjectPatchNow(
      {
        scene: restored,
        coverDataUrl: renderSceneThumbnail(
          restored,
          480,
          300,
          restored.shaderId === 'image-backdrop' ? restoredBgImage : null
        ),
      },
      projectId
    );
    if (inputs.activeProject.value?.id !== projectId) {
      return;
    }
    if (!savedProject) {
      inputs.liveScene.value = prevScene;
      activeVersionId.value = prevVersionId;
      directorErrorMessage.value = '恢复版本保存失败，当前画面与版本保持不变，请重试。';
      return;
    }

    inputs.liveScene.value = restored;
    activeVersionId.value = message.id;
    directorErrorMessage.value = '';
    if (restored.storyboard?.enabled && restored.storyboard.sections.length > 0) {
      const segName = inputs.activeStoryboardSection.value?.label ?? '当前段落';
      const verLabel = message.versionTitle || message.versionLabel || '历史版本';
      inputs.directorBaseFeedback.value = `已将「项目基准」恢复为「${verLabel}」；当前时间点仍由分镜「${segName}」接管，可随时暂停分镜对比基准。`;
    } else {
      inputs.directorBaseFeedback.value = '';
    }
    void inputs.syncCoverImageCache(restored.cover?.enabled ? restored.cover.dataUrl : '');
    inputs.startShaderTransition(prevScene, 'crossfade');
  };

  /**
   * 经统一确认弹框后清空当前项目的 AI 导演对话历史
   */
  const handleClearDirectorHistory = async (): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || isDirectorGenerating.value) {
      return;
    }

    await confirmDialog({
      title: '清空 AI 导演历史',
      message: '确定清空当前项目的全部对话记录与版本快照吗？当前正在预览的画面状态会被保留。',
      type: 'danger',
      confirmText: '确认清空',
      cancelText: '取消',
      beforeConfirm: async () => {
        await getMusicVisualApi()?.clearDirectorMessages?.(current.id);
        directorMessages.value = [];
        messageImageSuggestions.value = {};
        pendingImageClarification = null;
        activeVersionId.value = null;
        directorErrorMessage.value = '';
        directorErrorNeedsModelConfig.value = false;
      },
    });
  };

  /**
   * 快捷跳转设置弹窗「模型」配置页
   */
  const handleOpenModelSettings = (): void => {
    inputs.openSettings('models');
  };

  /**
   * 离开项目时取消旧请求并作废回调，防止流式状态写入已切换的项目。
   */
  const resetDirectorSession = (): void => {
    const requestId = activeDirectorRequestId;
    activeDirectorRequestId = '';
    directorSessionSeq += 1;
    pendingDirectorAfterSettings = null;
    pendingImageClarification = null;
    messageImageSuggestions.value = {};
    applyingSuggestionId.value = null;
    isDirectorGenerating.value = false;
    directorStreamingStatus.value = '';
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';
    if (requestId) cancelAgentRequest(requestId);
  };

  watch(inputs.isSettingsOpen, async (open) => {
    const stashed = pendingDirectorAfterSettings;
    if (open || !stashed) return;
    pendingDirectorAfterSettings = null;
    const session = directorSessionSeq;
    await inputs.loadModels(true).catch(() => undefined);
    if (session !== directorSessionSeq || inputs.activeProject.value?.id !== stashed.projectId) return;

    const readyModel = resolveReadyModelProfile(stashed.modelId);
    if (!readyModel) return;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;
    await executeDirectorPrompt(stashed.prompt, readyModel.id, stashed.attachedImageAssetIds ?? []);
  });

  onScopeDispose(resetDirectorSession);

  return {
    directorMessages,
    messageImageSuggestions,
    applyingSuggestionId,
    activeVersionId,
    isDirectorGenerating,
    directorStreamingStatus,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    resetDirectorSession,
    loadDirectorHistoryForProject,
    resolveReadyModelProfile,
    buildAgentAudioContext,
    handleDirectorSubmit,
    handleApplySuggestedImage,
    handleStopDirector,
    handleRestoreVersion,
    handleClearDirectorHistory,
    handleOpenModelSettings,
  };
};
