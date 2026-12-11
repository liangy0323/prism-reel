import { createPinia, setActivePinia } from 'pinia';
import { ref, shallowRef } from 'vue';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import {
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_MUSIC_VISUAL_SCENE,
  EXPORT_MAX_RENDERED_WAV_BYTES,
} from '@prism-reel/shared';
import type { MusicVisualProject, UpdateMusicProjectInput } from '@prism-reel/shared';

import type { WebAudioMusicPlayer } from '../../src/engine';
import { useMusicVisualStore } from '../../src/stores';
import { estimateRenderedWavBytes, resolveExportAudioPlan } from '../../src/utils';
import {
  createScopedRequestGuard,
  useStudioAudioImport,
} from '../../src/views/music-visual/components/studio-view/composables/use-studio-audio-import';

/**
 * 构造可控 resolve 时机的延迟 Promise，用于精确复现慢读/快读音频文件竞态
 */
const createDeferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const makeProject = (id: string, name: string): MusicVisualProject => ({
  id,
  name,
  scene: { ...DEFAULT_MUSIC_VISUAL_SCENE, palette: { ...DEFAULT_MUSIC_VISUAL_SCENE.palette } },
  audio: null,
  lyrics: [],
  coverDataUrl: '',
  lastModelId: null,
  createdAt: 1,
  updatedAt: 1,
});

describe('渲染端导出音轨预判与音频导入竞态回归', () => {
  it('P1-2：超长音频（>160 MiB）在预渲染前自动切换本地源混流并告知差异，无本地路径时明确报错而非静音', () => {
    const shortBytes = estimateRenderedWavBytes(180);
    expect(shortBytes).toBeLessThan(EXPORT_MAX_RENDERED_WAV_BYTES);

    const normalPlan = resolveExportAudioPlan({
      outputDurationSec: 180,
      hasDecodedAudio: true,
      localAudioPath: 'D:\\music\\normal.mp3',
    });
    expect(normalPlan.strategy).toBe('rendered-wav');
    if (normalPlan.strategy === 'rendered-wav') {
      expect(normalPlan.notice).toBe('');
    }

    // 18 分钟音频约 181 MiB，超过 160 MiB 上限
    const longWithSource = resolveExportAudioPlan({
      outputDurationSec: 1080,
      hasDecodedAudio: true,
      localAudioPath: 'D:\\music\\long-dj-mix.mp3',
    });
    expect(longWithSource.strategy).toBe('source-file');
    if (longWithSource.strategy === 'source-file') {
      expect(longWithSource.notice).toContain('15 分钟');
    }

    // 超限且缺失本地原始路径时必须报错，绝不降级成 none 静音
    const longWithoutSource = resolveExportAudioPlan({
      outputDurationSec: 1080,
      hasDecodedAudio: true,
      localAudioPath: null,
    });
    expect(longWithoutSource.strategy).toBe('error');
    if (longWithoutSource.strategy === 'error') {
      expect(longWithoutSource.reason).toContain('15 分钟');
    }

    const silentPlan = resolveExportAudioPlan({
      outputDurationSec: 15,
      hasDecodedAudio: false,
      localAudioPath: null,
    });
    expect(silentPlan.strategy).toBe('none');
  });

  it('P1-3：连续导入慢读旧文件与快读新文件、以及读取期间切换项目时，绝不乱序覆盖或跨项目误写', async () => {
    let activeId: string | null = 'proj-a';
    const guard = createScopedRequestGuard(() => activeId);
    const tok1 = guard.begin()!;
    const tok2 = guard.begin()!;
    expect(guard.isCurrent(tok1)).toBe(false);
    expect(guard.isCurrent(tok2)).toBe(true);
    activeId = 'proj-b';
    expect(guard.isCurrent(tok2)).toBe(false);

    const activeProject = ref<MusicVisualProject | null>(makeProject('proj-1', '项目一'));
    const committed: { projectId?: string; fileName?: string }[] = [];
    let storyboardInvalidatedCount = 0;

    const slowDeferred = createDeferred<ArrayBuffer>();
    const fastDeferred = createDeferred<ArrayBuffer>();
    const switchedDeferred = createDeferred<ArrayBuffer>();

    const mockPlayer = {
      pause: () => undefined,
      clearTrack: () => undefined,
      setTrimRange: () => undefined,
      setAudioFx: () => undefined,
      setMuted: () => undefined,
      seek: (sec: number) => sec,
      play: async () => false,
      loadAudioBytes: async () => ({
        durationSec: 12,
        bpm: 120,
        waveformPeaks: new Float32Array([0.3, 0.7]),
        frameCount: 360,
        framesPerSec: 30,
        bassEnvelope: new Float32Array(360),
        midEnvelope: new Float32Array(360),
        highEnvelope: new Float32Array(360),
        beatEnvelope: new Float32Array(360),
        spectrumFrames: new Float32Array(360 * 32),
      }),
    } as unknown as WebAudioMusicPlayer;

    const { importAudioFileToStudio, getPendingAudioReady } = useStudioAudioImport({
      activeProject,
      audioPlayer: mockPlayer,
      liveScene: ref({ ...DEFAULT_MUSIC_VISUAL_SCENE, palette: { ...DEFAULT_MUSIC_VISUAL_SCENE.palette } }),
      liveLyrics: ref([]),
      liveTrackTitle: ref(''),
      liveArtist: ref(''),
      liveTrim: ref({ ...DEFAULT_AUDIO_TRIM_RANGE }),
      liveEnable8D: ref(true),
      liveAudioFxPreset: ref('8d-orbit'),
      liveAudioFxIntensity: ref(0.7),
      livePlaybackRate: ref(1),
      liveEffectivePlaybackRate: ref(1),
      isPlaying: ref(false),
      isAudioMuted: ref(false),
      hasRealAudioTrack: ref(false),
      isAnalyzingAudio: ref(false),
      audioAnalysisError: ref(''),
      analyzedDurationSec: ref(0),
      analyzedBpm: ref(0),
      waveformPeaks: shallowRef(new Float32Array(0)),
      isResolvingLyrics: ref(false),
      lyricStatusMessage: ref(''),
      activeStoryboardSectionId: ref(null),
      storyboardStatusMessage: ref(''),
      getWantAutoPlayAfterLoad: () => false,
      setWantAutoPlayAfterLoad: () => undefined,
      stopPlaybackLoop: () => undefined,
      startPlaybackLoop: () => undefined,
      syncPreviewPosition: () => undefined,
      requestStaticRedraw: () => undefined,
      cloneSceneDraft: (scene) => ({ ...scene, palette: { ...scene.palette } }),
      commitProjectPatchNow: async (patch: Omit<UpdateMusicProjectInput, 'id'>, expectedProjectId?: string) => {
        if (expectedProjectId && activeProject.value?.id !== expectedProjectId) {
          return;
        }
        committed.push({ projectId: expectedProjectId, fileName: patch.audio?.fileName });
      },
      consumePendingAudioFile: () => null,
      invalidatePendingStoryboard: () => {
        storyboardInvalidatedCount += 1;
      },
      readFileArrayBuffer: (file: File) => {
        if (file.name === 'slow.mp3') {
          return slowDeferred.promise;
        }
        if (file.name === 'fast.mp3') {
          return fastDeferred.promise;
        }
        return switchedDeferred.promise;
      },
    });

    const slowFile = new File([new Uint8Array(16)], 'slow.mp3', { type: 'audio/mpeg' });
    const fastFile = new File([new Uint8Array(16)], 'fast.mp3', { type: 'audio/mpeg' });

    const slowTask = importAudioFileToStudio(slowFile);
    expect(getPendingAudioReady()).toBe(slowTask);
    const fastTask = importAudioFileToStudio(fastFile);
    expect(getPendingAudioReady()).toBe(fastTask);
    await slowTask;
    expect(storyboardInvalidatedCount).toBe(2);

    // 快文件先读完并落盘，随后慢文件才返回
    fastDeferred.resolve(new ArrayBuffer(16));
    await fastTask;
    expect(getPendingAudioReady()).toBeNull();
    slowDeferred.resolve(new ArrayBuffer(16));
    await slowTask;

    expect(committed.length).toBeGreaterThanOrEqual(1);
    expect(committed.every((item) => item.fileName === 'fast.mp3' && item.projectId === 'proj-1')).toBe(true);

    // 读取期间切换到 proj-2，proj-1 的延迟读取必须完全丢弃
    committed.length = 0;
    const crossFile = new File([new Uint8Array(16)], 'cross.mp3', { type: 'audio/mpeg' });
    const crossTask = importAudioFileToStudio(crossFile);
    activeProject.value = makeProject('proj-2', '项目二');
    switchedDeferred.resolve(new ArrayBuffer(16));
    await crossTask;

    expect(committed).toHaveLength(0);
  });

  afterEach(() => {
    rs.unstubAllGlobals();
  });

  it('起始页自然语言提示词一次性暂存消费，空白串不入队且切项目/退出制作页自动清空防串写', async () => {
    setActivePinia(createPinia());
    rs.stubGlobal('window', {});
    const store = useMusicVisualStore();

    store.stagePendingDirectorPrompt({ prompt: '   ', modelId: 'model-a' });
    expect(store.consumePendingDirectorPrompt()).toBeNull();

    store.stagePendingDirectorPrompt({ prompt: '  赛博霓虹雨夜，跟随鼓点呼吸  ', modelId: 'model-deepseek' });
    expect(store.consumePendingDirectorPrompt()).toEqual({
      prompt: '赛博霓虹雨夜，跟随鼓点呼吸',
      modelId: 'model-deepseek',
    });
    // 一次性消费后不可重复触发
    expect(store.consumePendingDirectorPrompt()).toBeNull();

    // 打开已有历史项目或退出制作页时，必须清空遗留暂存指令
    const created = await store.createAndOpenProject({ name: '历史项目' });
    store.stagePendingDirectorPrompt({ prompt: '不应泄漏到旧项目', modelId: null });
    await store.openProject(created.id);
    expect(store.consumePendingDirectorPrompt()).toBeNull();

    store.stagePendingDirectorPrompt({ prompt: '退出制作页后作废', modelId: 'model-qwen' });
    store.exitStudio();
    expect(store.consumePendingDirectorPrompt()).toBeNull();
  });
});
