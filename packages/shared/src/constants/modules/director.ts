import type {
  MusicBackgroundImagePatch,
  MusicDirectorAudioSnapshot,
  MusicStoryboardMode,
  MusicVisualAudioMeta,
} from '../../types/modules/music-visual';

/**
 * 识别导演是否尝试选用快捷预设。旧版着色器也只供历史项目读取与手动选择。
 */
export const isDirectorPresetSelection = (requested: string, current?: string): boolean =>
  requested !== current && requested !== 'custom' && requested !== 'custom-3d' && requested !== 'image-backdrop';

/**
 * 模型主动选用预设时的共享诊断，指出可执行的原创媒介。
 */
export const DIRECTOR_PRESET_REJECTION =
  'AI 导演不可匹配快捷体验预设，请为当前曲目原创编写 custom（GLSL）或 custom-3d（3D 场景）。';

/**
 * 明确要求构建模型或立体舞台时走声明式 3D。
 */
export const isDirectorThreeSceneRequest = (prompt: string): boolean =>
  prompt.split(/[，。！？,；;\n:：]/).some((part) => {
    if (/(?:不要|不用|别|无需|禁止|移除|去掉|不需要).{0,6}(?:3d|三维|立体|建模)/i.test(part)) return false;
    return /(?:3d|三维)\s*(?:(?:一个|一台|一套)\s*)?(?:建模|舞台|场景|空间|镜头|模型|物体|唱片机|黑胶|磁带机|钢琴|房间|渲染|动画|$)|建模|立体(?:舞台|空间|唱片机|黑胶)|(?:做|搭建|创建|制作|设计|生成).{0,10}\b3d\b/i.test(
      part
    );
  });

/**
 * 支持的分镜模式，由模型工具与持久化共同校验。
 */
export const MUSIC_STORYBOARD_MODES = [
  'image-cinema',
  'song-custom',
  'song-custom-3d',
  'preset-mix',
] as const satisfies readonly MusicStoryboardMode[];

/**
 * 校验整曲源码池中允许被段落引用的固定键。
 */
export const MUSIC_STORYBOARD_SHADER_KEYS = ['main', 'chorus'] as const;

/**
 * 丢弃非 GLSL 300 es 源码与过长内容，编译仍由 WebGL2 宿主负责。
 */
export const sanitizeStoryboardShader = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string' || raw.length > 64 * 1024) return undefined;
  const shader = raw.trim();
  return /^#version 300 es(?:[ \t]*\r?\n)/.test(shader) ? shader : undefined;
};

/**
 * 保留镜头增量值，限制运镜参数范围及图片资产编号格式。
 */
export const sanitizeStoryboardImagePatch = (raw: unknown): MusicBackgroundImagePatch | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const values = raw as Record<string, unknown>;
  const patch: MusicBackgroundImagePatch = {};
  if (typeof values.assetId === 'string' && /^[a-zA-Z0-9_-]{4,120}$/.test(values.assetId)) {
    patch.assetId = values.assetId;
  }
  if (values.fitMode === 'cover' || values.fitMode === 'contain') patch.fitMode = values.fitMode;
  for (const field of ['focalX', 'focalY', 'zoom', 'dim', 'blur', 'drift', 'beatZoom', 'panParallax'] as const) {
    const value = values[field];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const min = field === 'zoom' ? 1 : 0;
    const max = field === 'zoom' ? 2.2 : field === 'dim' ? 0.85 : 1;
    patch[field] = Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
  }
  return Object.keys(patch).length ? patch : undefined;
};

/**
 * 音乐视效导演工具目录。模型提示从这里生成，宿主用同一组稳定名称与参数白名单校验调用。
 */
export const MUSIC_DIRECTOR_TOOLS = {
  update_scene: {
    description: '调整舞台。图片只使用给出的 assetId；原创画面附 glsl 或 scene-3d 围栏。',
    parameters: {
      aspectRatio: '16:9 / 9:16 / 1:1',
      shaderId: 'custom / custom-3d / image-backdrop；只调现有参数时省略',
      backgroundImage:
        'assetId、fitMode（cover / contain）、focalX、focalY、zoom、dim、blur、drift、beatZoom、panParallax',
      palette: 'bg、c1、c2、c3、accent，十六进制颜色',
      intensity: '0.2~1.6',
      speed: '0.3~2.0',
      foregroundMode: '前景模式',
      lyricStyle: '歌词排版模式',
      lyricScale: '0.7~1.5',
      lyricOffsetSec: '-5~5 秒',
      channelWatermark: '频道水印文本，空串清除',
      postFx: 'preset（clean / cinema / live-punch）、bloom、grain、chromaticOnBeat、cameraPunch',
    },
  },
  update_audio_fx: {
    description: '调整真实已导入音轨的空间声场。无音轨时由宿主跳过。',
    parameters: {
      preset: 'off / 8d-orbit / slowed-reverb / lofi-tape / bass-boost',
      intensity: '0~1',
      playbackRate: '0.78~0.94，仅 slowed-reverb 生效，默认 0.86',
    },
  },
  trim_audio: {
    description: '裁剪已完成波形分析的本地音轨。',
    parameters: {
      mode: 'full / loudest-15s / loudest-30s / loudest-60s / custom',
      startSec: 'custom 起点秒数',
      endSec: 'custom 终点秒数',
      enableFade: '布尔值，开启首尾淡入淡出',
    },
  },
  manage_cover: {
    description: '调整封面，缺少封面时通过当前音轨的智能封面链路解析。',
    parameters: {
      enabled: '布尔值',
      style: 'floating-card / vinyl-sleeve / corner-badge（也接受 badge）',
      anchor: 'top-left / top-right / bottom-left / bottom-right / center / center-top / center-left',
      scale: '0.65~1.35',
      applyPalette: '布尔值，采用封面提取的配色',
    },
  },
  plan_storyboard: {
    description: '生成整曲情绪分镜或暂停已有分镜。生成需要本地音轨，并独立于即时场景版本保存。',
    parameters: {
      action: 'generate / disable',
      mode: 'image-cinema / song-custom / song-custom-3d；省略时由宿主决定',
      transitionStyle: 'crossfade / beat-flash / zoom-cut',
    },
  },
  search_images: {
    description: '仅在用户明确要求联网搜图时检索 CC 开源候选，不改变作品。',
    parameters: { query: '3~6 个抽象英文摄影氛围词' },
  },
  ask_clarification: {
    description: '仅在意图有实质歧义且无法安全默认时提问，不改变作品。',
    parameters: { question: '简短问题', options: '可选字符串数组' },
  },
} as const;

/**
 * 验证模型返回的名称是音乐视效工具目录中的自有键。
 */
export const isMusicDirectorTool = (name: string): name is keyof typeof MUSIC_DIRECTOR_TOOLS =>
  Object.hasOwn(MUSIC_DIRECTOR_TOOLS, name);

/**
 * 获取本地音源身份。没有导入编号的历史项目用路径和文件名的指纹识别，便于旧项目首次升级。
 */
export const getMusicAudioSourceKey = (audio: MusicVisualAudioMeta | null): string => {
  if (!audio) return '';
  if (audio.sourceId) return `id:${audio.sourceId}`;
  const legacySource = `${audio.localPath ?? ''}\0${audio.fileName}`;
  let hash = 2166136261;
  for (let index = 0; index < legacySource.length; index++) {
    hash = Math.imul(hash ^ legacySource.charCodeAt(index), 16777619);
  }
  return `legacy:${(hash >>> 0).toString(16)}`;
};

/**
 * 从规范化音轨提取版本所需的最小状态，省略标题、文件和波形数据。
 */
export const getMusicDirectorAudioSnapshot = (
  audio: MusicVisualAudioMeta | null
): MusicDirectorAudioSnapshot | undefined => {
  if (!audio) return undefined;
  return {
    audioSourceKey: getMusicAudioSourceKey(audio),
    audioFx: {
      enable8D: audio.enable8D,
      panSpeedHz: audio.panSpeedHz,
      reverbMix: audio.reverbMix,
      fxPreset: audio.fxPreset,
      fxIntensity: audio.fxIntensity,
      playbackRate: audio.playbackRate,
    },
    trim: { ...audio.trim },
  };
};

/**
 * 比较跨进程 JSON 草稿与持久化快照，按字段忽略对象键序和缺省值。
 * 共用引用和字符串短路，避免重复序列化封面等数据。
 * 与存储约定一致，可选字段缺省和取值为 undefined 等价，数组顺序有意义。
 *
 * @param left 待比较的草稿。
 * @param right 另一份草稿或持久化结果。
 * @param normalizedKey 已由调用方归一化比较的顶层字段，嵌套记录仍完整比较。
 * @returns 是否具有同样的 JSON 字段值。
 */
export const equalDirectorDraftValue = (left: unknown, right: unknown, normalizedKey?: string): boolean => {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => equalDirectorDraftValue(item, right[index]))
    );
  }
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return (
    Object.keys(a).every((key) => key === normalizedKey || equalDirectorDraftValue(a[key], b[key])) &&
    Object.keys(b).every((key) => key === normalizedKey || Object.hasOwn(a, key) || b[key] === undefined)
  );
};
