import { equalDirectorDraftValue, getMusicAudioSourceKey, getMusicDirectorAudioSnapshot } from '@prism-reel/shared';
import type {
  DirectorActionTraceItem,
  DirectorToolCall,
  MusicDirectorShaderStatus,
  MusicTransitionStyle,
  MusicStoryboardMode,
  MusicVisualAudioMeta,
  MusicVisualScene,
  Custom3DSceneSpec,
} from '@prism-reel/shared';
import type { AgentMusicRequestOutcome, StudioDirectorInputs } from '@/types';
import { mergeDirectorDraft, waitForDirectorOperation } from '@/utils/modules/agent-turn-runner';
import {
  getDirectorSceneChange,
  resolveDirectorAudioAction,
  validateDirectorAction,
} from './director-action-validation';
import { mergeDirectorPatchIntoScene } from './music-director-tools';
import { applyStudioCoverSettings, pauseStudioStoryboard } from './studio-media-tools';
import { formatDirectorError } from './use-director-session';

/**
 * 以实际合并成功的字段说明舞台变更，优先展示会明显改变成片的设置。
 */
const describeSceneChange = (before: MusicVisualScene, after: MusicVisualScene, fallback: string): string => {
  const labels: string[] = [];
  if (before.aspectRatio !== after.aspectRatio) labels.push(`切换至 ${after.aspectRatio} 画幅`);
  if (
    after.shaderId === 'image-backdrop' &&
    (before.shaderId !== after.shaderId || !equalDirectorDraftValue(before.backgroundImage, after.backgroundImage))
  ) {
    labels.push('原图背景');
  } else if (before.shaderId !== after.shaderId) labels.push('舞台背景');
  if (!equalDirectorDraftValue(before.postFx, after.postFx)) {
    const preset = after.postFx?.preset;
    labels.push(preset === 'cinema' ? '电影胶片' : preset === 'live-punch' ? '现场冲击' : '电影后期');
  }
  if (before.channelWatermark !== after.channelWatermark) labels.push('频道水印');
  if (
    before.lyricStyle !== after.lyricStyle ||
    before.lyricScale !== after.lyricScale ||
    before.lyricOffsetSec !== after.lyricOffsetSec
  )
    labels.push('歌词排版');
  if (!equalDirectorDraftValue(before.palette, after.palette)) labels.push('舞台色板');
  return labels.slice(0, 4).join(' · ') || fallback;
};

/**
 * 校验并归约本轮原子动作，跟踪可独立提交的场景及音轨字段。
 * 这里仅准备数据和检验资源，提交、舞台更新、外部搜图和分镜任务由回合负责。
 */
export const createDirectorActionDraft = (
  inputs: StudioDirectorInputs,
  context: {
    prompt: string;
    modelId: string | null;
    projectId: string;
    signal: AbortSignal;
    isCurrent: () => boolean;
    baseScene: MusicVisualScene;
    baseAudio: MusicVisualAudioMeta | null;
    preferredAssetId?: string;
    requiredAssetId?: string;
    allowsSceneEdit: boolean;
    requiredMedium?: 'custom' | 'custom-3d';
    allowsSearch: boolean;
    repairCode: (code: string, error: string, attempt: number) => Promise<AgentMusicRequestOutcome | null>;
    repairThree: (spec: Custom3DSceneSpec, error: string, attempt: number) => Promise<AgentMusicRequestOutcome | null>;
  }
) => {
  const { baseScene, baseAudio, signal } = context;
  let scene = baseScene;
  let audio = baseAudio;
  let compileAttempts = 0;
  let shaderStatus: MusicDirectorShaderStatus = 'none';
  let question = '';
  let storyboard: { transitionStyle?: MusicTransitionStyle; mode?: MusicStoryboardMode } | null = null;
  const trace: DirectorActionTraceItem[] = [];
  const changes: Array<{
    tool: string;
    label: string;
    sceneBefore: MusicVisualScene;
    sceneAfter: MusicVisualScene;
    audioBefore: MusicVisualAudioMeta | null;
    audioAfter: MusicVisualAudioMeta | null;
    usesAudioCover: boolean;
  }> = [];

  /**
   * 校验真实背景图片或自定义源码。如果编译修复耗尽，保留上一可用背景和其他合法调整。
   */
  const validateScene = async (candidate: MusicVisualScene): Promise<MusicVisualScene | null> => {
    if (candidate.shaderId === 'image-backdrop' && candidate.backgroundImage) {
      if (
        candidate.backgroundImage.assetId !== scene.backgroundImage?.assetId ||
        !inputs.getBackgroundImageForScene(candidate)
      ) {
        const image = await waitForDirectorOperation(
          inputs.syncBackgroundImageCache(context.projectId, candidate.backgroundImage.assetId),
          signal
        );
        if (!context.isCurrent() || !image) return null;
      }
      shaderStatus = 'image-backdrop';
    } else if (
      candidate.shaderId === 'custom' &&
      (candidate.shaderId !== scene.shaderId || candidate.customFragmentShader !== scene.customFragmentShader)
    ) {
      const engine = inputs.stageEngine;
      const original = candidate.customFragmentShader;
      if (!engine || !original) return null;
      let shader = original;
      let result = engine.compileCustomShader(shader);
      while (!result.ok && compileAttempts < 2) {
        const repair = await context.repairCode(shader, result.error ?? 'WebGL2 编译失败。', ++compileAttempts);
        if (!context.isCurrent()) return null;
        if (repair?.patch?.customFragmentShader) {
          shader = repair.patch.customFragmentShader;
          result = engine.compileCustomShader(shader);
        }
      }
      if (!result.ok) {
        shaderStatus = 'custom-fallback';
        trace.push({
          tool: 'update_scene',
          label: '自定义着色器',
          status: 'failed',
          detail: '编译修复失败，保留原背景。',
        });
        return {
          ...candidate,
          shaderId: scene.shaderId,
          customFragmentShader: scene.customFragmentShader,
          custom3dScene: scene.custom3dScene,
          backgroundImage: scene.backgroundImage,
        };
      }
      shaderStatus = shader === original ? 'custom-ok' : 'custom-repaired';
      return { ...candidate, customFragmentShader: shader };
    } else if (candidate.shaderId === 'custom-3d') {
      const original = candidate.custom3dScene;
      const stage = inputs.stageEngine;
      if (!original || !stage) return null;
      if (scene.shaderId === 'custom-3d' && equalDirectorDraftValue(original, scene.custom3dScene)) {
        shaderStatus = 'custom-3d-ok';
        return candidate;
      }
      const meta = { trackTitle: inputs.liveTrackTitle.value, artist: inputs.liveArtist.value };
      let current = candidate;
      let outcome = await waitForDirectorOperation(stage.compileCustom3DScene(current, meta), signal);
      while (!outcome.ok && compileAttempts < 2 && context.isCurrent()) {
        const fixed = await context.repairThree(
          current.custom3dScene!,
          outcome.error ?? '3D 舞台试渲染失败。',
          ++compileAttempts
        );
        if (!context.isCurrent()) return null;
        if (fixed?.patch?.custom3dScene) {
          current = { ...current, custom3dScene: fixed.patch.custom3dScene };
          outcome = await waitForDirectorOperation(stage.compileCustom3DScene(current, meta), signal);
        }
      }
      if (!outcome.ok) {
        shaderStatus = 'custom-3d-fallback';
        trace.push({
          tool: 'update_scene',
          label: '3D 舞台',
          status: 'failed',
          detail: '3D 舞台未通过试渲染，保留原画面。',
        });
        return scene;
      }
      shaderStatus = current.custom3dScene === original ? 'custom-3d-ok' : 'custom-3d-repaired';
      return current;
    } else if (candidate.shaderId !== 'custom') {
      shaderStatus = 'builtin';
    }
    return candidate;
  };

  /**
   * 处理一条动作并记录校验或运行结果。真正的 applied 轨迹留待提交成功后持久化。
   */
  const apply = async (call: DirectorToolCall): Promise<boolean> => {
    const action = validateDirectorAction(call, scene.shaderId, Boolean(context.requiredAssetId));
    if (action.kind === 'invalid') {
      trace.push(action.trace);
      return false;
    }
    const sceneBefore = scene;
    const audioBefore = audio;
    let label = '调整场景';
    let usesAudioCover = false;
    const finish = (status: 'skipped' | 'rejected' | 'failed', detail: string): false => {
      trace.push({ tool: call.tool, label, status, detail });
      return false;
    };
    switch (action.kind) {
      case 'update_scene': {
        if (!context.allowsSceneEdit) return finish('skipped', '本轮仅请求搜图。');
        if (context.requiredMedium && action.patch.shaderId && action.patch.shaderId !== context.requiredMedium) {
          return finish(
            'rejected',
            context.requiredMedium === 'custom-3d'
              ? '请按要求提供 custom-3d 和完整的 scene-3d 场景。'
              : '请为歌曲原创 custom 和可编译的 GLSL。'
          );
        }
        const merged = mergeDirectorPatchIntoScene(
          scene,
          action.patch,
          context.prompt,
          inputs.cloneSceneDraft,
          inputs.projectImageAssets.value,
          context.preferredAssetId,
          context.requiredAssetId,
          inputs.liveLyrics.value.length > 0
        );
        if (!merged.scene) return finish('rejected', merged.invalidReason ?? '场景参数校验失败。');
        if (merged.scene === scene) return finish('skipped', '当前作品已是目标设置。');
        const candidate = await validateScene(merged.scene);
        if (!context.isCurrent()) return false;
        if (!candidate) return finish('failed', '目标图片或着色器不可用。');
        if (candidate === scene) return false;
        if (candidate.aspectRatio !== scene.aspectRatio) label = `切换至 ${candidate.aspectRatio} 画幅`;
        scene = candidate;
        break;
      }
      case 'update_audio_fx':
      case 'trim_audio': {
        label = action.kind === 'update_audio_fx' ? '调整音频声场' : '裁剪音频';
        const next = resolveDirectorAudioAction(action, audio, inputs.waveformPeaks?.value ?? []);
        if (next.status) return finish(next.status, next.detail);
        audio = next.next;
        label = next.label;
        break;
      }
      case 'manage_cover': {
        label = '调整智能封面';
        if (!scene.cover?.dataUrl && action.patch.enabled) {
          if (!audio) return finish('skipped', '请先导入音频或选择本地封面。');
          try {
            const prepared = await inputs.prepareStudioCover?.(scene, context.modelId, false, signal);
            if (!context.isCurrent()) return false;
            if (!prepared) return finish('failed', '未能解析可用封面。');
            scene = { ...scene, cover: prepared.cover };
            usesAudioCover = true;
          } catch (error) {
            return finish('failed', formatDirectorError(error, '无法解析智能封面。'));
          }
        }
        if (!scene.cover?.dataUrl) return finish('skipped', '当前没有可调整的封面。');
        if (action.patch.applyPalette && !scene.cover.extractedPalette) {
          trace.push({ tool: call.tool, label: '应用封面配色', status: 'skipped', detail: '当前封面没有提取配色。' });
        }
        scene = applyStudioCoverSettings(scene, action.patch);
        break;
      }
      case 'plan_storyboard':
        label = '整曲分镜';
        if (action.operation === 'generate') {
          if (!audio) return finish('skipped', '尚未导入或加载本地音频。');
          storyboard = { transitionStyle: action.transitionStyle, mode: action.mode };
          return true;
        }
        scene = pauseStudioStoryboard(scene);
        storyboard = null;
        label = '暂停整曲分镜';
        break;
      case 'search_images':
        label = '检索开源配图';
        return context.allowsSearch || finish('skipped', '本轮未授权联网搜图。');
      case 'ask_clarification':
        question = action.question;
        trace.push({ tool: call.tool, status: 'applied', label: '向你确认创作意图' });
        return true;
    }
    if (!getDirectorSceneChange(sceneBefore, scene) && equalDirectorDraftValue(audioBefore, audio)) {
      return finish('skipped', '当前作品已是目标设置。');
    }
    changes.push({
      tool: call.tool,
      label,
      sceneBefore,
      sceneAfter: scene,
      audioBefore,
      audioAfter: audio,
      usesAudioCover,
    });
    return true;
  };

  /**
   * 把合法动作合并到最新手动草稿。音源变化时只应用与音源无关的动作。
   */
  const merge = (liveScene: MusicVisualScene, liveAudio: MusicVisualAudioMeta | null) => {
    const sameSource = getMusicAudioSourceKey(baseAudio) === getMusicAudioSourceKey(liveAudio);
    let nextScene = liveScene;
    let nextAudio = liveAudio;
    const applied: DirectorActionTraceItem[] = [];
    let lostCoverSource = false;
    for (const change of changes) {
      const { tool, label, usesAudioCover, sceneBefore, sceneAfter, audioBefore, audioAfter } = change;
      const isAudio = tool === 'trim_audio' || tool === 'update_audio_fx';
      lostCoverSource ||= usesAudioCover && !sameSource;
      if (!sameSource && (isAudio || (tool === 'manage_cover' && lostCoverSource))) {
        trace.push({ tool, label, status: 'skipped', detail: '执行期间音轨已更换。' });
        continue;
      }
      const merged = mergeDirectorDraft(sceneBefore, sceneAfter, nextScene);
      const mergedAudio =
        isAudio && audioBefore && audioAfter && nextAudio
          ? mergeDirectorDraft(audioBefore, audioAfter, nextAudio)
          : null;
      const conflicts = [...merged.conflicts, ...(mergedAudio?.conflicts ?? [])].filter((key) => key !== 'moodPrompt');
      if (conflicts.length)
        trace.push({ tool, label: '保留手动设置', status: 'skipped', detail: conflicts.join('、') });
      const changed =
        getDirectorSceneChange(nextScene, merged.state) ||
        Boolean(
          mergedAudio &&
          !equalDirectorDraftValue(
            getMusicDirectorAudioSnapshot(nextAudio),
            getMusicDirectorAudioSnapshot(mergedAudio.state)
          )
        );
      if (changed) {
        applied.push({
          tool,
          label: tool === 'update_scene' ? describeSceneChange(nextScene, merged.state, label) : label,
          status: 'applied',
        });
      }
      nextScene = merged.state;
      nextAudio = mergedAudio?.state ?? nextAudio;
    }
    if (storyboard && !sameSource) {
      trace.push({ tool: 'plan_storyboard', label: '生成整曲分镜', status: 'skipped', detail: '执行期间音轨已更换。' });
    }
    return {
      scene: nextScene,
      audio: nextAudio,
      applied,
      storyboard: sameSource ? storyboard : null,
      shaderStatus,
      question,
    };
  };

  return { apply, merge, trace };
};
