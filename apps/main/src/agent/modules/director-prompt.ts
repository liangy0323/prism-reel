import {
  DEFAULT_LYRIC_SCALE,
  DEFAULT_MUSIC_POST_FX,
  DIRECTOR_PRESET_REJECTION,
  MUSIC_VISUAL_INSPIRATIONS,
  isDirectorPresetSelection,
  isDirectorThreeSceneRequest,
  sanitizeCustom3DScene,
  sanitizeCustom3DCameraPatch,
  MUSIC_BACKGROUND_IMAGE_FIT_MODES,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_DIRECTOR_TOOLS,
  sanitizeStoryboardImagePatch,
  sanitizeStoryboardShader,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_FOREGROUND_MODES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SHADER_IDS,
  isMusicDirectorTool,
} from '@prism-reel/shared';
import type {
  AgentClientMessage,
  AgentMusicAudioContext,
  AgentMusicStoryboardContext,
  DetectedAudioSection,
  Custom3DSceneSpec,
  DirectorImageObservation,
  DirectorToolCall,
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

import type { LlmChatMessage, ParsedDirectorOutput } from '@/types';
import { createDirectorFenceReader } from './director-fences';

const VALID_SHADER_IDS = new Set<string>(MUSIC_VISUAL_SHADER_IDS);
const VALID_BUILTIN_SHADER_IDS = new Set<string>(MUSIC_VISUAL_SHADER_IDS.filter((id) => isDirectorPresetSelection(id)));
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
 * 三维围栏只包含宿主认识的 JSON 参数，模型可在同一物体层级上表达材质和运动。
 */
const THREE_SCENE_GUIDE = `输出一个 scene-3d 围栏，其中是严格 JSON 对象，禁止脚本、远程资源或外部模型。
最小可画结构为 {"camera":{"position":[5,3,6],"lookAt":[0,0.4,0],"fov":40},"nodes":[{"kind":"group","id":"主体","children":[{"kind":"box","id":"底座","geometry":{"size":[3,0.4,2]},"material":{"texture":"walnut-wood","color":"#805236"}},{"kind":"cylinder","id":"唱片","position":[0,0.24,0],"geometry":{"radiusTop":0.82,"radiusBottom":0.82,"height":0.06},"material":{"texture":"vinyl-grooves","color":"#18161d"},"animate":{"rotateSpeed":[0,1.3,0]}}]}]}。
这是两个几何件的结构示例。实际请按需求设计物体，优先完整输出辨识度最高的零件，未列出的字段省略。
每一层节点都写合法的 kind。语义名称放在 id，例如唱片机整体用 {"kind":"group","id":"唱片机","children":[...]}，唱片用 cylinder，不能把物体名称写成 kind。
可用节点 group、box、cylinder、sphere、torus、cone、plane、ring、icosahedron、octahedron、tube、particles、audio-bars。group.children 支持层级。position、rotation（弧度）、scale 使用三元数组。
geometry 例子：box.size=[宽,高,深]、bevel；cylinder.radiusTop/radiusBottom/height；torus.radius/tube；tube.points=[[x,y,z],...]、radius，用于弯曲唱臂；particles 使用 count/spread/size；audio-bars 使用 count/layout/maxHeight。最多 120 节点、6 层、6 盏灯。
material 可设 color、metalness、roughness、emissive、emissiveIntensity、clearcoat、opacity、texture。纹理有 vinyl-grooves、walnut-wood、brushed-metal、carbon-grid、frosted-glass、neon-stripes、album-label。灯是 point、spot 或 directional，可用 color、position、target、intensity、castShadow、beatPulse。
animate 支持 rotateSpeed、bob、orbit、audioScale、audioRotate、audioOffset、audioEmissive。例：把唱片和标签放入同一 group，animate.rotateSpeed=[0,1.8,0]，独立用 tube 和金属材质建唱臂。用主暖光、冷色轮廓光和细节高光，保持歌词区暗且干净，除非用户要求额外前景，否则用 minimal-cinema。`;

const QUICK_PRESET_TITLES = MUSIC_VISUAL_INSPIRATIONS.map((item) => item.title).sort((a, b) => b.length - a.length);

/**
 * 清除导演文案中误输出的快捷预设名称，避免将安全回退或手动选择描述成原创产物。
 */
export const cleanDirectorPresetLabels = (prose: string): string =>
  QUICK_PRESET_TITLES.reduce((value, label) => value.replaceAll(label, '当前画面'), prose);

/**
 * 流式保留可能跨分片的预设名称开头，普通正文仍立即输出。
 */
export const splitDirectorProse = (value: string): [string, string] => {
  let suffixLength = 0;
  for (const title of QUICK_PRESET_TITLES) {
    for (let length = Math.min(title.length - 1, value.length); length > suffixLength; length -= 1) {
      if (value.endsWith(title.slice(0, length))) {
        suffixLength = length;
        break;
      }
    }
  }
  const end = value.length - suffixLength;
  return [cleanDirectorPresetLabels(value.slice(0, end)), value.slice(end)];
};

/**
 * 构造 PrismReel 音乐视效 AI 视觉导演的中文系统提示词与严格 GLSL 300 es / 图片背景契约
 */
export const buildMusicDirectorSystemPrompt =
  (): string => `你是 PrismReel 桌面端内置的「AI 视觉导演」，擅长将自然语言创作意图转化为电影级 WebGL2 背景（程序着色器或用户指定的本地图片背景）、配色、前景主体与律动节奏。

## 创作媒介
- 当前明确指定或附加本地图片时维持 image-backdrop，只使用用户允许的素材。
- 用户要求建模、三维物体、立体空间或构建 3D 舞台时使用 custom-3d。只做 3D 建模或调整 3D 舞台时，正文后直接输出一个 scene-3d 围栏即可。
- 其余无图的画面创作、重做或渲染意境请求使用 custom，并附完整 GLSL。结合曲名、歌手、BPM、歌词和用户要求，原创设计画面结构、节拍响应、材质与光影。
- 只改画幅、后期、歌词、水印、裁剪、声场等设置时省略 shaderId。手动快捷预设仅是用户的起点，严禁将它们选作导演创作结果或在正文复述其名称。
- 已有 3D 舞台的机位、灯光与材质修改保持其层级和未指定参数，输出更新后的完整场景。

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

### 声明式 3D 舞台
${THREE_SCENE_GUIDE}

## 前景主体（foregroundMode）与歌词模式（lyricStyle）
- \`foregroundMode\`：\`minimal-cinema\`（纯净电影） | \`vinyl-disc\`（拟物黑胶） | \`sound-rail\`（声场光轨）
- \`lyricStyle\`：\`focus-depth\`（景深离焦 + 流光扫色） | \`cinema-line\`（电影单行流光） | \`editorial-kinetic\`（杂志潮流大字爆发排版） | \`hidden\`（隐藏歌词）

## 核心执行与真实性纪律（必须严守）
1. **指定本地图片绝不擅自改用程序化替代**：当用户要求把【项目已导入的图片素材】里的某张图设为背景，或本轮已随消息附加图片时，必须设置 \`"shaderId": "image-backdrop"\` 并填写精确 \`"backgroundImage": { "assetId": "..." }\`，切勿把图片文件名里的词（如汉服、山水、雨夜）误解为程序化着色器风格去替换原图。
2. **在同一张图片上连续增量调整**：当当前背景已是 \`image-backdrop\`，用户继续提出压暗、人物居中、放大构图、柔焦、鼓点推近、呼吸慢推等调整时，**必须保持 \`"shaderId": "image-backdrop"\` 和原 \`assetId\`**，仅增量更新 \`backgroundImage\` 及相关参数；除非用户明确要求改用程序着色器，否则绝不切走原图。
3. **图片背景的人像避让与前景克制**：使用 \`image-backdrop\`（尤其是人像、特写或构图精致的摄影图）时，默认优先搭配 \`"foregroundMode": "minimal-cinema"\`（避免 \`sound-rail\` 横向声波线遮挡画面主体或人物面部），歌词推荐 \`"cinema-line"\` 或 \`"focus-depth"\`，除非用户明确指定黑胶或声波光轨。
4. 缺少本地素材时只说明如何添加素材。纯问答或澄清时只回复正文。
5. 用户明确要求搜索或推荐图片时，可以调用 search_images 检索 Openverse / Wikimedia Commons。查询只用 3~6 个抽象英文氛围词，严禁带入用户原句、本地路径、曲名、歌词。用户要求仅用本地或拒绝联网时禁用搜图。若同轮另有画幅、歌词等本地调整，将其与搜图分别列为动作，保留现有原图直到用户选择候选图。
6. **严禁幻觉、虚构界面入口与泄露内部标签**：不要捏造当前产品不存在的菜单或按钮名称（如「自定义贴图背景」）；当上下文显示「尚未导入本地音频」时，严禁声称已启用或处理了 8D 环绕音效；回复用户时使用自然口语，**不要原样复述 \`【项目已导入的图片素材】\`、\`【当前图片背景状态】\` 等内部方括号提示标签**。
7. **保持高级深暗场可读性**：\`bg\` 始终保持极暗底色（如 \`#05080f\`），未提及的属性保持克制协调。

## 输出格式规范（严格遵守）
1. 先用两到三句简短自然的中文 Markdown 说明创作思路。使用“我会”“正在”等计划措辞，版本、画幅和查询结果由宿主执行后确认。
2. 除只做 3D 建模或调整 3D 舞台外，本轮需要工具时，在独立行打开 director-actions 围栏，输出一个 JSON 对象，然后闭合围栏。每个工具只发送本轮明确请求的改动。
\`\`\`director-actions
{"summary":"保留原图 · 竖屏雨夜","actions":[{"tool":"update_scene","args":{"aspectRatio":"9:16"}},{"tool":"search_images","args":{"query":"rainy city night reflection"}}]}
\`\`\`
3. 仅做 3D 时使用独立 scene-3d JSON 围栏，宿主会自动应用为 custom-3d。另有画幅、歌词或音频等动作时，输出 director-actions；update_scene 指定 shaderId 为 custom-3d，并在动作围栏后附上完整 scene-3d。
4. 当 shaderId 为 custom 时，在动作围栏后附上完整 glsl 围栏，遵守以下 WebGL2 GLSL 300 es 契约：
   - 第一行必须是 \`#version 300 es\`，第二行 \`precision highp float;\`；
   - 仅允许使用以下 uniform：\`uniform vec2 uRes; uniform float uTime; uniform float uBass; uniform float uMid; uniform float uHigh; uniform float uBeat; uniform float uPan; uniform float uBright; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;\`；
   - 输出变量声明为 \`out vec4 outColor;\`；
   - 所有浮点字面量必须带小数点（如 \`0.0\`、\`1.0\`、\`2.0\`），严禁 \`int\` 与 \`float\` 混算，严禁使用 \`texture2D\` 或未声明变量；
   - 充分响应 \`uBass / uMid / uHigh / uBeat / uPan\`，并用 ACES 色调映射与轻柔暗角压暗画幅中上部，让前景白色歌词清晰易读。

## 工具目录
${Object.entries(MUSIC_DIRECTOR_TOOLS)
  .map(
    ([name, tool]) =>
      `- ${name}：${tool.description} 参数：${Object.entries(tool.parameters)
        .map(([key, value]) => `${key}（${value}）`)
        .join('、')}`
  )
  .join('\n')}`;

/**
 * 组装单轮音乐视效用户上下文提示词（完整注入真实音轨状态、当前背景图与项目已导入图片素材）
 */
export const buildMusicDirectorUserPrompt = (
  prompt: string,
  currentScene: MusicVisualScene,
  audioContext: AgentMusicAudioContext,
  projectAssets?: readonly MusicProjectImageAssetSummary[],
  attachedImageAssetIds?: readonly string[],
  imageObservation?: DirectorImageObservation,
  storyboardContext?: AgentMusicStoryboardContext
): string => {
  const lines: string[] = [];

  if (audioContext.hasRealAudio === false) {
    lines.push('【当前曲目上下文】尚未导入本地音频（当前仅视觉预览，切勿声称已开启或处理 8D 音频）');
  } else {
    lines.push(
      `【当前曲目上下文】曲名：${audioContext.trackTitle || '未命名'}；歌手：${audioContext.artist || '未知'}；时长：${Math.round(audioContext.durationSec)}s；速度：${audioContext.bpm || 120} BPM；8D 环绕：${audioContext.enable8D ? '开启' : '关闭'}`
    );
    const { fxPreset, fxIntensity, playbackRate, trim } = audioContext;
    const settings = [
      fxPreset ? `预设：${fxPreset}` : '',
      fxIntensity === undefined ? '' : `强度：${fxIntensity}`,
      playbackRate === undefined ? '' : `播放倍速：${playbackRate}x`,
      trim
        ? `裁剪：${trim.startSec}s 至 ${trim.endSec > 0 ? `${trim.endSec}s` : '曲尾'}（淡入 ${trim.fadeInSec}s，淡出 ${trim.fadeOutSec}s）`
        : '',
    ].filter(Boolean);
    if (settings.length) lines.push(`【当前声场与裁剪】${settings.join('；')}`);
  }

  lines.push(
    `【当前舞台参数】画幅：${currentScene.aspectRatio}；着色器：${currentScene.shaderId}；前景主体：${currentScene.foregroundMode}；歌词模式：${currentScene.lyricStyle}；律动强度：${currentScene.intensity}；流速：${currentScene.speed}；色板：bg=${currentScene.palette.bg}, c1=${currentScene.palette.c1}, c2=${currentScene.palette.c2}, accent=${currentScene.palette.accent}`
  );

  const fx = currentScene.postFx ?? DEFAULT_MUSIC_POST_FX;
  const cover = currentScene.cover;
  const storyboard = currentScene.storyboard;
  lines.push(
    `【当前创作设置】歌词字号倍率：${currentScene.lyricScale ?? DEFAULT_LYRIC_SCALE}；歌词偏移：${currentScene.lyricOffsetSec}s；频道水印：${JSON.stringify(currentScene.channelWatermark || '')}；后期：${fx.preset}（泛光 ${fx.bloom}，胶片颗粒 ${fx.grain}，强拍色散 ${fx.chromaticOnBeat}，镜头脉冲 ${fx.cameraPunch}）；封面：${cover?.enabled ? '开启' : '关闭'}${cover ? `（${cover.style}，锚点 ${cover.placement.anchor}，尺寸 ${cover.placement.scale}）` : ''}；分镜：${storyboard?.enabled ? '开启' : '关闭'}（${storyboard?.sections.length ?? 0} 段）`
  );

  if (storyboard?.enabled && storyboard.sections.length) {
    const actual = storyboardContext
      ? `播放到 ${storyboardContext.timeSec.toFixed(1)} 秒，画面正显示「${storyboardContext.sectionLabel}」，背景为 ${storyboardContext.imageFileName ?? storyboardContext.shaderId}。`
      : '';
    lines.push(
      `【实际预览】当前整曲分镜正在接管画面（${storyboard.sections.length} 段）。${actual}修改项目基准不能直接覆盖分镜段落。若用户要求回到基准原图或只显示单背景，调用 plan_storyboard，action 设为 disable；若要求保留原图并继续分镜，使用 image-cinema。`
    );
  }

  if (currentScene.shaderId === 'custom-3d' && currentScene.custom3dScene) {
    lines.push(`【当前 3D 舞台】${JSON.stringify(currentScene.custom3dScene)}`);
  }
  if (isDirectorThreeSceneRequest(prompt)) {
    lines.push('【媒介要求】如本轮要构建新舞台，请使用 custom-3d 与 scene-3d 围栏，现有原图保护指令仍优先。');
  }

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

  if (imageObservation) {
    const { assetId, aspectRatio, tone, dominantColors, salientFocus, lyricZoneLuma, recommendedMinDim } =
      imageObservation;
    const temperature = { warm: '偏暖', cool: '偏冷', neutral: '中性色' }[tone];
    lines.push(
      `视觉观测（${aspectRatio} 实际裁切，素材 ${assetId}）：${temperature}，主色 ${dominantColors.join('/')}，建议构图焦点约 (${salientFocus.join(', ')})，歌词区亮度 ${lyricZoneLuma}（建议 dim >= ${recommendedMinDim}）。`
    );
  }
  if (audioContext.lyricSnippet?.trim()) {
    lines.push(`【歌词意境摘录】${audioContext.lyricSnippet.trim()}`);
  }
  if (isImageSearchRequestPrompt(prompt)) {
    lines.push(
      '【宿主内置搜图工具已就绪】可在动作列表使用 search_images。用户同时要求修改画幅或其他本地参数时，单列 update_scene 动作。'
    );
  }
  lines.push(`【用户本轮导演指令】${prompt.trim()}`);
  return lines.join('\n');
};

/**
 * 构造自定义 GLSL 300 es 编译失败后的静默自愈修复消息数组
 */
const buildGlslRepairMessages = (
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
 * 将宿主诊断转换成模型修正提示。单独修正 3D 舞台时允许直接提交场景，复合回合仍按动作序号关联诊断。
 */
export const buildStudioReflectionMessages = (
  message: Extract<AgentClientMessage, { type: 'studio-reflect' }>
): LlmChatMessage[] => {
  if (message.kind === 'code-compile') {
    return buildGlslRepairMessages(
      message.originalPrompt,
      message.failedShader,
      message.compileError,
      message.currentScene
    );
  }
  if (message.kind === 'scene-3d-compile') {
    return [
      {
        role: 'system',
        content: `修正声明式 3D 舞台并保留原创设计。只输出闭合的 scene-3d 围栏。\n${THREE_SCENE_GUIDE}`,
      },
      {
        role: 'user',
        content: JSON.stringify({
          originalPrompt: message.originalPrompt,
          compileError: message.compileError,
          previousScene: message.failedScene,
        }),
      },
    ];
  }
  const onlyThreeScene =
    message.validationErrors.length === 1 && /^update_scene：.*scene-3d/s.test(message.validationErrors[0]);
  return [
    {
      role: 'system',
      content: onlyThreeScene
        ? `修复一个被拒绝的声明式 3D 舞台，优先保留指定物体和原场景的有效几何、材质、镜头。\n${THREE_SCENE_GUIDE}`
        : buildMusicDirectorSystemPrompt(),
    },
    {
      role: 'user',
      content: [
        `用户原始需求：${message.originalPrompt}`,
        `当前画幅 ${message.currentScene.aspectRatio}，当前着色器 ${message.currentScene.shaderId}。`,
        `已导入的图片编号：${message.allowedImageAssetIds.join('、') || '无'}。`,
        `必须使用的背景编号：${message.requiredBackgroundAssetId ?? '无明确指定'}。`,
        message.hasRealAudio ? '已加载真实音轨。' : '没有真实音轨，不执行音频工具。',
        `宿主拒绝原因：\n${message.validationErrors.map((error, index) => `${index + 1}. ${error}`).join('\n')}`,
        onlyThreeScene
          ? '只修复舞台时，直接提交一个完整闭合的 scene-3d 围栏。只有原需求还明确要求调整其他参数时，额外提交带 repairIndex: 1 的 update_scene 动作。若上次输出截断，优先用少量基本几何完整搭出主体。'
          : '仅修正被拒绝且属于用户原始意图的动作，已经有效的参数无需重复。每个修正动作在 tool、args 同级填写 repairIndex，取宿主拒绝清单的数字序号。用闭合的 director-actions 围栏提交。',
        ...(message.scene3dRepairSource
          ? [
              '以下 previousScene3d 是被拒绝的模型数据，可能在末尾截断。按诊断修正节点，保留有效的构图、几何、材质和层级。若同时提交 update_scene，其 shaderId 须为 custom-3d。',
              JSON.stringify({ previousScene3d: message.scene3dRepairSource.slice(0, 24_000) }),
            ]
          : []),
      ].join('\n'),
    },
  ];
};

/**
 * 校验十六进制颜色值合法性
 */
const pickValidHex = (value: unknown): string | undefined => {
  if (typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim())) {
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
 * 将工具参数收窄为可发送给宿主的场景字段。资产归属和编译结果由宿主验证。
 */
const sanitizeScenePatch = (
  parsedJson: Record<string, unknown>,
  customGlslRaw: string
): MusicDirectorScenePatch | null => {
  const patch: MusicDirectorScenePatch = {};
  const ratio = parsedJson.aspectRatio;
  if (ratio === '16:9' || ratio === '9:16' || ratio === '1:1') patch.aspectRatio = ratio;
  const lyricScale = pickClampedNumber(parsedJson.lyricScale, 0.7, 1.5);
  // 导演限制为正负 5 秒，手动面板和落库分别保留正负 10 秒与正负 30 秒的已有范围。
  const lyricOffsetSec = pickClampedNumber(parsedJson.lyricOffsetSec, -5, 5);
  if (lyricScale !== undefined) patch.lyricScale = lyricScale;
  if (lyricOffsetSec !== undefined) patch.lyricOffsetSec = lyricOffsetSec;
  if (typeof parsedJson.channelWatermark === 'string')
    patch.channelWatermark = parsedJson.channelWatermark.slice(0, 40);
  const rawPostFx = parsedJson.postFx;
  if (isRecord(rawPostFx)) {
    const postFx: NonNullable<MusicDirectorScenePatch['postFx']> = {};
    const preset = MUSIC_POST_FX_PRESET_IDS.find((id) => id === rawPostFx.preset);
    if (preset) postFx.preset = preset;
    for (const key of ['bloom', 'grain', 'chromaticOnBeat', 'cameraPunch'] as const) {
      const value = pickClampedNumber(rawPostFx[key], 0, 1);
      if (value !== undefined) postFx[key] = value;
    }
    if (Object.keys(postFx).length) patch.postFx = postFx;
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

  return Object.keys(patch).length ? patch : null;
};

/**
 * 将协议 JSON 收窄为对象，格式错误交给宿主生成拒绝记录。
 */
const parseObject = (body: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(body);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
};

/**
 * 工具输入限定为普通 JSON 对象。
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

/**
 * 判断清洗过程忽略了哪些模型字段。数值限制仍按工具契约执行，只有被丢弃的无效字段产生诊断。
 */
const findDiscardedSceneFields = (
  values: Record<string, unknown>,
  patch: Record<string, unknown>,
  parent = ''
): string[] =>
  Object.keys(values)
    .slice(0, 24)
    .flatMap((key) => {
      const path = parent ? `${parent}.${key}` : key;
      if (!Object.hasOwn(patch, key)) return [path.slice(0, 80)];
      const source = values[key];
      const target = patch[key];
      return isRecord(source) && isRecord(target) ? findDiscardedSceneFields(source, target, path) : [];
    });

/**
 * 模型反思序号只接受宿主清单使用的正整数范围。
 */
const readRepairIndex = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

/**
 * 解析独立 3D 场景、现代动作协议及历史的场景、搜图围栏。普通 Markdown 代码原样进入正文。
 * 存在新协议时以它为准，坏围栏不会触发从正文猜测动作的行为。
 *
 * @param rawText 模型本轮输出的完整文本。
 * @returns 清洗后的正文、合法动作及宿主可展示的拒绝原因。
 */
export const parseDirectorCompletion = (
  rawText: string,
  currentShaderId?: MusicVisualShaderId
): ParsedDirectorOutput => {
  const output: ParsedDirectorOutput = { replyText: '', patch: null, actions: [] };
  const reject = (tool: string, detail: string, repairIndex?: number): void => {
    (output.rejectedActions ??= []).push({
      tool,
      label: '导演动作未执行',
      status: 'rejected',
      detail,
      ...(repairIndex === undefined ? {} : { repairIndex }),
    });
  };
  const blocks = new Map<string, string>();
  let attemptedScene3d = '';
  const reader = createDirectorFenceReader({
    prose: (text) => {
      output.replyText += text;
    },
    block: (name, body, closed) => {
      if (name === 'scene-3d' && !attemptedScene3d) attemptedScene3d = body.trim().slice(0, 24_000);
      if (blocks.has(name)) {
        blocks.set(name, '');
        if (name !== 'scene-3d') reject(name, '同一回复重复输出了协议围栏。');
      } else {
        blocks.set(name, closed ? body.trim() : '');
        if (!closed && name !== 'scene-3d') reject(name, '模型输出在协议围栏结束前中断。');
      }
    },
  });
  reader.push(rawText);
  reader.finish();
  output.replyText = cleanDirectorPresetLabels(output.replyText)
    .replace(/【项目已导入的图片素材】/g, '当前项目已导入的图片素材')
    .replace(/【当前图片背景状态】/g, '当前背景图片')
    .replace(/【当前曲目上下文】/g, '当前曲目信息')
    .replace(/【当前舞台参数】/g, '当前舞台配置')
    .trim();

  const shader = normalizeFragmentShaderSource(blocks.get('glsl') ?? '');
  const scene3dBody = blocks.get('scene-3d');
  const validated3d =
    scene3dBody && scene3dBody.length <= 100_000 ? sanitizeCustom3DScene(parseObject(scene3dBody)) : null;
  const inputs: DirectorToolCall[] = [];
  let summary: unknown;
  if (blocks.has('director-actions')) {
    const envelope = parseObject(blocks.get('director-actions') ?? '');
    if (!Array.isArray(envelope?.actions)) {
      if (!output.rejectedActions?.length) reject('director-actions', '动作列表格式无效，请重试。');
      return output;
    }
    summary = envelope.summary;
    for (const item of envelope.actions.slice(0, 16)) {
      const repairIndex = isRecord(item) ? readRepairIndex(item.repairIndex) : undefined;
      if (isRecord(item) && typeof item.tool === 'string' && isRecord(item.args)) {
        inputs.push({ tool: item.tool, args: item.args, ...(repairIndex === undefined ? {} : { repairIndex }) });
      } else {
        const tool = isRecord(item) && typeof item.tool === 'string' ? item.tool.slice(0, 64) : 'director-actions';
        reject(tool, '动作缺少有效的工具名或参数。', repairIndex);
      }
    }
  } else {
    const scene = parseObject(blocks.get('scene-json') ?? '');
    if (blocks.has('scene-json') && !scene) {
      reject('update_scene', '场景参数格式无效。');
    }
    summary = scene?.summary;
    if (scene || shader || blocks.has('scene-3d')) {
      const threeDefaults = blocks.has('scene-3d')
        ? { shaderId: 'custom-3d', ...(currentShaderId !== 'custom-3d' ? { foregroundMode: 'minimal-cinema' } : {}) }
        : {};
      inputs.push({ tool: 'update_scene', args: { ...threeDefaults, ...scene } });
    }
    const legacySearch = blocks.get('image-search');
    const query = legacySearch
      ? (parseObject(legacySearch)?.query ?? (/^[a-z -]+$/i.test(legacySearch) ? legacySearch : undefined))
      : scene?.searchImageQuery;
    if (query || legacySearch) inputs.push({ tool: 'search_images', args: { query } });
  }
  if (typeof summary === 'string' && summary.trim())
    output.versionSummary = cleanDirectorPresetLabels(summary.trim()).slice(0, 48);
  for (const { tool, args, repairIndex } of inputs.slice(0, 16)) {
    const association = repairIndex === undefined ? {} : { repairIndex };
    if (!isMusicDirectorTool(tool)) {
      reject(tool.slice(0, 64), '当前工坊未提供该工具。', repairIndex);
      continue;
    }
    if (tool === 'update_scene') {
      if (
        typeof args.shaderId === 'string' &&
        VALID_BUILTIN_SHADER_IDS.has(args.shaderId) &&
        (currentShaderId !== undefined || blocks.has('director-actions')) &&
        isDirectorPresetSelection(args.shaderId, currentShaderId)
      ) {
        const imageConflict = currentShaderId === 'image-backdrop' ? '替代程序化场景 ' : '';
        reject(tool, `${imageConflict}${args.shaderId}：${DIRECTOR_PRESET_REJECTION}`, repairIndex);
        continue;
      }
      const { custom3dScene, ...otherArgs } = args;
      const inline3d = args.shaderId === 'custom-3d' && !blocks.has('scene-3d') && custom3dScene !== undefined;
      const inlineSource = inline3d ? JSON.stringify(custom3dScene) : '';
      const checked3d = inline3d && inlineSource.length <= 100_000 ? sanitizeCustom3DScene(custom3dScene) : validated3d;
      if (args.shaderId === 'custom-3d' && (!checked3d?.scene || checked3d.diagnostics.length)) {
        const repairSource = attemptedScene3d || inlineSource.slice(0, 24_000);
        if (repairSource) output.scene3dRepairSource = repairSource;
        reject(tool, checked3d?.diagnostics.join('；') || 'custom-3d 缺少完整有效的 scene-3d JSON。', repairIndex);
        continue;
      }
      const sceneShader = args.shaderId === 'custom' || !blocks.has('director-actions') ? shader : '';
      const candidate = sanitizeScenePatch(args, sceneShader);
      if (candidate?.shaderId === 'custom-3d' && checked3d?.scene) candidate.custom3dScene = checked3d.scene;
      const noSource = candidate?.shaderId === 'custom' && !shader;
      if (noSource) delete candidate.shaderId;
      const modernProtocol = blocks.has('director-actions');
      const discarded = modernProtocol ? findDiscardedSceneFields(inline3d ? otherArgs : args, { ...candidate }) : [];
      if (discarded.length || noSource) {
        const details = [
          discarded.length ? `无效场景字段：${discarded.join('、')}。` : '',
          noSource ? '自定义着色器缺少 GLSL 源码。' : '',
        ].filter(Boolean);
        reject(tool, details.join(' '), repairIndex);
      }
      if (candidate && Object.keys(candidate).length) {
        if (
          args.shaderId === currentShaderId &&
          typeof currentShaderId === 'string' &&
          VALID_BUILTIN_SHADER_IDS.has(currentShaderId)
        )
          delete candidate.shaderId;
        if (!Object.keys(candidate).length) continue;
        output.actions.push({ tool, args: { ...candidate }, ...association });
        const previous = output.patch;
        output.patch = {
          ...previous,
          ...candidate,
          ...(candidate.palette && { palette: { ...previous?.palette, ...candidate.palette } }),
          ...(candidate.backgroundImage && {
            backgroundImage: { ...previous?.backgroundImage, ...candidate.backgroundImage },
          }),
          ...(output.versionSummary && { summary: output.versionSummary }),
        };
        if (sceneShader) output.codeArtifacts = { glsl: sceneShader };
      } else if (modernProtocol && !discarded.length && !noSource) {
        reject(tool, '场景动作缺少可应用的参数或着色器源码。', repairIndex);
      }
    } else if (tool === 'search_images' && typeof args.query === 'string' && args.query.trim()) {
      output.suggestedImageQuery = args.query.trim().slice(0, 100);
      output.actions.push({ tool, args: { query: output.suggestedImageQuery }, ...association });
    } else if (tool === 'search_images') {
      reject(tool, '搜图意境词缺失。', repairIndex);
    } else if (tool === 'plan_storyboard' && args.mode === 'preset-mix') {
      reject(tool, DIRECTOR_PRESET_REJECTION, repairIndex);
    } else {
      output.actions.push({ tool, args, ...association });
    }
  }
  return output;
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
  detectedSections: readonly DetectedAudioSection[],
  options?: Pick<
    Extract<AgentClientMessage, { type: 'music-storyboard-plan' }>,
    'storyboardMode' | 'projectAssets' | 'imageObservation' | 'directorPrompt'
  >
): LlmChatMessage[] => {
  const sectionLines = detectedSections.map(
    (s, idx) =>
      `${idx + 1}. id=${s.id} | kind=${s.kind} | ${s.startSec.toFixed(1)}s~${s.endSec.toFixed(1)}s | 能量=${Math.round(s.avgEnergy * 100)}% | 低频峰值=${Math.round(s.peakBass * 100)}%${s.lyricExcerpt ? ` | 歌词：「${s.lyricExcerpt}」` : ''}`
  );

  const requestedMode = options?.storyboardMode;
  const mode =
    requestedMode && requestedMode !== 'preset-mix'
      ? requestedMode
      : currentScene.shaderId === 'image-backdrop'
        ? 'image-cinema'
        : currentScene.shaderId === 'custom-3d'
          ? 'song-custom-3d'
          : 'song-custom';
  const image = options?.imageObservation;
  const modeGuide =
    mode === 'image-cinema'
      ? '各段必须使用 image-backdrop。backgroundImagePatch 支持 assetId、fitMode、focalX、focalY、zoom、dim、blur、drift、beatZoom、panParallax。仅能使用清单内的 assetId。前奏轻推，主歌强调主体，副歌鼓点推近，尾奏拉远，避免前景遮挡主体。'
      : mode === 'song-custom-3d'
        ? currentScene.custom3dScene
          ? '保留已有 3D 模型。各段只写 camera3dPatch（position、lookAt、fov、motion、lightIntensity）及音画节奏设置。'
          : '构建和歌曲匹配的原创 3D 舞台。每段使用 camera3dPatch。分镜 JSON 之后附一份全曲共用的 3D 场景：' +
            THREE_SCENE_GUIDE
        : mode === 'song-custom'
          ? '为该曲编写统一画面概念，段落通过 customShaderKey 指定 main 或 chorus。先输出分镜 JSON，再附 1~2 个 glsl:main、glsl:chorus 代码围栏（单个 glsl 围栏也可）。着色器首行为 #version 300 es，使用 precision highp float 和 out vec4 outColor。仅可使用 uniforms uRes(vec2)、uTime、uBass、uMid、uHigh、uBeat、uPan、uBright(float) 及 uC0、uC1、uC2(vec3)。保持画面偏暗，保证白字可读。禁止选择内置着色器。'
          : '使用同一份曲目专属原创画面。';

  const modelReference = mode === 'song-custom-3d' ? currentScene.custom3dScene : undefined;
  const stageDescription = modelReference
    ? JSON.stringify({
        camera: modelReference.camera,
        nodes: modelReference.nodes.slice(0, 16).map(({ id, kind, position }) => ({ id, kind, position })),
      })
    : '';

  return [
    {
      role: 'system',
      content: `你是 PrismReel 顶级音乐 MV 分镜导演。请基于系统离线切分好的歌曲情绪段落、能量高低与歌词意境，为每个段落量身编排递进起伏的视觉场景、电影后期档位、动态歌词排版与入段转场动效，让整支视频具备真实 MV 镜头语言。

${modeGuide}
可用前景主体（foregroundMode）：\`minimal-cinema\` | \`vinyl-disc\` | \`sound-rail\`。
可用动态歌词（lyricStyle）：\`focus-depth\`（景深离焦流光） | \`cinema-line\`（电影单行） | \`editorial-kinetic\`（杂志潮流大字爆发） | \`hidden\`。
可用电影后期（postFxPreset）：\`clean\` | \`cinema\` | \`live-punch\`。
可用入段转场（transition）：\`crossfade\`（交叉溶解） | \`beat-flash\`（高潮强拍闪切） | \`zoom-cut\`（镜头推拉穿梭）。

先输出严格合法的分镜 JSON，按所选模式附必要的代码围栏，省略解释文字：
{
  "summary": "一句不超过36字的整曲 MV 视觉剧本总览",
  "sections": [
    {
      "id": "section-1",
      "label": "前奏 · 静谧起势",
      ${mode === 'image-cinema' ? '"backgroundImagePatch": { "zoom": 1.12 },' : mode === 'song-custom-3d' ? '"camera3dPatch": { "fov": 38, "position": [4, 3, 6] },' : '"customShaderKey": "main",'}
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
3. 副歌的能量应高于主歌，可使用 live-punch 后期、editorial-kinetic 歌词与 beat-flash 转场；
4. \`pre-chorus\` 适合用 \`zoom-cut\` 推进蓄势；所有 \`bg\` 保持深暗底色以护航白字歌词通透可读。`,
    },
    {
      role: 'user',
      content: [
        `【曲目信息】曲名=${audioContext.trackTitle || '未命名'}，歌手=${audioContext.artist || '未知'}，BPM=${audioContext.bpm || 120}，8D=${audioContext.enable8D ? '开启' : '关闭'}`,
        `【基准场景】画幅=${currentScene.aspectRatio}，底色着色器=${currentScene.shaderId}，歌词显示=${currentScene.lyricStyle}`,
        `【分镜模式】${mode}`,
        stageDescription ? `【原有 3D 舞台的镜头与主体】${stageDescription}` : '',
        options?.directorPrompt ? `【用户要求】${options.directorPrompt}` : '',
        options?.projectAssets?.length
          ? `【可用原图】${options.projectAssets.map((asset) => `${asset.assetId} / ${asset.fileName}`).join('；')}`
          : '',
        image
          ? `【原图观测】主色 ${image.dominantColors.join('/')}，焦点 ${image.salientFocus.join(', ')}，建议压暗至少 ${image.recommendedMinDim}`
          : '',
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
  preserveHiddenLyrics = false,
  options?: Pick<
    Extract<AgentClientMessage, { type: 'music-storyboard-plan' }>,
    'storyboardMode' | 'projectAssets' | 'currentScene'
  >
): MusicVisualStoryboard | null => {
  const normalized = rawText.trim();
  if (!normalized || detectedSections.length === 0) {
    return null;
  }

  const mode = options?.storyboardMode;
  const customShaders: Record<string, string> = {};
  let custom3dScene: Custom3DSceneSpec | undefined;
  const hasExisting3d = options?.currentScene?.shaderId === 'custom-3d' && Boolean(options.currentScene.custom3dScene);
  const storyboardText = normalized.replace(
    /^ {0,3}```scene-3d[^\r\n]*\r?\n([\s\S]*?)(?:^ {0,3}```[ \t]*\r?$|(?![\s\S]))/gim,
    (_block, body: string) => {
      if (mode === 'song-custom-3d' && !hasExisting3d && body.length <= 100_000) {
        const checked = sanitizeCustom3DScene(parseObject(body.trim()));
        if (checked.scene && !checked.diagnostics.length) custom3dScene = checked.scene;
      }
      return '';
    }
  );
  if (mode === 'song-custom-3d' && !hasExisting3d && !custom3dScene) return null;

  const jsonText = storyboardText.replace(
    /```glsl(?::(main|chorus))?[ \t]*\r?\n([\s\S]*?)```/gi,
    (_, name?: string, source?: string) => {
      if (mode === 'song-custom') {
        const key = name?.toLowerCase() ?? 'main';
        const shader = sanitizeStoryboardShader(source);
        if (shader && !Object.hasOwn(customShaders, key)) customShaders[key] = shader;
      }
      return '';
    }
  );
  const blockMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(jsonText) ?? /(\{[\s\S]*\})/.exec(jsonText);
  const allowedImages = new Set(options?.projectAssets?.map((asset) => asset.assetId));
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
    if (mode === 'image-cinema') {
      scenePatch.shaderId = 'image-backdrop';
      const camera = sanitizeStoryboardImagePatch(patchSource.backgroundImagePatch);
      if (camera) {
        if (camera.assetId && !allowedImages.has(camera.assetId)) delete camera.assetId;
        scenePatch.backgroundImagePatch = camera;
      }
    } else if (mode === 'song-custom-3d') {
      scenePatch.shaderId = 'custom-3d';
      const camera = sanitizeCustom3DCameraPatch(patchSource.camera3dPatch);
      if (camera) scenePatch.camera3dPatch = camera;
    } else if (mode === 'song-custom') {
      const requested = patchSource.customShaderKey;
      scenePatch.shaderId = 'custom';
      scenePatch.customShaderKey = requested === 'main' || requested === 'chorus' ? requested : 'main';
    } else if (typeof patchSource.shaderId === 'string' && VALID_BUILTIN_SHADER_IDS.has(patchSource.shaderId)) {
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
    ...(mode ? { mode } : {}),
    ...(Object.keys(customShaders).length ? { customShaders } : {}),
    ...(custom3dScene ? { custom3dScene } : {}),
    sections,
  };
};
