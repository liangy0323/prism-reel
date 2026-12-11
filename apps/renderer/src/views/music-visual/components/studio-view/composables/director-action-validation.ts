import {
  MUSIC_AUDIO_FX_PRESET_IDS,
  DIRECTOR_PRESET_REJECTION,
  isDirectorPresetSelection,
  sanitizeCustom3DScene,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_STYLES,
  MUSIC_DIRECTOR_TOOLS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_STORYBOARD_MODES,
  MUSIC_VISUAL_SHADER_IDS,
  MUSIC_VISUAL_FOREGROUND_MODES,
  MUSIC_VISUAL_LYRIC_STYLES,
  isMusicDirectorTool,
} from '@prism-reel/shared';
import type {
  DirectorActionTraceItem,
  DirectorToolCall,
  MusicDirectorScenePatch,
  MusicVisualAudioMeta,
  MusicVisualScene,
} from '@prism-reel/shared';
import { applyStudioAudioFx, buildStudioTrim } from './studio-media-tools';
import { matchesDirectorVersion } from './music-director-tools';

/**
 * 将模型调用按单个工具校验并收窄。状态归约在独立草稿上执行，可用于反思后重新验证。
 */
export const validateDirectorAction = (
  call: DirectorToolCall,
  currentShaderId?: MusicVisualScene['shaderId'],
  hasRequiredImage = false
) => {
  const { tool, args } = call;
  const rejected = (detail: string) => ({
    kind: 'invalid' as const,
    trace: { tool, status: 'rejected', label: '导演动作未执行', detail } satisfies DirectorActionTraceItem,
  });
  if (!isMusicDirectorTool(tool)) return rejected('当前工坊未提供该工具。');
  const keys = Object.keys(args);
  const allowed = MUSIC_DIRECTOR_TOOLS[tool].parameters;
  if (
    !keys.length ||
    keys.some(
      (key) =>
        !Object.hasOwn(allowed, key) &&
        !(tool === 'update_scene' && (key === 'customFragmentShader' || key === 'custom3dScene'))
    )
  ) {
    return rejected('没有有效参数或包含未声明的参数。');
  }
  const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const invalidNumber = (key: string) => Object.hasOwn(args, key) && !number(args[key]);
  const invalidBoolean = (key: string) => Object.hasOwn(args, key) && typeof args[key] !== 'boolean';
  switch (tool) {
    case 'update_scene': {
      if (
        (args.shaderId !== undefined && !MUSIC_VISUAL_SHADER_IDS.some((id) => id === args.shaderId)) ||
        (args.aspectRatio !== undefined && !['16:9', '9:16', '1:1'].some((id) => id === args.aspectRatio)) ||
        (args.foregroundMode !== undefined &&
          !MUSIC_VISUAL_FOREGROUND_MODES.some((id) => id === args.foregroundMode)) ||
        (args.lyricStyle !== undefined && !MUSIC_VISUAL_LYRIC_STYLES.some((id) => id === args.lyricStyle)) ||
        ['intensity', 'speed', 'lyricScale', 'lyricOffsetSec'].some(invalidNumber) ||
        (args.channelWatermark !== undefined && typeof args.channelWatermark !== 'string')
      ) {
        return rejected('场景枚举、歌词或水印参数无效。');
      }
      if (
        !hasRequiredImage &&
        typeof args.shaderId === 'string' &&
        isDirectorPresetSelection(args.shaderId, currentShaderId)
      ) {
        return rejected(`${args.shaderId}：${DIRECTOR_PRESET_REJECTION}`);
      }
      const patch: MusicDirectorScenePatch = { ...args };
      if (args.custom3dScene !== undefined || args.shaderId === 'custom-3d') {
        const validation = sanitizeCustom3DScene(args.custom3dScene);
        if (!validation.scene || validation.diagnostics.length) {
          return rejected(validation.diagnostics.join('；') || '缺少可渲染的 3D 场景。');
        }
        patch.custom3dScene = validation.scene;
      }
      return { kind: 'update_scene' as const, patch };
    }
    case 'update_audio_fx': {
      const preset = MUSIC_AUDIO_FX_PRESET_IDS.find((id) => id === args.preset);
      if ((args.preset !== undefined && !preset) || invalidNumber('intensity') || invalidNumber('playbackRate')) {
        return rejected('声场预设、强度或播放倍速无效。');
      }
      return {
        kind: 'update_audio_fx' as const,
        patch: {
          preset,
          intensity: number(args.intensity) ? args.intensity : undefined,
          playbackRate: number(args.playbackRate) ? args.playbackRate : undefined,
        },
      };
    }
    case 'trim_audio': {
      const mode = ['full', 'loudest-15s', 'loudest-30s', 'loudest-60s', 'custom'].find((key) => key === args.mode);
      if (!mode || invalidBoolean('enableFade')) return rejected('裁剪模式或淡入淡出参数无效。');
      const enableFade = typeof args.enableFade === 'boolean' ? args.enableFade : undefined;
      const { startSec, endSec } = args;
      if (mode === 'custom') {
        if (!number(startSec) || !number(endSec) || startSec < 0 || endSec <= startSec) {
          return rejected('自定义区间需提供有效的起点和终点。');
        }
        return { kind: 'trim_audio' as const, range: { startSec, endSec }, enableFade };
      }
      return { kind: 'trim_audio' as const, range: mode === 'full' ? null : Number(mode.slice(8, -1)), enableFade };
    }
    case 'manage_cover': {
      const style = MUSIC_COVER_STYLES.find((id) => id === (args.style === 'badge' ? 'corner-badge' : args.style));
      const anchor = MUSIC_COVER_ANCHORS.find((id) => id === args.anchor);
      if (
        (args.style !== undefined && !style) ||
        (args.anchor !== undefined && !anchor) ||
        invalidNumber('scale') ||
        invalidBoolean('enabled') ||
        invalidBoolean('applyPalette')
      )
        return rejected('封面样式、落位、尺寸或开关无效。');
      return {
        kind: 'manage_cover' as const,
        patch: {
          style,
          anchor,
          scale: number(args.scale) ? args.scale : undefined,
          enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
          applyPalette: args.applyPalette === true,
        },
      };
    }
    case 'plan_storyboard': {
      const transitionStyle = MUSIC_TRANSITION_STYLES.find((id) => id === args.transitionStyle);
      if (args.mode === 'preset-mix') return rejected(DIRECTOR_PRESET_REJECTION);
      const mode = MUSIC_STORYBOARD_MODES.find((id) => id === args.mode);
      if (
        (args.action !== 'generate' && args.action !== 'disable') ||
        (args.transitionStyle !== undefined && !transitionStyle) ||
        (args.mode !== undefined && args.mode !== 'auto' && !mode)
      ) {
        return rejected('分镜操作或转场风格无效。');
      }
      return { kind: 'plan_storyboard' as const, operation: args.action, transitionStyle, mode };
    }
    case 'search_images':
      return typeof args.query === 'string' && args.query.trim()
        ? { kind: 'search_images' as const }
        : rejected('搜图意境词缺失。');
    case 'ask_clarification': {
      const question = typeof args.question === 'string' ? args.question.trim().slice(0, 240) : '';
      if (
        !question ||
        (args.options !== undefined &&
          (!Array.isArray(args.options) || args.options.some((value: unknown) => typeof value !== 'string')))
      ) {
        return rejected('缺少清晰有效的澄清问题。');
      }
      const options = Array.isArray(args.options)
        ? (args.options as string[])
            .slice(0, 8)
            .map((value) => value.trim().slice(0, 80))
            .filter(Boolean)
        : [];
      return {
        kind: 'ask_clarification' as const,
        question: [question, ...options.map((value, index) => `${index + 1}. ${value}`)].join('\n'),
      };
    }
  }
};

/**
 * 判断已校验的本地动作是否实际改变作品。相同的当前参数无需创建历史版本。
 */
export const getDirectorSceneChange = (before: MusicVisualScene, after: MusicVisualScene): boolean =>
  !matchesDirectorVersion(before, { ...after, moodPrompt: before.moodPrompt });

/**
 * 计算声场或裁剪草稿。曲目缺失、波形尚未就绪与无变化是可解释的安全跳过。
 */
export const resolveDirectorAudioAction = (
  action: Extract<ReturnType<typeof validateDirectorAction>, { kind: 'update_audio_fx' | 'trim_audio' }>,
  audio: MusicVisualAudioMeta | null,
  peaks: ArrayLike<number>
) => {
  if (!audio) return { status: 'skipped' as const, detail: '尚未导入或加载本地音频。' };
  if (action.kind === 'update_audio_fx') {
    const preset = action.patch.preset ?? audio.fxPreset ?? (audio.enable8D ? '8d-orbit' : 'off');
    if (
      action.patch.playbackRate !== undefined &&
      preset !== 'slowed-reverb' &&
      action.patch.preset === undefined &&
      action.patch.intensity === undefined
    ) {
      return { status: 'skipped' as const, detail: '慢放倍速仅在 Slowed + Reverb 生效。' };
    }
    return {
      next: applyStudioAudioFx(audio, action.patch),
      label: preset === 'slowed-reverb' ? '调整 Slowed + Reverb 声场' : '调整音频声场',
    };
  }
  if (!peaks.length || audio.durationSec <= 0) return { status: 'skipped' as const, detail: '音轨波形尚未分析完成。' };
  const { range } = action;
  if (range && typeof range === 'object' && range.endSec > audio.durationSec)
    return { status: 'rejected' as const, detail: '裁剪终点超过音轨时长。' };
  const trim = buildStudioTrim(
    peaks,
    audio.durationSec,
    range,
    action.enableFade ?? (audio.trim.fadeInSec > 0 || audio.trim.fadeOutSec > 0)
  );
  return { next: { ...audio, trim }, label: '调整音频裁剪区间' };
};
