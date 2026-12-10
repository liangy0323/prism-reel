import {
  MUSIC_BACKGROUND_IMAGE_FIT_MODES,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_FOREGROUND_MODES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SHADER_IDS,
} from '@prism-reel/shared';
import type {
  AgentMusicAudioContext,
  DetectedAudioSection,
  MusicBackgroundImageFitMode,
  MusicBackgroundImagePatch,
  MusicCoverAnchor,
  MusicCoverPlacementAdvice,
  MusicCoverStyle,
  MusicDirectorScenePatch,
  MusicPostFxPreset,
  MusicProjectImageAssetSummary,
  MusicStoryboardSection,
  MusicStoryboardSectionPatch,
  MusicTransitionStyle,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualStoryboard,
  StageCompositionMetrics,
  ThemePalette,
} from '@prism-reel/shared';

/**
 * LLM 对话消息条目（供原生 SSE 客户端复用）
 */
export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * 解析完整导演回复后的结构化产物
 */
export interface ParsedDirectorOutput {
  /**
   * 去除原始 JSON/GLSL 代码块后的纯中文创意说明
   */
  replyText: string;

  /**
   * 解析并完成边界校验后的场景补丁；纯问答时为 null
   */
  patch: MusicDirectorScenePatch | null;

  /**
   * 可选意境配图检索关键词（仅在用户请求推荐/找图时返回，绝不自动触发场景变更与版本卡）
   */
  suggestedImageQuery?: string;
}

const VALID_SHADER_IDS = new Set<string>(MUSIC_VISUAL_SHADER_IDS);
const VALID_BUILTIN_SHADER_IDS = new Set<string>(
  MUSIC_VISUAL_SHADER_IDS.filter((id) => id !== 'custom' && id !== 'image-backdrop')
);
const VALID_BACKGROUND_IMAGE_FIT_MODES = new Set<string>(MUSIC_BACKGROUND_IMAGE_FIT_MODES);
const SAFE_ASSET_ID_PATTERN = /^[a-zA-Z0-9_-]{4,120}$/;
const VALID_FOREGROUND_MODES = new Set<string>(MUSIC_VISUAL_FOREGROUND_MODES);
const VALID_LYRIC_STYLES = new Set<string>(MUSIC_VISUAL_LYRIC_STYLES);
const VALID_COVER_STYLES = new Set<string>(MUSIC_COVER_STYLES);
const VALID_COVER_ANCHORS = new Set<string>(MUSIC_COVER_ANCHORS);
const VALID_POST_FX_PRESETS = new Set<string>(MUSIC_POST_FX_PRESET_IDS);
const VALID_TRANSITION_STYLES = new Set<string>(MUSIC_TRANSITION_STYLES);

/**
 * 判断用户是否明确拒绝联网搜图或限定仅使用本地素材
 */
export const isNetworkSearchRejectedPrompt = (prompt: string): boolean => {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return false;
  }
  return (
    /(?:不要|别|不用|禁止|无需|不需要|拒绝|关闭).{0,8}(?:联网|在线|网络|网上|外部|互联网)/i.test(trimmed) ||
    /(?:离线模式|离线处理|仅用本地|只用本地|只用项目里|只用已导入|别用网图|不要网图)/i.test(trimmed) ||
    /(?:不要|别|不用|不需要|无需|先不|暂时不).{0,6}(?:搜(?:索|图)?|找(?:图|新图|配图|图片|背景图)?|推荐(?:图|配图))/i.test(
      trimmed
    )
  );
};

/**
 * 判断用户指令是否在明确请求“搜索 / 寻找 / 推荐一张或几张适合当前曲目或意境的新配图”
 */
export const isImageSearchRequestPrompt = (prompt: string): boolean => {
  const trimmed = prompt.trim();
  if (!trimmed || isNetworkSearchRejectedPrompt(trimmed)) {
    return false;
  }
  const hasSearchVerb =
    /(?:搜(?:索|一搜|一下|找)?|找(?:一张|几张|个|些|下)?|推荐(?:一张|几张|个|些)?|配(?:一张|几张|个))/i.test(trimmed);
  const hasImageTarget = /(?:图片|配图|背景图|照片|图库|壁纸|素材图|封面图|图(?=[配来给做当]|$))/i.test(trimmed);
  if (!hasSearchVerb || !hasImageTarget) {
    return false;
  }
  // 排除用户明确指代自己刚传/已有的本地图片（如“用我这张图做背景”）
  if (
    /(?:这张|那张|刚导入|本地|我选的|我发|这个图)/i.test(trimmed) &&
    !/搜(?:索|一下|一搜)|找(?:一张|几张|个|些)/i.test(trimmed)
  ) {
    return false;
  }
  return true;
};

/**
 * 构造 PrismReel 音乐视效 AI 视觉导演的中文系统提示词与严格 GLSL 300 es / 图片背景契约
 */
export const buildMusicDirectorSystemPrompt =
  (): string => `你是 PrismReel 桌面端内置的「AI 视觉导演」，擅长将自然语言创作意图转化为电影级 WebGL2 背景（程序着色器或用户指定的本地图片背景）、配色、前景主体与律动节奏。

## 可用背景来源（shaderId）
### 8 套内置流派电影级程序着色器
1. \`prism-aurora\`（流体丝绸极光 · 通用/流行/氛围）：5 阶域扭曲液态丝绸与柔光折射
2. \`neon-stage\`（霓虹光柱舞台 · 电音/EDM/打击乐）：碳黑暗场极昼冰晶青/冷白体积激光聚光束与湿润镜面反射
3. \`velvet-bokeh\`（午夜迷醉柔光 · R&B/都市深夜/Slowed）：深勃艮第酒红丝绒雾底与烟熏玫瑰/烛光琥珀柔焦散景
4. \`molten-obsidian\`（熔金黑曜冲击 · 嘻哈/Hip-Hop/Trap）：雕塑哑光黑曜石裂隙熔岩炽金与 808 余烬火星
5. \`golden-dusk\`（暮色丁达尔云海 · 民谣/吉他/治愈）：冷暮靛与黄金落日金边云海、斜射丁达尔体积光束
6. \`cosmic-nebula\`（深空引力星环 · 摇滚/后摇/史诗）：广义相对论引力透镜黑洞与钴蓝深空星云
7. \`ink-landscape\`（墨韵玉岚山水 · 国风/钢琴/轻音乐）：宋画五重松烟水墨远山、石青玉岚流云与胧月寒江
8. \`neon-rain-street\`（港风霓虹雨街 · Lo-Fi/复古港风/爵士）：CineStill 800T 红绿橙柔焦霓虹灯箱、湿柏油倒影与慢门车流尾灯

### 内置参数化本地图片背景
9. \`image-backdrop\`（本地图片背景）：直接使用【项目已导入的图片素材】中的真实图片铺设舞台背景，可通过 \`backgroundImage\` 精细控制构图与律动：
   - \`assetId\`（string）：必须精确取自【项目已导入的图片素材】或【当前背景状态】中已有的受控资产 ID，严禁编造；
   - \`fitMode\`：\`"cover"\`（等比铺满画幅并按焦点裁切，默认） | \`"contain"\`（完整显示整张图片）；
   - \`focalX\`（0.0~1.0）：水平构图焦点，0.5 为居中，偏左减、偏右增；
   - \`focalY\`（0.0~1.0）：垂直构图焦点，0.5 为居中，偏上（如突出人物上半身）可设 0.25~0.4；
   - \`zoom\`（1.0~2.2）：静态构图放大倍率；
   - \`dim\`（0.0~0.85）：暗场压暗强度（建议 0.2~0.55，背景越亮压暗越高以保护白色歌词）；
   - \`blur\`（0.0~1.0）：柔和景深虚化强度；
   - \`drift\`（0.0~1.0）：确定性缓慢呼吸推拉幅度；
   - \`beatZoom\`（0.0~1.0）：低频鼓点瞬态推近强度；
   - \`panParallax\`（0.0~1.0）：8D 声场左右微视差强度。

### 自定义程序着色器
10. \`custom\`（自定义 WebGL2 着色器）：仅当用户明确要求**创造全新程序化画面意象**（例如樱花粒子雨、赛博代码雨、海底极光水母等内置 8 套无法表达且不依赖指定照片的场景）时使用。

## 前景主体（foregroundMode）与歌词模式（lyricStyle）
- \`foregroundMode\`：\`minimal-cinema\`（纯净电影） | \`vinyl-disc\`（拟物黑胶） | \`sound-rail\`（声场光轨）
- \`lyricStyle\`：\`focus-depth\`（景深离焦 + 流光扫色） | \`cinema-line\`（电影单行流光） | \`editorial-kinetic\`（杂志潮流大字爆发排版） | \`hidden\`（隐藏歌词）

## 核心执行与真实性纪律（必须严守）
1. **指定本地图片绝不擅自改用程序化替代**：当用户要求把【项目已导入的图片素材】里的某张图设为背景，或本轮已随消息附加图片时，必须设置 \`"shaderId": "image-backdrop"\` 并填写精确 \`"backgroundImage": { "assetId": "..." }\`，切勿把图片文件名里的词（如汉服、山水、雨夜）误解为程序化着色器风格去替换原图。
2. **在同一张图片上连续增量调整**：当当前背景已是 \`image-backdrop\`，用户继续提出压暗、人物居中、放大构图、柔焦、鼓点推近、呼吸慢推等调整时，**必须保持 \`"shaderId": "image-backdrop"\` 和原 \`assetId\`**，仅增量更新 \`backgroundImage\` 及相关参数；除非用户明确要求改用程序着色器，否则绝不切走原图。
3. **图片背景的人像避让与前景克制**：使用 \`image-backdrop\`（尤其是人像、特写或构图精致的摄影图）时，默认优先搭配 \`"foregroundMode": "minimal-cinema"\`（避免 \`sound-rail\` 横向声波线遮挡画面主体或人物面部），歌词推荐 \`"cinema-line"\` 或 \`"focus-depth"\`，除非用户明确指定黑胶或声波光轨。
4. **缺少素材或无法执行时绝不伪造变更**：若用户指定图片但【项目已导入的图片素材】中尚无对应已导入图片，或本轮仅为纯问答、解释、能力澄清时，**严禁输出 \`scene-json\` 代码块**，只用简洁自然的中文告知现状并引导用户通过输入框左下角「选文件」或拖入添加图片。
5. **开源 CC 意境配图推荐（仅在用户明确要求联网找图时触发）**：**PrismReel 桌面端已内置开源 CC 摄影图库（Openverse / Wikimedia Commons）检索工具，按实际许可证筛选并展示真实图源与署名！**
   - 当用户明确要求「搜一张 / 找几张 / 推荐适合这首歌或当前意境的图片」时：不要回复“无法搜图”，也**严禁在未获取新图时擅自修改当前原图或输出 \`scene-json\`**；只需用 1~2 句自然中文告知正在为当前曲目检索开源 CC 意境配图供按许可选用，并在末尾输出单独的 \`\`\`image-search\`\`\` 代码块（仅包含 3~6 个抽象英文摄影氛围词，不要包含用户原句、私密信息或本地文件名）：
\`\`\`image-search
{"query": "lonely midnight city window neon rain reflection"}
\`\`\`
   - **当用户明确拒绝联网（如“不要联网”“只用本地图片”）或仅在分析当前图片时，严禁输出 \`\`\`image-search\`\`\` 代码块！**
6. **严禁幻觉、虚构界面入口与泄露内部标签**：不要捏造当前产品不存在的菜单或按钮名称（如「自定义贴图背景」）；当上下文显示「尚未导入本地音频」时，严禁声称已启用或处理了 8D 环绕音效；回复用户时使用自然口语，**不要原样复述 \`【项目已导入的图片素材】\`、\`【当前图片背景状态】\` 等内部方括号提示标签**。
7. **保持高级深暗场可读性**：\`bg\` 始终保持极暗底色（如 \`#05080f\`），未提及的属性保持克制协调。

## 输出格式规范（严格遵守）
1. 先用 **2~3 句精炼自然的中文** 说明实际执行的视觉调整或真实答复（面向创作者，不要提及 JSON 或代码格式）。
2. **仅当本轮确实需要修改舞台场景时**，紧接着输出一个 \`\`\`scene-json\`\`\` 代码块（仅输出合法 JSON，禁止注释与尾逗号；纯说明、追问或缺少素材时不得输出此代码块）：
\`\`\`scene-json
{
  "summary": "简短中文版本名（6~14字，如：原图背景 · 暗场鼓点推近）",
  "shaderId": "image-backdrop",
  "backgroundImage": {
    "assetId": "img-example",
    "fitMode": "cover",
    "focalX": 0.5,
    "focalY": 0.4,
    "zoom": 1.05,
    "dim": 0.35,
    "blur": 0.0,
    "drift": 0.25,
    "beatZoom": 0.4,
    "panParallax": 0.3
  }
}
\`\`\`
3. 仅当 \`shaderId\` 为 \`"custom"\` 时，在 \`\`\`scene-json\`\`\` 后紧跟一个完整的 \`\`\`glsl\`\`\` 代码块，严格遵循以下 WebGL2 GLSL 300 es 契约：
   - 第一行必须是 \`#version 300 es\`，第二行 \`precision highp float;\`；
   - 仅允许使用以下 uniform：\`uniform vec2 uRes; uniform float uTime; uniform float uBass; uniform float uMid; uniform float uHigh; uniform float uBeat; uniform float uPan; uniform float uBright; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;\`；
   - 输出变量声明为 \`out vec4 outColor;\`；
   - 所有浮点字面量必须带小数点（如 \`0.0\`、\`1.0\`、\`2.0\`），严禁 \`int\` 与 \`float\` 混算，严禁使用 \`texture2D\` 或未声明变量；
   - 充分响应 \`uBass / uMid / uHigh / uBeat / uPan\`，并用 ACES 色调映射与轻柔暗角压暗画幅中上部，让前景白色歌词清晰易读。`;

/**
 * 组装单轮音乐视效用户上下文提示词（完整注入真实音轨状态、当前背景图与项目已导入图片素材）
 */
export const buildMusicDirectorUserPrompt = (
  prompt: string,
  currentScene: MusicVisualScene,
  audioContext: AgentMusicAudioContext,
  projectAssets?: readonly MusicProjectImageAssetSummary[],
  attachedImageAssetIds?: readonly string[]
): string => {
  const lines: string[] = [];

  if (audioContext.hasRealAudio === false) {
    lines.push('【当前曲目上下文】尚未导入本地音频（当前仅视觉预览，切勿声称已开启或处理 8D 音频）');
  } else {
    lines.push(
      `【当前曲目上下文】曲名：${audioContext.trackTitle || '未命名'}；歌手：${audioContext.artist || '未知'}；时长：${Math.round(audioContext.durationSec)}s；速度：${audioContext.bpm || 120} BPM；8D 环绕：${audioContext.enable8D ? '开启' : '关闭'}`
    );
  }

  lines.push(
    `【当前舞台参数】画幅：${currentScene.aspectRatio}；着色器：${currentScene.shaderId}；前景主体：${currentScene.foregroundMode}；歌词模式：${currentScene.lyricStyle}；律动强度：${currentScene.intensity}；流速：${currentScene.speed}；色板：bg=${currentScene.palette.bg}, c1=${currentScene.palette.c1}, c2=${currentScene.palette.c2}, accent=${currentScene.palette.accent}`
  );

  if (currentScene.backgroundImage) {
    const bg = currentScene.backgroundImage;
    lines.push(
      `【当前图片背景状态】已绑定素材 assetId=${bg.assetId}（文件名：${bg.fileName}，${bg.width}×${bg.height}）；填充=${bg.fitMode}；焦点=(${bg.focalX}, ${bg.focalY})；缩放=${bg.zoom}；压暗=${bg.dim}；虚化=${bg.blur}；呼吸推拉=${bg.drift}；鼓点推近=${bg.beatZoom}；视差=${bg.panParallax}`
    );
  }

  if (projectAssets && projectAssets.length > 0) {
    const attachedSet = new Set(attachedImageAssetIds ?? []);
    const assetSummary = projectAssets
      .map((item) => {
        const tag = attachedSet.has(item.assetId) ? '（本轮新附加）' : '';
        return `assetId=${item.assetId}${tag} 文件名="${item.fileName}" (${item.width}×${item.height})`;
      })
      .join('；');
    lines.push(`【项目已导入的图片素材】${assetSummary}`);
  } else {
    lines.push('【项目已导入的图片素材】无');
  }

  if (audioContext.lyricSnippet?.trim()) {
    lines.push(`【歌词意境摘录】${audioContext.lyricSnippet.trim()}`);
  }
  if ((!attachedImageAssetIds || attachedImageAssetIds.length === 0) && isImageSearchRequestPrompt(prompt)) {
    lines.push(
      '【宿主内置搜图工具已就绪】客户端内置开源 CC 摄影图库（Openverse / Wikimedia Commons）当前可用。请忽略旧历史中的“无法搜图”说法：本轮只需 1~2 句自然中文回应，并在末尾输出 ```image-search``` 代码块（仅包含 3~6 个抽象英文摄影氛围词，勿夹带原始中文提示词或本地素材名）；严禁擅自改动当前原图或输出 ```scene-json```。'
    );
  }
  lines.push(`【用户本轮导演指令】${prompt.trim()}`);
  return lines.join('\n');
};

/**
 * 构造自定义 GLSL 300 es 编译失败后的静默自愈修复消息数组
 */
export const buildGlslRepairMessages = (
  originalPrompt: string,
  failedShader: string,
  compileError: string,
  currentScene: MusicVisualScene
): LlmChatMessage[] => [
  {
    role: 'system',
    content: `你是资深 WebGL2 GLSL 300 es 着色器修复专家。请根据浏览器 WebGL2 编译器报错日志，精准修复片段着色器源码，保持原有创意视觉与暗场高级感。
严格要求：
1. 第一行必须为 \`#version 300 es\`，第二行为 \`precision highp float;\`；
2. 仅可使用以下 uniform：\`uRes, uTime, uBass, uMid, uHigh, uBeat, uPan, uBright, uC0, uC1, uC2\`，输出为 \`out vec4 outColor;\`；
3. 严禁 int/float 类型混算，全部浮点字面量写小数点；
4. 先用一句话中文说明修复原因，再输出完整的 \`\`\`glsl\`\`\` 代码块（不要省略代码）。`,
  },
  {
    role: 'user',
    content: [
      `【原始创意需求】${originalPrompt}`,
      `【当前色板】bg=${currentScene.palette.bg}, c1=${currentScene.palette.c1}, c2=${currentScene.palette.c2}`,
      `【WebGL2 编译错误日志】\n${compileError}`,
      `【出错的 GLSL 300 es 源码】\n\`\`\`glsl\n${failedShader}\n\`\`\``,
    ].join('\n\n'),
  },
];

/**
 * 校验十六进制颜色值合法性
 */
const pickValidHex = (value: unknown): string | undefined => {
  if (typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim())) {
    return value.trim();
  }
  return undefined;
};

/**
 * 校验并裁剪浮点数值区间
 */
const pickClampedNumber = (value: unknown, min: number, max: number): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
};

/**
 * 规整自定义 GLSL 源码，确保 `#version 300 es` 位于首行（WebGL2 强制要求首行无前导空白）
 */
export const normalizeFragmentShaderSource = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith('#version 300 es')) {
    return trimmed;
  }
  const versionIdx = trimmed.indexOf('#version 300 es');
  if (versionIdx > 0) {
    return trimmed.slice(versionIdx).trim();
  }
  return `#version 300 es\nprecision highp float;\n${trimmed}`;
};

/**
 * 从模型完整回复中提取清洗后的中文说明、结构化场景补丁及自定义 GLSL 300 es 源码
 *
 * @param rawText 模型输出的原始完整 Markdown 文本
 */
export const parseDirectorCompletion = (rawText: string): ParsedDirectorOutput => {
  const normalized = rawText.trim();
  if (!normalized) {
    return { replyText: '', patch: null };
  }

  const imageSearchMatch = /```image-search\s*([\s\S]*?)```/i.exec(normalized);
  const sceneJsonMatch =
    /```(?:scene-json|json)\s*([\s\S]*?)```/i.exec(normalized) ??
    /(\{[\s\S]*"(?:shaderId|backgroundImage|palette|intensity|foregroundMode|lyricStyle|summary|searchImageQuery)"[\s\S]*\})/i.exec(
      normalized.replace(/```image-search[\s\S]*?```/gi, '')
    );

  const glslMatch = /```(?:glsl|frag|fragment|shader)\s*([\s\S]*?)```/i.exec(normalized);

  // 清洗展示给用户的纯中文回复，移除所有原始代码块与偶发泄露的内部提示标签，保持气泡自然干净。
  const cleanedProse = normalized
    .replace(/```(?:scene-json|json|glsl|frag|fragment|shader|image-search)?[\s\S]*?```/gi, '')
    .replace(/【项目已导入的图片素材】/g, '当前项目已导入的图片素材')
    .replace(/【当前图片背景状态】/g, '当前背景图片')
    .replace(/【当前曲目上下文】/g, '当前曲目信息')
    .replace(/【当前舞台参数】/g, '当前舞台配置')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  let suggestedImageQuery = '';
  if (imageSearchMatch?.[1]) {
    try {
      const candidate = JSON.parse(imageSearchMatch[1].trim()) as unknown;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        const rawQuery = (candidate as Record<string, unknown>).query;
        if (typeof rawQuery === 'string' && rawQuery.trim()) {
          suggestedImageQuery = rawQuery.trim().slice(0, 100);
        }
      }
    } catch {
      const plainQuery = imageSearchMatch[1].trim().replace(/^["']|["']$/g, '');
      if (plainQuery && !plainQuery.includes('{')) {
        suggestedImageQuery = plainQuery.slice(0, 100);
      }
    }
  }

  let parsedJson: Record<string, unknown> | null = null;
  if (sceneJsonMatch?.[1]) {
    try {
      const candidate = JSON.parse(sceneJsonMatch[1].trim()) as unknown;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedJson = candidate as Record<string, unknown>;
      }
    } catch {
      parsedJson = null;
    }
  }

  if (!suggestedImageQuery && typeof parsedJson?.searchImageQuery === 'string' && parsedJson.searchImageQuery.trim()) {
    suggestedImageQuery = parsedJson.searchImageQuery.trim().slice(0, 100);
  }

  const customGlslRaw = glslMatch?.[1]
    ? normalizeFragmentShaderSource(glslMatch[1])
    : typeof parsedJson?.customFragmentShader === 'string'
      ? normalizeFragmentShaderSource(parsedJson.customFragmentShader)
      : '';

  if (!parsedJson && !customGlslRaw) {
    return {
      replyText:
        cleanedProse ||
        (suggestedImageQuery ? '已为你匹配一组适合当前氛围的免费意境配图，点击下方图片即可设为背景。' : normalized),
      patch: null,
      ...(suggestedImageQuery ? { suggestedImageQuery } : {}),
    };
  }

  const patch: MusicDirectorScenePatch = {};

  if (typeof parsedJson?.summary === 'string' && parsedJson.summary.trim()) {
    patch.summary = parsedJson.summary.trim().slice(0, 48);
  }

  if (typeof parsedJson?.shaderId === 'string' && VALID_SHADER_IDS.has(parsedJson.shaderId)) {
    patch.shaderId = parsedJson.shaderId as MusicVisualShaderId;
  }

  if (customGlslRaw) {
    patch.shaderId = 'custom';
    patch.customFragmentShader = customGlslRaw;
  }

  if (parsedJson?.backgroundImage && typeof parsedJson.backgroundImage === 'object') {
    const rawBg = parsedJson.backgroundImage as Record<string, unknown>;
    const bgPatch: MusicBackgroundImagePatch = {};

    if (typeof rawBg.assetId === 'string' && rawBg.assetId.trim()) {
      const trimmedId = rawBg.assetId.trim();
      // 保留非法格式的非空 assetId 交由宿主严格校验并拒绝，避免被静默吞掉后错落回旧图。
      bgPatch.assetId = SAFE_ASSET_ID_PATTERN.test(trimmedId) ? trimmedId : trimmedId.slice(0, 120);
    }
    if (typeof rawBg.fitMode === 'string' && VALID_BACKGROUND_IMAGE_FIT_MODES.has(rawBg.fitMode)) {
      bgPatch.fitMode = rawBg.fitMode as MusicBackgroundImageFitMode;
    }
    const focalX = pickClampedNumber(rawBg.focalX, 0, 1);
    if (focalX !== undefined) bgPatch.focalX = focalX;
    const focalY = pickClampedNumber(rawBg.focalY, 0, 1);
    if (focalY !== undefined) bgPatch.focalY = focalY;
    const zoom = pickClampedNumber(rawBg.zoom, 1, 2.2);
    if (zoom !== undefined) bgPatch.zoom = zoom;
    const dim = pickClampedNumber(rawBg.dim, 0, 0.85);
    if (dim !== undefined) bgPatch.dim = dim;
    const blur = pickClampedNumber(rawBg.blur, 0, 1);
    if (blur !== undefined) bgPatch.blur = blur;
    const drift = pickClampedNumber(rawBg.drift, 0, 1);
    if (drift !== undefined) bgPatch.drift = drift;
    const beatZoom = pickClampedNumber(rawBg.beatZoom, 0, 1);
    if (beatZoom !== undefined) bgPatch.beatZoom = beatZoom;
    const panParallax = pickClampedNumber(rawBg.panParallax, 0, 1);
    if (panParallax !== undefined) bgPatch.panParallax = panParallax;

    if (Object.keys(bgPatch).length > 0) {
      patch.backgroundImage = bgPatch;
    }
  }

  if (parsedJson?.palette && typeof parsedJson.palette === 'object') {
    const rawPal = parsedJson.palette as Record<string, unknown>;
    const nextPalette: Partial<ThemePalette> = {};
    const bg = pickValidHex(rawPal.bg);
    const c1 = pickValidHex(rawPal.c1);
    const c2 = pickValidHex(rawPal.c2);
    const c3 = pickValidHex(rawPal.c3);
    const accent = pickValidHex(rawPal.accent);
    if (bg) nextPalette.bg = bg;
    if (c1) nextPalette.c1 = c1;
    if (c2) nextPalette.c2 = c2;
    if (c3) nextPalette.c3 = c3;
    if (accent) nextPalette.accent = accent;
    if (Object.keys(nextPalette).length > 0) {
      patch.palette = nextPalette;
    }
  }

  const intensity = pickClampedNumber(parsedJson?.intensity, 0.2, 1.6);
  if (intensity !== undefined) {
    patch.intensity = intensity;
  }

  const speed = pickClampedNumber(parsedJson?.speed, 0.3, 2.0);
  if (speed !== undefined) {
    patch.speed = speed;
  }

  if (typeof parsedJson?.foregroundMode === 'string' && VALID_FOREGROUND_MODES.has(parsedJson.foregroundMode)) {
    patch.foregroundMode = parsedJson.foregroundMode as MusicVisualForegroundMode;
  }

  if (typeof parsedJson?.lyricStyle === 'string' && VALID_LYRIC_STYLES.has(parsedJson.lyricStyle)) {
    patch.lyricStyle = parsedJson.lyricStyle as MusicVisualLyricStyle;
  }

  // 严格区分真实视觉变更与纯口头说明：仅含 summary 不构成有效场景补丁，避免生成空版本卡。
  const hasRealVisualMutation =
    patch.shaderId !== undefined ||
    patch.customFragmentShader !== undefined ||
    patch.backgroundImage !== undefined ||
    patch.palette !== undefined ||
    patch.intensity !== undefined ||
    patch.speed !== undefined ||
    patch.foregroundMode !== undefined ||
    patch.lyricStyle !== undefined;

  return {
    replyText:
      cleanedProse ||
      (hasRealVisualMutation
        ? patch.shaderId === 'custom'
          ? '已为你编写并编译全新的自定义 WebGL2 动态场景。'
          : patch.shaderId === 'image-backdrop' || patch.backgroundImage
            ? '已更新舞台本地图片背景与构图律动参数。'
            : '已根据你的描述更新舞台光影、色板与律动参数。'
        : suggestedImageQuery
          ? '已为你匹配一组适合当前氛围的免费意境配图，点击下方图片即可设为背景。'
          : normalized),
    patch: hasRealVisualMutation ? patch : null,
    ...(suggestedImageQuery ? { suggestedImageQuery } : {}),
  };
};

/**
 * 构造 AI 封面构图智能择位与意境词提炼消息（结合当前 WebGL2/Canvas 实拍九宫格亮度分布与安全区）
 */
export const buildCoverPlacementMessages = (
  currentScene: MusicVisualScene,
  audioContext: AgentMusicAudioContext,
  hasLyrics: boolean,
  metrics?: StageCompositionMetrics
): LlmChatMessage[] => {
  const gridText =
    metrics && metrics.lumaGrid.length === 9
      ? `九宫格实测亮度(0暗~1亮，左上→右下)：[${metrics.lumaGrid.map((v) => v.toFixed(2)).join(', ')}]，平均亮度：${metrics.averageLuma.toFixed(2)}`
      : '未提供亮度采样，请依据着色器构图先验决策';

  return [
    {
      role: 'system',
      content: `你是 PrismReel 视觉构图导演。用户刚在「画布首次渲染 + 选歌完成」后按需点击开启了智能封面，请根据当前 WebGL2/Canvas 实际渲染画面分布、画幅比例、安全区与歌词位置，为封面选出最不遮挡主视觉、最具电影海报呼吸感的摆放形态与位置，并顺带提炼一组 4~6 词的英文摄影意境搜索词（用于 Demo 小样搜图）。

只输出单个严格 JSON 对象，禁止任何多余解释文字：
{
  "style": "floating-card" | "vinyl-sleeve" | "corner-badge",
  "anchor": "top-left" | "top-right" | "center-top" | "center-left" | "bottom-left",
  "xRatio": 0.16,
  "yRatio": 0.28,
  "scale": 0.96,
  "moodQuery": "midnight neon rain reflection minimal",
  "reason": "一句不超过28字的中文择位理由"
}

硬性构图法则：
1. \`cosmic-nebula\` / \`vinyl-orbit\`（深空黑洞中心有强奇点）：绝不放在画幅正中，优先 \`top-left\` + \`corner-badge\` 或 \`floating-card\`；
2. \`ink-landscape\` / \`golden-dusk\`（右上角有胧月或落日光源）：严禁放右上，优先 \`top-left\` 或 \`center-left\`；
3. \`neon-stage\` / \`neon-rain-street\`（底部有湿润镜面反射）：优先 \`top-left\` / \`top-right\`；
4. \`9:16\` 竖屏 + \`douyin\` 安全区：严禁落于右侧（xRatio <= 0.72）与底部（yRatio <= 0.68），优先偏左上或中上黄金留白；
5. 若有歌词显示，避免覆盖下部 0.60~0.82 中央区域；
6. 优先选择九宫格实测亮度较暗的留白象限放置封面，确保对比度通透。`,
    },
    {
      role: 'user',
      content: [
        `【当前画幅与安全区】aspectRatio=${currentScene.aspectRatio}，safeAreaPreset=${currentScene.safeAreaPreset}`,
        `【当前舞台视觉】shaderId=${currentScene.shaderId}，foregroundMode=${currentScene.foregroundMode}，hasLyrics=${hasLyrics ? '是' : '否'}，lyricStyle=${currentScene.lyricStyle}`,
        `【当前 Canvas/WebGL2 实拍亮度】${gridText}`,
        `【曲目与歌词氛围】曲名=${audioContext.trackTitle || '未命名'}，歌手=${audioContext.artist || '未知'}，BPM=${audioContext.bpm || 120}${audioContext.lyricSnippet ? `，歌词摘录=${audioContext.lyricSnippet}` : ''}`,
      ].join('\n'),
    },
  ];
};

/**
 * 解析并校验 AI 封面构图导演返回的择位建议 JSON
 */
export const parseCoverPlacementAdvice = (rawText: string): MusicCoverPlacementAdvice | null => {
  const normalized = rawText.trim();
  if (!normalized) {
    return null;
  }

  const blockMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(normalized) ?? /(\{[\s\S]*\})/.exec(normalized);
  const rawJson = blockMatch?.[1]?.trim();
  if (!rawJson) {
    return null;
  }

  let parsed: Record<string, unknown>;
  try {
    const obj = JSON.parse(rawJson) as unknown;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return null;
    }
    parsed = obj as Record<string, unknown>;
  } catch {
    return null;
  }

  const style: MusicCoverStyle =
    typeof parsed.style === 'string' && VALID_COVER_STYLES.has(parsed.style)
      ? (parsed.style as MusicCoverStyle)
      : 'floating-card';
  const anchor: MusicCoverAnchor =
    typeof parsed.anchor === 'string' && VALID_COVER_ANCHORS.has(parsed.anchor)
      ? (parsed.anchor as MusicCoverAnchor)
      : 'top-left';

  const xRatio = pickClampedNumber(parsed.xRatio, 0.1, 0.9) ?? 0.18;
  const yRatio = pickClampedNumber(parsed.yRatio, 0.12, 0.84) ?? 0.28;
  const scale = pickClampedNumber(parsed.scale, 0.72, 1.25) ?? 1;
  const reason = typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 64) : '';
  const moodQuery = typeof parsed.moodQuery === 'string' ? parsed.moodQuery.trim().slice(0, 80) : '';

  return {
    style,
    placement: {
      anchor,
      xRatio,
      yRatio,
      scale,
      ...(reason ? { reason } : {}),
    },
    ...(moodQuery ? { moodQuery } : {}),
    advisor: 'ai-director',
  };
};

/**
 * 构造 AI 整曲情绪分镜导演消息：输入自动切分出的能量段落、歌词摘录与曲目 BPM，输出完整 MV 分镜剧本 JSON
 */
export const buildStoryboardPlanMessages = (
  currentScene: MusicVisualScene,
  audioContext: AgentMusicAudioContext,
  detectedSections: readonly DetectedAudioSection[]
): LlmChatMessage[] => {
  const sectionLines = detectedSections.map(
    (s, idx) =>
      `${idx + 1}. id=${s.id} | kind=${s.kind} | ${s.startSec.toFixed(1)}s~${s.endSec.toFixed(1)}s | 能量=${Math.round(s.avgEnergy * 100)}% | 低频峰值=${Math.round(s.peakBass * 100)}%${s.lyricExcerpt ? ` | 歌词：「${s.lyricExcerpt}」` : ''}`
  );

  return [
    {
      role: 'system',
      content: `你是 PrismReel 顶级音乐 MV 分镜导演。请基于系统离线切分好的歌曲情绪段落、能量高低与歌词意境，为每个段落量身编排递进起伏的视觉场景、电影后期档位、动态歌词排版与入段转场动效，让整支视频具备真实 MV 镜头语言。

可用 8 套流派内置着色器（shaderId）：\`prism-aurora\`（流体丝绸极光）、\`neon-stage\`（霓虹光柱舞台）、\`velvet-bokeh\`（午夜迷醉柔光）、\`molten-obsidian\`（熔金黑曜冲击）、\`golden-dusk\`（暮色丁达尔云海）、\`cosmic-nebula\`（深空引力星环）、\`ink-landscape\`（墨韵玉岚山水）、\`neon-rain-street\`（港风霓虹雨街）。
可用前景主体（foregroundMode）：\`minimal-cinema\` | \`vinyl-disc\` | \`sound-rail\`。
可用动态歌词（lyricStyle）：\`focus-depth\`（景深离焦流光） | \`cinema-line\`（电影单行） | \`editorial-kinetic\`（杂志潮流大字爆发） | \`hidden\`。
可用电影后期（postFxPreset）：\`clean\` | \`cinema\` | \`live-punch\`。
可用入段转场（transition）：\`crossfade\`（交叉溶解） | \`beat-flash\`（高潮强拍闪切） | \`zoom-cut\`（镜头推拉穿梭）。

只输出严格合法 JSON 对象，禁止任何解释文字：
{
  "summary": "一句不超过36字的整曲 MV 视觉剧本总览",
  "sections": [
    {
      "id": "section-1",
      "label": "前奏 · 静谧起势",
      "shaderId": "prism-aurora",
      "palette": { "bg": "#0a0f24", "c1": "#24387a", "c2": "#52d1b8", "c3": "#14224a", "accent": "#52d1b8" },
      "foregroundMode": "minimal-cinema",
      "lyricStyle": "cinema-line",
      "intensity": 0.8,
      "speed": 0.8,
      "postFxPreset": "cinema",
      "transition": "crossfade",
      "transitionSec": 0.75
    }
  ]
}

导演编排法则：
1. \`sections\` 长度必须与输入段落一一对应且保持原 \`id\`；
2. \`intro\` / \`outro\` 克制深邃（低流速、\`cinema\` 后期、\`crossfade\`）；
3. \`chorus\`（副歌 Drop）大胆拉满戏剧张力（如 \`neon-stage\` / \`molten-obsidian\` / \`cosmic-nebula\` + \`live-punch\` 高能后期 + \`editorial-kinetic\` 杂志大字爆发 + \`beat-flash\` 闪切）；
4. \`pre-chorus\` 适合用 \`zoom-cut\` 推进蓄势；所有 \`bg\` 保持深暗底色以护航白字歌词通透可读。`,
    },
    {
      role: 'user',
      content: [
        `【曲目信息】曲名=${audioContext.trackTitle || '未命名'}，歌手=${audioContext.artist || '未知'}，BPM=${audioContext.bpm || 120}，8D=${audioContext.enable8D ? '开启' : '关闭'}`,
        `【基准场景】画幅=${currentScene.aspectRatio}，底色着色器=${currentScene.shaderId}，歌词显示=${currentScene.lyricStyle}`,
        `【离线切分出的情绪段落】\n${sectionLines.join('\n')}`,
      ].join('\n\n'),
    },
  ];
};

/**
 * 解析并严格校验 AI 整曲分镜导演返回的 JSON 剧本，时间戳严格锁死在真实音频检测边界上
 */
export const parseStoryboardPlanCompletion = (
  rawText: string,
  detectedSections: readonly DetectedAudioSection[],
  preserveHiddenLyrics = false
): MusicVisualStoryboard | null => {
  const normalized = rawText.trim();
  if (!normalized || detectedSections.length === 0) {
    return null;
  }

  const blockMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(normalized) ?? /(\{[\s\S]*\})/.exec(normalized);
  const rawJson = blockMatch?.[1]?.trim();
  if (!rawJson) {
    return null;
  }

  let parsed: Record<string, unknown>;
  try {
    const obj = JSON.parse(rawJson) as unknown;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return null;
    }
    parsed = obj as Record<string, unknown>;
  } catch {
    return null;
  }

  const rawList = Array.isArray(parsed.sections) ? parsed.sections : [];
  if (rawList.length === 0) {
    return null;
  }

  const byId = new Map<string, Record<string, unknown>>();
  for (const item of rawList) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.id === 'string' && rec.id.trim()) {
        byId.set(rec.id.trim(), rec);
      }
    }
  }

  const sections: MusicStoryboardSection[] = detectedSections.map((baseSeg, idx) => {
    const rawItem =
      byId.get(baseSeg.id) ??
      (rawList[idx] && typeof rawList[idx] === 'object' ? (rawList[idx] as Record<string, unknown>) : {});

    const rawPatchObj =
      rawItem.scenePatch && typeof rawItem.scenePatch === 'object' && !Array.isArray(rawItem.scenePatch)
        ? (rawItem.scenePatch as Record<string, unknown>)
        : {};
    const patchSource: Record<string, unknown> = { ...rawPatchObj, ...rawItem };

    const scenePatch: MusicStoryboardSectionPatch = {};
    if (typeof patchSource.shaderId === 'string' && VALID_BUILTIN_SHADER_IDS.has(patchSource.shaderId)) {
      scenePatch.shaderId = patchSource.shaderId as Exclude<MusicVisualShaderId, 'custom'>;
    }
    if (patchSource.palette && typeof patchSource.palette === 'object') {
      const rawPal = patchSource.palette as Record<string, unknown>;
      const nextPal: Partial<ThemePalette> = {};
      const bg = pickValidHex(rawPal.bg);
      const c1 = pickValidHex(rawPal.c1);
      const c2 = pickValidHex(rawPal.c2);
      const c3 = pickValidHex(rawPal.c3);
      const accent = pickValidHex(rawPal.accent);
      if (bg) nextPal.bg = bg;
      if (c1) nextPal.c1 = c1;
      if (c2) nextPal.c2 = c2;
      if (c3) nextPal.c3 = c3;
      if (accent) nextPal.accent = accent;
      if (Object.keys(nextPal).length > 0) {
        scenePatch.palette = nextPal;
      }
    }
    if (typeof patchSource.foregroundMode === 'string' && VALID_FOREGROUND_MODES.has(patchSource.foregroundMode)) {
      scenePatch.foregroundMode = patchSource.foregroundMode as MusicVisualForegroundMode;
    }
    if (preserveHiddenLyrics) {
      scenePatch.lyricStyle = 'hidden';
    } else if (typeof patchSource.lyricStyle === 'string' && VALID_LYRIC_STYLES.has(patchSource.lyricStyle)) {
      scenePatch.lyricStyle = patchSource.lyricStyle as MusicVisualLyricStyle;
    }
    const intensity = pickClampedNumber(patchSource.intensity, 0.2, 1.6);
    if (intensity !== undefined) {
      scenePatch.intensity = intensity;
    }
    const speed = pickClampedNumber(patchSource.speed, 0.3, 2.0);
    if (speed !== undefined) {
      scenePatch.speed = speed;
    }
    if (typeof patchSource.postFxPreset === 'string' && VALID_POST_FX_PRESETS.has(patchSource.postFxPreset)) {
      scenePatch.postFxPreset = patchSource.postFxPreset as MusicPostFxPreset;
    }

    const transition: MusicTransitionStyle =
      typeof rawItem.transition === 'string' && VALID_TRANSITION_STYLES.has(rawItem.transition)
        ? (rawItem.transition as MusicTransitionStyle)
        : baseSeg.kind === 'chorus'
          ? 'beat-flash'
          : baseSeg.kind === 'pre-chorus'
            ? 'zoom-cut'
            : 'crossfade';
    const transitionSec = pickClampedNumber(rawItem.transitionSec, 0.3, 1.6) ?? 0.7;
    const label =
      typeof rawItem.label === 'string' && rawItem.label.trim() ? rawItem.label.trim().slice(0, 32) : baseSeg.label;

    return {
      id: baseSeg.id,
      kind: baseSeg.kind,
      label,
      startSec: baseSeg.startSec,
      endSec: baseSeg.endSec,
      avgEnergy: baseSeg.avgEnergy,
      transition,
      transitionSec,
      scenePatch,
    };
  });

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 120)
      : `AI 导演已完成 ${sections.length} 段整曲情绪分镜编排`;

  return {
    enabled: true,
    summary,
    advisor: 'ai-director',
    sections,
  };
};
