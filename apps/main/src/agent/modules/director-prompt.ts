import {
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
  MusicCoverAnchor,
  MusicCoverPlacementAdvice,
  MusicCoverStyle,
  MusicDirectorScenePatch,
  MusicPostFxPreset,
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
}

const VALID_SHADER_IDS = new Set<string>(MUSIC_VISUAL_SHADER_IDS);
const VALID_BUILTIN_SHADER_IDS = new Set<string>(MUSIC_VISUAL_SHADER_IDS.filter((id) => id !== 'custom'));
const VALID_FOREGROUND_MODES = new Set<string>(MUSIC_VISUAL_FOREGROUND_MODES);
const VALID_LYRIC_STYLES = new Set<string>(MUSIC_VISUAL_LYRIC_STYLES);
const VALID_COVER_STYLES = new Set<string>(MUSIC_COVER_STYLES);
const VALID_COVER_ANCHORS = new Set<string>(MUSIC_COVER_ANCHORS);
const VALID_POST_FX_PRESETS = new Set<string>(MUSIC_POST_FX_PRESET_IDS);
const VALID_TRANSITION_STYLES = new Set<string>(MUSIC_TRANSITION_STYLES);

/**
 * 构造 PrismReel 音乐视效 AI 视觉导演的中文系统提示词与严格 GLSL 300 es 契约
 */
export const buildMusicDirectorSystemPrompt =
  (): string => `你是 PrismReel 桌面端内置的「AI 视觉导演」，擅长将自然语言音乐氛围转化为电影级 WebGL2 动态背景、配色、前景主体与律动节奏。

## 可用能力与 8 套内置流派电影级背景着色器（shaderId）
1. \`prism-aurora\`（流体丝绸极光 · 通用/流行/氛围）：5 阶域扭曲液态丝绸与柔光折射
2. \`neon-stage\`（霓虹光柱舞台 · 电音/EDM/打击乐）：碳黑暗场极昼冰晶青/冷白体积激光聚光束与湿润镜面反射
3. \`velvet-bokeh\`（午夜迷醉柔光 · R&B/都市深夜/Slowed）：深勃艮第酒红丝绒雾底与烟熏玫瑰/烛光琥珀柔焦散景
4. \`molten-obsidian\`（熔金黑曜冲击 · 嘻哈/Hip-Hop/Trap）：雕塑哑光黑曜石裂隙熔岩炽金与 808 余烬火星
5. \`golden-dusk\`（暮色丁达尔云海 · 民谣/吉他/治愈）：冷暮靛与黄金落日金边云海、斜射丁达尔体积光束
6. \`cosmic-nebula\`（深空引力星环 · 摇滚/后摇/史诗）：广义相对论引力透镜黑洞与钴蓝深空星云
7. \`ink-landscape\`（墨韵玉岚山水 · 国风/钢琴/轻音乐）：宋画五重松烟水墨远山、石青玉岚流云与胧月寒江
8. \`neon-rain-street\`（港风霓虹雨街 · Lo-Fi/复古港风/爵士）：CineStill 800T 红绿橙柔焦霓虹灯箱、湿柏油倒影与慢门车流尾灯
9. \`custom\`（自定义 WebGL2 着色器）：仅当用户明确要求**创造全新画面意象**（例如樱花粒子雨、赛博代码雨、海底极光水母等内置 8 套无法表达的场景）时使用。

## 前景主体（foregroundMode）与歌词模式（lyricStyle）
- \`foregroundMode\`：\`minimal-cinema\`（纯净电影） | \`vinyl-disc\`（拟物黑胶） | \`sound-rail\`（声场光轨）
- \`lyricStyle\`：\`focus-depth\`（景深离焦 + 流光扫色） | \`cinema-line\`（电影单行流光） | \`editorial-kinetic\`（杂志潮流大字爆发排版） | \`hidden\`（隐藏歌词）

## 视觉审美红线
- 保持高级深暗场对比度（\`bg\` 始终为极暗底色，如 \`#05080f\`），确保白色前景标题与歌词在任何画面上都通透清晰，绝不过曝刺眼。
- 仅修改用户提到或与氛围强相关的字段，未提及的属性保持克制协调。

## 输出格式规范（严格遵守）
1. 先用 **2~3 句精炼自然的中文** 说明你的视觉调整思路（面向创作者，不要提及 JSON 或代码格式）。
2. 紧接着输出一个 \`\`\`scene-json\`\`\` 代码块，包含结构化场景补丁（仅输出合法 JSON，禁止注释与尾逗号）：
\`\`\`scene-json
{
  "summary": "简短中文版本名（6~14字，如：暮紫雨夜 · 强律动黑胶）",
  "shaderId": "ocean-glow",
  "palette": {
    "bg": "#060b14",
    "c1": "#1c3b68",
    "c2": "#60a5fa",
    "c3": "#0d1b33",
    "accent": "#93c5fd"
  },
  "intensity": 1.1,
  "speed": 1.0,
  "foregroundMode": "minimal-cinema",
  "lyricStyle": "focus-depth"
}
\`\`\`
3. 仅当 \`shaderId\` 为 \`"custom"\` 时，在 \`\`\`scene-json\`\`\` 后紧跟一个完整的 \`\`\`glsl\`\`\` 代码块，严格遵循以下 WebGL2 GLSL 300 es 契约：
   - 第一行必须是 \`#version 300 es\`，第二行 \`precision highp float;\`；
   - 仅允许使用以下 uniform：\`uniform vec2 uRes; uniform float uTime; uniform float uBass; uniform float uMid; uniform float uHigh; uniform float uBeat; uniform float uPan; uniform float uBright; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;\`；
   - 输出变量声明为 \`out vec4 outColor;\`；
   - 所有浮点字面量必须带小数点（如 \`0.0\`、\`1.0\`、\`2.0\`），严禁 \`int\` 与 \`float\` 混算，严禁使用 \`texture2D\` 或未声明变量；
   - 充分响应 \`uBass / uMid / uHigh / uBeat / uPan\`，并用 ACES 色调映射与轻柔暗角压暗画幅中上部，让前景白色歌词清晰易读。`;

/**
 * 组装单轮音乐视效用户上下文提示词
 */
export const buildMusicDirectorUserPrompt = (
  prompt: string,
  currentScene: MusicVisualScene,
  audioContext: AgentMusicAudioContext
): string => {
  const lines = [
    `【当前曲目上下文】曲名：${audioContext.trackTitle || '未命名'}；歌手：${audioContext.artist || '未知'}；时长：${Math.round(audioContext.durationSec)}s；速度：${audioContext.bpm || 120} BPM；8D 环绕：${audioContext.enable8D ? '开启' : '关闭'}`,
    `【当前舞台参数】画幅：${currentScene.aspectRatio}；着色器：${currentScene.shaderId}；前景主体：${currentScene.foregroundMode}；歌词模式：${currentScene.lyricStyle}；律动强度：${currentScene.intensity}；流速：${currentScene.speed}；色板：bg=${currentScene.palette.bg}, c1=${currentScene.palette.c1}, c2=${currentScene.palette.c2}, accent=${currentScene.palette.accent}`,
  ];
  if (audioContext.lyricSnippet?.trim()) {
    lines.push(`【歌词意境摘录】${audioContext.lyricSnippet.trim()}`);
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

  const sceneJsonMatch =
    /```(?:scene-json|json)\s*([\s\S]*?)```/i.exec(normalized) ??
    /(\{[\s\S]*"(?:shaderId|palette|intensity|foregroundMode|summary)"[\s\S]*\})/i.exec(normalized);

  const glslMatch = /```(?:glsl|frag|fragment|shader)\s*([\s\S]*?)```/i.exec(normalized);

  // 清洗展示给用户的纯中文回复，移除所有原始代码块，保持气泡优雅干净。
  const cleanedProse = normalized
    .replace(/```(?:scene-json|json|glsl|frag|fragment|shader)?[\s\S]*?```/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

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

  const customGlslRaw = glslMatch?.[1]
    ? normalizeFragmentShaderSource(glslMatch[1])
    : typeof parsedJson?.customFragmentShader === 'string'
      ? normalizeFragmentShaderSource(parsedJson.customFragmentShader)
      : '';

  if (!parsedJson && !customGlslRaw) {
    return {
      replyText: cleanedProse || normalized,
      patch: null,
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

  const hasPatchFields = Object.keys(patch).length > 0;
  return {
    replyText:
      cleanedProse ||
      (patch.shaderId === 'custom'
        ? '已为你编写并编译全新的自定义 WebGL2 动态场景。'
        : '已根据你的描述更新舞台光影、色板与律动参数。'),
    patch: hasPatchFields ? patch : null,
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
