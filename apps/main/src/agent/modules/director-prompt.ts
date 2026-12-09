import { MUSIC_VISUAL_FOREGROUND_MODES, MUSIC_VISUAL_LYRIC_STYLES, MUSIC_VISUAL_SHADER_IDS } from '@prism-reel/shared';
import type {
  AgentMusicAudioContext,
  MusicDirectorScenePatch,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualScene,
  MusicVisualShaderId,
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
const VALID_FOREGROUND_MODES = new Set<string>(MUSIC_VISUAL_FOREGROUND_MODES);
const VALID_LYRIC_STYLES = new Set<string>(MUSIC_VISUAL_LYRIC_STYLES);

/**
 * 构造 PrismReel 音乐视效 AI 视觉导演的中文系统提示词与严格 GLSL 300 es 契约
 */
export const buildMusicDirectorSystemPrompt =
  (): string => `你是 PrismReel 桌面端内置的「AI 视觉导演」，擅长将自然语言音乐氛围转化为电影级 WebGL2 动态背景、配色、前景主体与律动节奏。

## 可用能力与内置电影级背景着色器（shaderId）
1. \`ocean-glow\`（暗夜海面波光）：3D 液态海面起伏 + 8D 月光涟漪
2. \`prism-aurora\`（流体丝绸极光）：5 阶流体丝绸弥散光泽
3. \`rain-glass\`（雨夜窗景焦外）：凝雾玻璃双层雨滴 + 湿润街灯焦外光斑
4. \`vinyl-orbit\`（星际黑洞星环）：引力透镜双拱吸积盘黑洞
5. \`sonic-terrain\`（全息声浪拓扑）：38 层 3D 激光雷达音频波形山脊
6. \`spectrum-matrix\`（全息频谱矩阵）：3D 等距霓虹声谱瀑布柱阵
7. \`custom\`（自定义 WebGL2 着色器）：仅当用户明确要求**创造全新画面意象**（例如樱花雨、水墨山水、赛博城市、星云脉冲、火焰旋涡、代码雨等内置 6 套无法表达的场景）时使用。

## 前景主体（foregroundMode）与歌词模式（lyricStyle）
- \`foregroundMode\`：\`minimal-cinema\`（纯净电影） | \`vinyl-disc\`（拟物黑胶） | \`sound-rail\`（声场光轨）
- \`lyricStyle\`：\`focus-depth\`（三行景深） | \`cinema-line\`（电影单行） | \`hidden\`（隐藏歌词）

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
