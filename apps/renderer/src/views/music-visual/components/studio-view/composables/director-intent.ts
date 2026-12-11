import type { MusicProjectImageAssetSummary, MusicVisualScene } from '@prism-reel/shared';
import type { ExplicitImageBackgroundIntent } from '@/types';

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
export const isRejectingImageBackgroundPrompt = (prompt: string, hasExplicitImageReference: boolean): boolean => {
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
export const hasDirectImageReferenceInPrompt = (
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
    /(?:保留(?:这张|当前|原图)|设为|作为|当作|当成|用作|做成|做成背景|做背景|当背景|设成|换成|改用|使用|用这|用那|用我|用刚|拿这|铺满|上屏|放到背景|放进背景|贴成背景)/i.test(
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
  const trimmed = prompt.trim();
  if (!trimmed || isNetworkSearchRejectedPrompt(trimmed)) {
    return false;
  }
  const searchClause =
    trimmed.split(/[，。！？,；;]|顺便|然后|再帮我/).find((clause) => /(?:搜|找|推荐)/.test(clause)) ?? trimmed;
  if (matchUniqueCandidateAsset(searchClause, projectAssets)) return false;
  const explicitSearch =
    /(?:搜(?:索|一下)?|找|推荐)(?:几张|一张|一些|些|几幅|一幅)[^，。！？,]{0,16}(?:图|照片|壁纸)/.test(trimmed);
  if (!explicitSearch && (attachedImageAssetIds.length > 0 || matchUniqueCandidateAsset(trimmed, projectAssets))) {
    return false;
  }
  const hasSearchVerb =
    /(?:搜(?:索|一搜|一下|找)?|找(?:一张|几张|个|些|下)?|推荐(?:一张|几张|个|些)?|配(?:一张|几张|个))/i.test(trimmed);
  const hasImageTarget = /(?:图片|配图|背景图|照片|图库|壁纸|素材图|封面图|图(?=[配来给做当，。！？、,\s]|$))/i.test(
    trimmed
  );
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
 * 推断用户明确指定的舞台画幅，并区分复合请求中的搜图条件与场景改动。
 *
 * @param prompt 当前轮次的用户指令。
 * @param searchesImages 本轮是否已通过宿主搜图意图判定。
 * @returns 供视觉观测使用的目标画幅及场景工具的执行范围。
 */
export const resolveDirectorSceneIntent = (
  prompt: string,
  searchesImages: boolean
): { aspectRatio?: MusicVisualScene['aspectRatio']; allowsSceneEdit: boolean } => {
  const clauses = prompt.split(/[，。！？,；;\n]|顺便|然后|同时|另外|并且?|再(?=帮我|把|改|切|设|调)/);
  const sceneClauses = searchesImages
    ? clauses.filter((clause) => !/搜|找|推荐|配(?:几张|一张|些)/.test(clause))
    : clauses;
  let aspectRatio: MusicVisualScene['aspectRatio'] | undefined;
  for (const clause of sceneClauses) {
    const explicit =
      /(?:改(?:成|为)?|调整?为?|切(?:换(?:至|到|成)?)?|设(?:置)?(?:为|成)?|做成|转(?:成|为)?|用|(?:舞台|作品)?画幅[为是：:]?)\s*(9[:：]16|16[:：]9|1[:：]1|竖屏|横屏|正?方形)/.exec(
        clause
      )?.[1];
    // 搜图后的独立比例短语仍可能是候选条件，只有显式的场景操作才改用目标画幅观测。
    const standalone = searchesImages
      ? undefined
      : /^(9[:：]16|16[:：]9|1[:：]1|竖屏|横屏|正?方形)(?:画幅)?$/.exec(clause.trim())?.[1];
    const target = explicit ?? standalone;
    if (!target) continue;
    const ratio = target.replace('：', ':');
    aspectRatio = ratio === '9:16' || ratio === '竖屏' ? '9:16' : ratio === '16:9' || ratio === '横屏' ? '16:9' : '1:1';
  }
  return {
    aspectRatio,
    allowsSceneEdit:
      !searchesImages ||
      Boolean(aspectRatio) ||
      sceneClauses.some((clause) =>
        /(?:调整|调成|调小|调大|改为|改成|切换|设置|设为|开启|打开|关闭|加水印|加颗粒|换成|换为|歌词改)/.test(clause)
      ),
  };
};
