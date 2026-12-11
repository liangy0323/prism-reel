import { computed, effectScope, ref, shallowRef } from 'vue';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  DEFAULT_MUSIC_VISUAL_SCENE,
  DEFAULT_AUDIO_TRIM_RANGE,
  getMusicDirectorAudioSnapshot,
} from '@prism-reel/shared';
import type {
  AppendMusicDirectorMessageInput,
  ModelProfile,
  MusicCoverCandidate,
  MusicDirectorMessage,
  MusicProjectImageAssetSummary,
  MusicVisualProject,
  MusicVisualScene,
  MusicVisualAudioMeta,
  MusicVisualStoryboard,
  UpdateMusicDirectorMessageTraceInput,
} from '@prism-reel/shared';
import type { StudioDirectorInputs } from '@/types';
import { useStudioDirector } from '@/views/music-visual/components/studio-view/composables/use-studio-director';

const asset: MusicProjectImageAssetSummary = {
  assetId: 'img-local-rain',
  fileName: 'rain.png',
  width: 1920,
  height: 1080,
  mimeType: 'image/png',
  byteLength: 500,
};
const profile: ModelProfile = {
  id: 'local',
  name: '测试模型',
  provider: 'ollama',
  baseUrl: 'http://localhost:11434',
  modelId: 'local',
  hasApiKey: false,
  apiKeyHint: '',
  isDefault: true,
  createdAt: 1,
  updatedAt: 1,
};
const candidate: MusicCoverCandidate = {
  id: 'openverse-choice',
  source: 'openverse',
  title: '雨夜街景',
  dataUrl: '',
  creator: '摄影师',
  license: 'CC BY 4.0',
};
const prompt = '保留这张原图，改成 9:16，再帮我找几张雨夜图';
const plannedReply = '我会保留**原图**。\n\n- 调整竖屏构图\n- 检索雨夜配图';
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/**
 * 由测试精确控制模型和图库返回的时刻，无需引入定时器。
 */
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

/**
 * 用内存模拟主进程的记录和图库响应，通过可控的 Promise 观察模型、事务和搜图之间的真实执行顺序。
 */
const createFixture = (
  saveFails = false,
  replyText = plannedReply,
  waitForCommit?: () => Promise<void>,
  config: {
    audio?: MusicVisualAudioMeta;
    scene?: MusicVisualScene;
    stageEngine?: StudioDirectorInputs['stageEngine'];
    run?: StudioDirectorInputs['runAgentRequest'];
    plan?: StudioDirectorInputs['prepareStudioStoryboard'];
    cover?: StudioDirectorInputs['prepareStudioCover'];
    pendingAudio?: StudioDirectorInputs['getPendingAudioReady'];
    readStoryboardContext?: StudioDirectorInputs['readStoryboardContext'];
  } = {}
) => {
  const scope = effectScope();
  const scene: MusicVisualScene = config.scene ?? {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    aspectRatio: '16:9',
    shaderId: 'image-backdrop',
    backgroundImage: { ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, ...asset },
  };
  const project: MusicVisualProject = {
    id: 'compound-project',
    name: '复合指令',
    scene,
    audio: config.audio ?? null,
    lyrics: [],
    coverDataUrl: '',
    lastModelId: profile.id,
    createdAt: 1,
    updatedAt: 1,
  };
  const activeProject = shallowRef<MusicVisualProject | null>(project);
  const liveScene = shallowRef(scene);
  const liveAudio = shallowRef(project.audio);
  const history = new Map<string, MusicDirectorMessage>();
  const search = deferred<MusicCoverCandidate[]>();
  const searchQueries: string[] = [];
  const traceUpdates: UpdateMusicDirectorMessageTraceInput[] = [];
  const traceWritten = deferred<void>();
  const searching = deferred<void>();
  const model = deferred<void>();
  const thinking = deferred<void>();
  const image = { naturalWidth: asset.width, naturalHeight: asset.height } as HTMLImageElement;

  const record = (input: AppendMusicDirectorMessageInput): MusicDirectorMessage => {
    const message: MusicDirectorMessage = {
      ...input,
      id: String(history.size + 1),
      createdAt: 1,
      versionLabel: input.sceneSnapshot
        ? `V${[...history.values()].filter((item) => item.sceneSnapshot).length + 1}`
        : '',
      versionTitle: input.versionTitle ?? '',
      shaderStatus: input.shaderStatus ?? 'none',
      modelName: input.modelName ?? '',
      sceneSnapshot: input.sceneSnapshot ?? null,
      ...(input.sceneSnapshot
        ? { audioSnapshot: getMusicDirectorAudioSnapshot(activeProject.value?.audio ?? null) }
        : {}),
    };
    history.set(message.id, message);
    return message;
  };
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      electronAPI: {
        musicVisual: {
          appendDirectorMessage: async (input: AppendMusicDirectorMessageInput) => record(input),
          listDirectorMessages: async () => Array.from(history.values()),
          searchCover: async ({ query }: { query: string }) => {
            searchQueries.push(query);
            searching.resolve();
            return { candidates: await search.promise };
          },
          updateDirectorMessageTrace: async (input: UpdateMusicDirectorMessageTraceInput) => {
            traceUpdates.push(input);
            traceWritten.resolve();
            const previous = history.get(input.messageId)!;
            const next = { ...previous, actionTrace: input.actionTrace, content: input.content ?? previous.content };
            history.set(next.id, next);
            return next;
          },
        },
      },
    },
  });
  cleanups.push(() => {
    scope.stop();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  const inputs: StudioDirectorInputs = {
    activeProject,
    liveScene,
    isSettingsOpen: ref(false),
    liveLyrics: ref([]),
    liveTrackTitle: ref(''),
    liveArtist: ref(''),
    analyzedDurationSec: ref(0),
    analyzedBpm: ref(120),
    liveEnable8D: computed(() => false),
    modelList: shallowRef([profile]),
    activeModel: computed(() => profile),
    stageEngine: config.stageEngine ?? null,
    hasActiveStoryboard: computed(() => false),
    activeStoryboardSection: computed(() => null),
    directorBaseFeedback: ref(''),
    startShaderTransition: () => undefined,
    openSettings: () => undefined,
    loadModels: async () => [profile],
    hasRealAudioTrack: ref(Boolean(config.audio)),
    getPendingAudioReady: config.pendingAudio,
    readStoryboardContext: config.readStoryboardContext,
    waveformPeaks: shallowRef(new Float32Array([0.1, 0.3, 0.9, 0.8, 0.2])),
    readAudioDraft: () => liveAudio.value,
    applyAudioDraft: (audio) => {
      liveAudio.value = audio;
    },
    prepareStudioStoryboard: config.plan,
    prepareStudioCover: config.cover,
    projectImageAssets: shallowRef([asset]),
    cloneSceneDraft: (draft) => JSON.parse(JSON.stringify(draft)) as MusicVisualScene,
    importAudioFileToStudio: async () => undefined,
    syncCoverImageCache: async () => null,
    getBackgroundImageForScene: () => image,
    syncBackgroundImageCache: async () => image,
    importImageAttachmentToProject: async () => ({ asset, image }),
    commitProjectPatchNow: async (patch) => {
      activeProject.value = { ...activeProject.value!, ...patch };
      return true;
    },
    commitDirectorTurn: async (message, patch) => {
      if (waitForCommit) await waitForCommit();
      if (saveFails) throw new Error('事务提交失败');
      activeProject.value = { ...activeProject.value!, ...patch };
      return record(message);
    },
    runAgentRequest:
      config.run ??
      (async (_request, handlers) => {
        handlers?.onTextDelta?.(replyText);
        thinking.resolve();
        await model.promise;
        return {
          aborted: false,
          modelName: profile.name,
          replyText,
          patch: { aspectRatio: '9:16' },
          suggestedImageQuery: 'rainy night city',
          actions: [
            { tool: 'update_scene', args: { aspectRatio: '9:16' } },
            { tool: 'search_images', args: { query: 'rainy night city' } },
          ],
        };
      }),
  };
  const director = scope.run(() => useStudioDirector(inputs))!;
  const submit = (text = prompt) =>
    director.handleDirectorSubmit({ prompt: text, modelId: profile.id, attachments: [] });
  const versions = () => director.directorMessages.value.filter((item) => item.sceneSnapshot);
  return {
    director,
    hasRealAudioTrack: inputs.hasRealAudioTrack,
    liveScene,
    liveAudio,
    baseFeedback: inputs.directorBaseFeedback,
    versions,
    model,
    search,
    thinking,
    searching,
    searchQueries,
    traceUpdates,
    traceWritten,
    submit,
    project,
    activeProject,
  };
};

describe('音乐导演复合指令与版本记录', () => {
  it('搜图条件里的 9:16 只限定候选，保留横屏作品', async () => {
    const f = createFixture();
    f.model.resolve();
    f.search.resolve([candidate]);
    await f.submit('帮我找几张 9:16 的雨夜图片');
    expect(f.liveScene.value.aspectRatio).toBe('16:9');
    expect(f.versions()).toHaveLength(0);
    expect(f.director.directorMessages.value.at(-1)?.actionTrace).toContainEqual(
      expect.objectContaining({ tool: 'search_images', status: 'applied' })
    );
  });

  it('慢搜图期间停止后保存中断结果，迟到的候选无法修改舞台或版本', async () => {
    const f = createFixture();
    f.model.resolve();
    const running = f.submit();
    await Promise.race([f.searching.promise, running]);
    f.director.handleStopDirector();
    await running;
    f.search.resolve([candidate]);
    expect(f.versions()[0]?.actionTrace?.map((item) => item.status)).toEqual(['applied', 'failed']);
    expect(f.director.messageImageSuggestions.value).toEqual({});
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
  });

  it('慢搜图期间即展示版本，候选仅供选择，重开后可回到原图竖屏', async () => {
    const f = createFixture();
    f.model.resolve();
    const running = f.submit();
    await Promise.race([f.searching.promise, running]);
    expect(f.versions()).toHaveLength(1);
    expect(f.director.directorStreamingText.value).toBe(plannedReply);
    expect(f.versions()[0]?.content).toBe(plannedReply);
    expect(f.versions()[0]?.actionTrace?.map((item) => item.status)).toEqual(['applied', 'running']);
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
    expect(f.liveScene.value.backgroundImage?.assetId).toBe(asset.assetId);
    f.search.resolve([candidate]);
    await running;
    expect(f.versions()).toHaveLength(1);
    const versionId = f.versions()[0]!.id;
    expect(f.versions()[0]?.content).toBe(plannedReply);
    expect(f.director.messageImageSuggestions.value[versionId]).toEqual([candidate]);
    expect(f.liveScene.value.backgroundImage?.assetId).toBe(asset.assetId);
    f.liveScene.value = { ...f.liveScene.value, aspectRatio: '1:1' };
    await f.director.loadDirectorHistoryForProject(f.project.id);
    expect(f.versions()[0]?.content).toBe(plannedReply);
    expect(f.versions()[0]?.actionTrace?.map((item) => item.status)).toEqual(['applied', 'applied']);
    await f.director.handleRestoreVersion(f.versions()[0]!);
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
    expect(f.activeProject.value?.scene.backgroundImage?.assetId).toBe(asset.assetId);
  });

  it('图库超时保留已提交的版本和用户在等候期间手动调整的无关字段', async () => {
    const f = createFixture();
    const running = f.submit();
    await Promise.race([f.thinking.promise, running]);
    f.liveScene.value = { ...f.liveScene.value, intensity: 1.4 };
    f.model.resolve();
    await Promise.race([f.searching.promise, running]);
    expect(f.versions()[0]?.sceneSnapshot?.intensity).toBe(1.4);
    f.search.reject(new Error('图库超时'));
    await running;
    expect(f.versions()[0]?.actionTrace?.map((item) => item.status)).toEqual(['applied', 'failed']);
    expect(f.versions()[0]?.content).toContain('图库超时');
    expect(f.versions()[0]?.content?.startsWith(plannedReply + '\n\n')).toBe(true);
    expect(f.versions()[0]?.content?.split('图库超时')).toHaveLength(2);
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
  });

  it('事务在途的手动强度调整写回当前项目，版本快照保留提交时的强度', async () => {
    const committing = deferred<void>();
    const release = deferred<void>();
    const f = createFixture(false, plannedReply, () => {
      committing.resolve();
      return release.promise;
    });
    const originalIntensity = f.liveScene.value.intensity;
    const editedIntensity = originalIntensity === 1.4 ? 0.8 : 1.4;
    f.model.resolve();
    const running = f.submit('保留原图，把画幅改成 9:16');
    await Promise.race([committing.promise, running]);
    f.liveScene.value = { ...f.liveScene.value, intensity: editedIntensity };
    release.resolve();
    await running;

    const expected = { aspectRatio: '9:16', intensity: editedIntensity };
    expect(f.liveScene.value).toMatchObject(expected);
    expect(f.activeProject.value?.scene).toMatchObject(expected);
    await f.director.loadDirectorHistoryForProject(f.project.id);
    expect(f.versions()).toHaveLength(1);
    expect(f.versions()[0]?.sceneSnapshot).toMatchObject({ aspectRatio: '9:16', intensity: originalIntensity });
  });

  it('保存失败时保留横屏和原资产，只记录失败消息', async () => {
    const f = createFixture(true);
    f.model.resolve();
    f.search.resolve([]);
    await f.submit();
    expect(f.liveScene.value.aspectRatio).toBe('16:9');
    expect(f.liveScene.value.backgroundImage?.assetId).toBe(asset.assetId);
    expect(f.versions()).toHaveLength(0);
    expect(f.director.directorMessages.value.at(-1)?.content).toContain(plannedReply + '\n\n');
    expect(f.director.directorMessages.value.at(-1)?.actionTrace).toContainEqual(
      expect.objectContaining({ status: 'failed' })
    );
  });

  it('模型只返回动作时，以实际完成的画幅和搜图结果补足正文', async () => {
    const f = createFixture(false, '');
    f.model.resolve();
    f.search.resolve([candidate]);
    await f.submit();
    expect(f.versions()[0]?.content).toContain('9:16');
    expect(f.versions()[0]?.content).toContain('找到 1 张开源配图');
  });

  it('推理期间手动切换画幅时，保留用户设置并记录同字段冲突', async () => {
    const f = createFixture();
    const running = f.submit('调整为 9:16，保留当前原图');
    await Promise.race([f.thinking.promise, running]);
    f.liveScene.value = { ...f.liveScene.value, aspectRatio: '1:1' };
    f.model.resolve();
    await running;
    expect(f.liveScene.value.aspectRatio).toBe('1:1');
    expect(f.versions()).toHaveLength(0);
    expect(f.director.directorMessages.value.at(-1)?.actionTrace).toContainEqual(
      expect.objectContaining({ tool: 'update_scene', status: 'skipped' })
    );
  });
});

/**
 * 模拟已解码的本地音轨元数据，音源编号用于模拟重新导入另一首曲。
 */
const importedAudio: MusicVisualAudioMeta = {
  sourceId: 'source-one',
  fileName: 'one.wav',
  localPath: 'one.wav',
  durationSec: 64,
  trackTitle: '一首歌',
  artist: '',
  trim: { ...DEFAULT_AUDIO_TRIM_RANGE },
  enable8D: false,
  panSpeedHz: 0.16,
  reverbMix: 0.28,
  fxPreset: 'off',
  fxIntensity: 0.7,
  playbackRate: 1,
};

describe('全工作台导演编排', () => {
  it('画幅、字幕、水印、后期、慢放与裁剪使用同一版本，恢复时核对音源', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      run: async () => ({
        replyText: '我会调整作品。',
        modelName: '测试',
        patch: null,
        aborted: false,
        actions: [
          {
            tool: 'update_scene',
            args: {
              aspectRatio: '9:16',
              channelWatermark: 'T&M电台',
              lyricScale: 0.82,
              lyricOffsetSec: -1.25,
              postFx: { preset: 'cinema', grain: 0.72 },
            },
          },
          { tool: 'update_audio_fx', args: { preset: 'slowed-reverb', playbackRate: 0.88 } },
          { tool: 'trim_audio', args: { mode: 'custom', startSec: 8, endSec: 32, enableFade: false } },
        ],
      }),
    });
    await f.submit('改成 9:16 并调整字幕、水印、后期、慢放与裁剪');
    expect(f.versions()).toHaveLength(1);
    const version = f.versions()[0]!;
    expect(version.actionTrace?.map((item) => item.status)).toEqual(['applied', 'applied', 'applied']);
    expect(f.liveScene.value).toMatchObject({
      aspectRatio: '9:16',
      channelWatermark: 'T&M电台',
      lyricScale: 0.82,
      lyricOffsetSec: -1.25,
      postFx: { grain: 0.72 },
    });
    expect(f.liveAudio.value).toMatchObject({ playbackRate: 0.88, trim: { startSec: 8, endSec: 32, fadeInSec: 0 } });
    f.liveAudio.value = importedAudio;
    await f.director.handleRestoreVersion(version);
    expect(f.liveAudio.value?.trim.startSec).toBe(8);
    const other = { ...importedAudio, sourceId: 'source-two' };
    f.liveAudio.value = other;
    f.activeProject.value = { ...f.activeProject.value!, audio: other };
    await f.director.handleRestoreVersion(version);
    expect(f.activeProject.value?.audio).toEqual(other);
    expect(f.baseFeedback.value).toContain('当前音轨与该版本不一致');
  });

  it('无音轨时跳过声场、裁剪与分镜，并继续提交独立场景改动', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async () => ({
        replyText: '我会调整。',
        modelName: '测试',
        patch: null,
        aborted: false,
        actions: [
          { tool: 'update_audio_fx', args: { preset: '8d-orbit' } },
          { tool: 'trim_audio', args: { mode: 'loudest-30s' } },
          { tool: 'plan_storyboard', args: { action: 'generate' } },
          { tool: 'update_scene', args: { aspectRatio: '9:16' } },
        ],
      }),
    });
    await f.submit('开 8D，裁剪 30 秒，生成分镜，背景换成熔金黑曜');
    expect(f.versions()).toHaveLength(1);
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
    expect(f.versions()[0]?.actionTrace?.map((item) => item.status)).toEqual([
      'skipped',
      'skipped',
      'skipped',
      'applied',
    ]);
  });

  it('指定原图被拒绝后只反思一次，修正成功提交，重复冲突保持原画幅', async () => {
    for (const repaired of [true, false]) {
      const requests: string[] = [];
      const f = createFixture(false, plannedReply, undefined, {
        run: async (request) => {
          requests.push(request.type === 'studio-reflect' ? request.kind : request.type);
          if (request.type === 'studio-reflect' && request.kind === 'action-validation') {
            expect(request.requiredBackgroundAssetId).toBe(asset.assetId);
            expect(request.validationErrors[0]).toContain('替代程序化场景');
          }
          const args =
            request.type === 'studio-reflect' && repaired
              ? { shaderId: 'image-backdrop', backgroundImage: { assetId: asset.assetId }, aspectRatio: '9:16' }
              : { shaderId: 'ink-landscape' };
          return {
            replyText: '我会用这张图。',
            patch: null,
            modelName: '测试',
            aborted: false,
            actions: [{ tool: 'update_scene', args }],
          };
        },
      });
      await f.submit('保留这张原图，改成 9:16');
      expect(requests).toEqual(['music-direct', 'action-validation']);
      expect(f.versions()).toHaveLength(repaired ? 1 : 0);
      const trace = f.director.directorMessages.value.at(-1)?.actionTrace;
      expect(trace?.filter((item) => item.status === 'rejected')).toHaveLength(repaired ? 0 : 1);
      expect(f.liveScene.value.aspectRatio).toBe(repaired ? '9:16' : '16:9');
      expect(f.liveScene.value.backgroundImage?.assetId).toBe(asset.assetId);
    }
  });

  it('慢分镜遇到基准调整后等待确认并独立保存，恢复旧版保留已暂停的段落', async () => {
    const started = deferred<void>();
    const pending = deferred<MusicVisualStoryboard>();
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      plan: async () => {
        started.resolve();
        return pending.promise;
      },
      run: async () => ({
        replyText: '我会调整并生成分镜。',
        modelName: '测试',
        patch: null,
        aborted: false,
        actions: [
          { tool: 'update_scene', args: { aspectRatio: '9:16' } },
          { tool: 'plan_storyboard', args: { action: 'generate', transitionStyle: 'zoom-cut' } },
        ],
      }),
    });
    const turn = f.submit('改成 9:16，然后生成分镜');
    await Promise.race([started.promise, turn]);
    expect(f.versions()).toHaveLength(1);
    f.liveScene.value = { ...f.liveScene.value, intensity: 1.4 };
    pending.resolve({
      enabled: true,
      summary: '情绪分镜',
      advisor: 'energy-director',
      sections: [
        {
          id: 'part-one',
          label: '前奏',
          kind: 'intro',
          startSec: 0,
          endSec: 25,
          avgEnergy: 0.5,
          transition: 'crossfade',
          transitionSec: 0.7,
          scenePatch: {},
        },
      ],
    });
    await turn;
    expect(f.versions()).toHaveLength(1);
    const first = f.versions()[0]!;
    expect(f.director.pendingStoryboardIds.value).toEqual([first.id]);
    expect(f.traceUpdates).toHaveLength(1);
    await f.director.handleApplyPendingStoryboard(first.id);
    expect(f.versions()).toHaveLength(2);
    expect(f.liveScene.value).toMatchObject({
      intensity: 1.4,
      storyboard: { enabled: true, sections: [{ transition: 'zoom-cut' }] },
    });
    await f.director.handleRestoreVersion(first);
    expect(f.liveScene.value.storyboard).toMatchObject({ enabled: false, sections: [{ id: 'part-one' }] });
    expect(f.baseFeedback.value).toContain('原有分镜已暂停');
  });
  it('通过智能封面准备入口应用封面参数，并将澄清问题作为普通消息', async () => {
    const palette = { ...DEFAULT_MUSIC_VISUAL_SCENE.palette, bg: '#121120' };
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      cover: async (_scene, _model, allowOnline) => {
        expect(allowOnline).toBe(false);
        return {
          cover: {
            enabled: true,
            dataUrl: 'data:image/png;base64,AA==',
            source: 'procedural',
            style: 'floating-card',
            placementMode: 'auto-ai',
            placement: { anchor: 'top-left', xRatio: 0.25, yRatio: 0.2, scale: 1, reason: '留白' },
            extractedPalette: palette,
          },
        };
      },
      run: async (request) => {
        const ask = request.type === 'music-direct' && request.prompt.includes('问一下');
        return {
          replyText: '我会处理。',
          modelName: '测试',
          patch: null,
          aborted: false,
          actions: ask
            ? [{ tool: 'ask_clarification', args: { question: '你指哪一张？', options: ['第一张', '第二张'] } }]
            : [
                {
                  tool: 'manage_cover',
                  args: { enabled: true, style: 'badge', anchor: 'bottom-right', scale: 1.2, applyPalette: true },
                },
              ],
        };
      },
    });
    await f.submit('开启智能封面并套用配色');
    expect(f.versions()).toHaveLength(1);
    expect(f.liveScene.value.cover).toMatchObject({
      enabled: true,
      style: 'corner-badge',
      placement: { anchor: 'bottom-right', scale: 1.2 },
    });
    expect(f.liveScene.value.palette).toEqual(palette);
    await f.submit('先问一下封面意思');
    expect(f.versions()).toHaveLength(1);
    expect(f.director.directorMessages.value.at(-1)?.content).toContain('2. 第二张');
  });

  it('第二条同名场景动作修好后，只结算它自己的拒绝项', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async (request) => {
        const actions =
          request.type === 'studio-reflect'
            ? [{ repairIndex: 2, tool: 'update_scene', args: { aspectRatio: '9:16', shaderId: 'image-backdrop' } }]
            : [
                { tool: 'update_scene', args: { shaderId: 'ink-landscape' } },
                { tool: 'update_scene', args: { shaderId: 'neon-stage' } },
              ];
        if (request.type === 'studio-reflect' && request.kind === 'action-validation') {
          expect(request.validationErrors).toHaveLength(2);
          expect(request.validationErrors[0]).toContain('ink-landscape');
          expect(request.validationErrors[1]).toContain('neon-stage');
        }
        return { aborted: false, replyText: plannedReply, patch: null, modelName: '测试', actions };
      },
    });
    await f.submit('保留这张原图，改成 9:16');
    expect(f.versions()).toHaveLength(1);
    const rejected = f.versions()[0]!.actionTrace?.filter((item) => item.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected?.[0]?.detail).toContain('ink-landscape');
    expect(f.liveScene.value.aspectRatio).toBe('9:16');
  });

  it('同名拒绝项无法从旧回包确认归属时，保留全部诊断且不应用修正', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async (request) => ({
        aborted: false,
        replyText: plannedReply,
        patch: null,
        modelName: '测试',
        actions:
          request.type === 'studio-reflect'
            ? [{ tool: 'update_scene', args: { aspectRatio: '9:16' } }]
            : [
                { tool: 'update_scene', args: { shaderId: 'ink-landscape' } },
                { tool: 'update_scene', args: { shaderId: 'neon-stage' } },
              ],
      }),
    });
    await f.submit('保留这张原图，改成 9:16');
    expect(f.versions()).toHaveLength(0);
    expect(
      f.director.directorMessages.value.at(-1)?.actionTrace?.filter((item) => item.status === 'rejected')
    ).toHaveLength(2);
  });

  it('修正截断围栏后接收版本标题和搜图词，并保留首次输出的正文', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async (request) =>
        request.type === 'studio-reflect'
          ? {
              aborted: false,
              replyText: '修正应保持静默',
              patch: null,
              modelName: '测试',
              versionSummary: '修正后原图竖屏',
              suggestedImageQuery: 'neon urban reflection',
              actions: [
                { repairIndex: 1, tool: 'update_scene', args: { aspectRatio: '9:16' } },
                { repairIndex: 1, tool: 'search_images', args: { query: 'neon urban reflection' } },
              ],
            }
          : {
              aborted: false,
              replyText: plannedReply,
              patch: null,
              modelName: '测试',
              rejectedActions: [
                { tool: 'director-actions', status: 'rejected', label: '协议无效', detail: '围栏截断' },
              ],
            },
    });
    f.search.resolve([candidate]);
    await f.submit();
    expect(f.versions()[0]?.versionTitle).toBe('修正后原图竖屏');
    expect(f.versions()[0]?.content).toBe(plannedReply);
    expect(f.searchQueries[0]).toContain('neon city street');
  });

  it('反思回包的解析拒绝由最新诊断替换对应旧项', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async (request) => ({
        aborted: false,
        replyText: plannedReply,
        patch: null,
        modelName: '测试',
        rejectedActions:
          request.type === 'studio-reflect'
            ? [{ repairIndex: 1, tool: 'update_scene', status: 'rejected', label: '协议无效', detail: '修正缺少参数' }]
            : [{ tool: 'update_scene', status: 'rejected', label: '协议无效', detail: '原参数有误' }],
      }),
    });
    await f.submit('改成 9:16');
    expect(f.director.directorMessages.value.at(-1)?.actionTrace).toEqual([
      { tool: 'update_scene', status: 'rejected', label: '协议无效', detail: '修正缺少参数' },
    ]);
  });

  it('导演收到未落盘的手动声场与裁剪配置', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      run: async (request) => {
        if (request.type === 'music-direct') {
          expect(request.audioContext).toMatchObject({
            fxPreset: 'slowed-reverb',
            fxIntensity: 0.38,
            playbackRate: 0.84,
            trim: { startSec: 3, endSec: 28 },
          });
          expect(request.audioContext).not.toHaveProperty('localPath');
          expect(request.audioContext).not.toHaveProperty('sourceId');
        }
        return { aborted: false, replyText: plannedReply, patch: null, modelName: '测试' };
      },
    });
    f.liveAudio.value = {
      ...importedAudio,
      fxPreset: 'slowed-reverb',
      fxIntensity: 0.38,
      playbackRate: 0.84,
      trim: { ...importedAudio.trim, startSec: 3, endSec: 28 },
    };
    await f.submit('慢放再慢一点');
  });

  it('搜图先返回时分镜仍显示运行中，并在实际结束后才写回终态', async () => {
    const pending = deferred<MusicVisualStoryboard | null>();
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      plan: () => pending.promise,
      run: async () => ({
        aborted: false,
        replyText: plannedReply,
        patch: null,
        modelName: '测试',
        actions: [
          { tool: 'update_scene', args: { aspectRatio: '9:16' } },
          { tool: 'plan_storyboard', args: { action: 'generate' } },
        ],
      }),
    });
    const turn = f.submit('改成竖屏，再生成分镜，帮我找几张雨夜图');
    await Promise.race([f.searching.promise, turn]);
    const status = (stage: string) =>
      f.director.directorProgressSteps.value.find((item) => item.stage === stage)?.status;
    expect(status('planning-storyboard')).toBe('active');
    expect(status('searching-images')).toBe('active');
    f.search.resolve([candidate]);
    await Promise.race([f.traceWritten.promise, turn]);
    expect(status('planning-storyboard')).toBe('active');
    expect(status('searching-images')).toBe('done');
    expect(f.traceUpdates[0]?.actionTrace).toContainEqual(
      expect.objectContaining({ tool: 'plan_storyboard', status: 'running' })
    );
    pending.resolve(null);
    await turn;
    expect(f.traceUpdates[1]?.actionTrace).toContainEqual(
      expect.objectContaining({ tool: 'plan_storyboard', status: 'failed' })
    );
  });
});

describe('导演实际导入和纯分镜回归', () => {
  it('制作页发送后等待真实音轨，随后能执行声场和裁剪', async () => {
    const ready = deferred<void>();
    const audioWaiting = deferred<void>();
    let wait: Promise<void> | null = ready.promise;
    let calls = 0;
    const f = createFixture(false, plannedReply, undefined, {
      pendingAudio: () => {
        if (wait) audioWaiting.resolve();
        return wait;
      },
      run: async (request) => {
        calls += 1;
        if (request.type === 'music-direct') expect(request.audioContext.hasRealAudio).toBe(true);
        return {
          aborted: false,
          replyText: '',
          modelName: '测试',
          patch: null,
          actions: [
            { tool: 'update_audio_fx', args: { preset: '8d-orbit' } },
            { tool: 'trim_audio', args: { mode: 'custom', startSec: 5, endSec: 20 } },
          ],
        };
      },
    });

    const turn = f.submit('给刚导入的音乐开 8D，保留 5 至 20 秒');
    await Promise.race([turn, audioWaiting.promise]);
    expect(calls).toBe(0);
    expect(f.director.directorProgressSteps.value.find((item) => item.stage === 'ingesting-assets')?.status).toBe(
      'active'
    );
    f.liveAudio.value = importedAudio;
    f.hasRealAudioTrack.value = true;
    wait = null;
    ready.resolve();
    await turn;
    expect(f.liveAudio.value).toMatchObject({ fxPreset: '8d-orbit', trim: { startSec: 5, endSec: 20 } });
    expect(f.versions()).toHaveLength(1);
  });

  it('用户停止等待时不发送模型请求，随后完成的音频分析不复活旧回合', async () => {
    const ready = deferred<void>();
    let calls = 0;
    const audioWaiting = deferred<void>();
    const f = createFixture(false, plannedReply, undefined, {
      pendingAudio: () => {
        audioWaiting.resolve();
        return ready.promise;
      },
      run: async () => {
        calls += 1;
        throw new Error('停止后仍发送了模型请求');
      },
    });
    const turn = f.submit('处理正在导入的音频');
    await Promise.race([turn, audioWaiting.promise]);
    f.director.handleStopDirector();
    await turn;
    ready.resolve();
    expect(f.versions()).toHaveLength(0);
    expect(calls).toBe(0);
    expect(f.director.directorErrorMessage.value).toBe('已停止本次生成。');
  });

  it('纯原图分镜只有一个带版本的助手回复，追问看到播放头所在段落', async () => {
    const planning = deferred<void>();
    const plan = deferred<MusicVisualStoryboard>();
    const f = createFixture(false, plannedReply, undefined, {
      audio: importedAudio,
      plan: (_scene, _model, _signal, options) => {
        expect(options).toMatchObject({ mode: 'image-cinema', prompt: '保持原图不变，生成整曲分镜' });
        planning.resolve();
        return plan.promise;
      },
      readStoryboardContext: () => ({
        timeSec: 12,
        sectionLabel: '副歌 · 原图运镜',
        shaderId: 'image-backdrop',
        imageFileName: asset.fileName,
      }),
      run: async (request) => {
        if (request.type === 'music-direct' && request.prompt.startsWith('现在')) {
          expect(request.storyboardContext).toMatchObject({ timeSec: 12, imageFileName: asset.fileName });
          return { aborted: false, modelName: '测试', patch: null, replyText: '副歌正在显示原图。' };
        }
        return {
          aborted: false,
          modelName: '测试',
          patch: null,
          replyText: '我会用原图编排整曲。',
          actions: [{ tool: 'plan_storyboard', args: { action: 'generate', mode: 'image-cinema' } }],
        };
      },
    });
    const turn = f.submit('保持原图不变，生成整曲分镜');
    await Promise.race([turn, planning.promise]);
    expect(f.director.directorMessages.value.map((item) => item.role)).toEqual(['user']);
    plan.resolve({
      enabled: true,
      advisor: 'ai-director',
      mode: 'image-cinema',
      sections: [
        {
          id: 'chorus',
          kind: 'chorus',
          label: '副歌 · 原图运镜',
          startSec: 0,
          endSec: 30,
          avgEnergy: 0.8,
          transition: 'crossfade',
          transitionSec: 0.5,
          scenePatch: { shaderId: 'image-backdrop', backgroundImagePatch: { assetId: asset.assetId, zoom: 1.2 } },
        },
      ],
    });
    await turn;
    const assistants = f.director.directorMessages.value.filter((item) => item.role === 'assistant');
    expect(assistants).toHaveLength(1);
    expect(assistants[0]).toMatchObject({
      content: '我会用原图编排整曲。',
      versionLabel: 'V1',
      sceneSnapshot: { storyboard: { mode: 'image-cinema' } },
      actionTrace: [{ status: 'applied', tool: 'plan_storyboard' }],
    });
    expect(f.traceUpdates).toHaveLength(0);
    await f.submit('现在的画面是什么？');
  });

  it('清理嵌套异常类名前缀和回合结果的重复句号', async () => {
    const f = createFixture(false, plannedReply, undefined, {
      run: async () => {
        throw new Error("Error invoking remote method 'music:director': AggregateError: TypeError: 模型连接失败");
      },
    });
    await f.submit('调整歌词');
    expect(f.director.directorErrorMessage.value).toBe('模型连接失败');

    const skipped = createFixture(false, plannedReply, undefined, {
      run: async () => ({
        aborted: false,
        modelName: '测试',
        replyText: '',
        patch: null,
        actions: [{ tool: 'update_audio_fx', args: { preset: '8d-orbit' } }],
      }),
    });
    await skipped.submit('开启 8D');
    expect(skipped.director.directorMessages.value.at(-1)?.content).toContain('（尚未导入或加载本地音频）。');
  });
});

describe('原创 2D 与 3D 回合', () => {
  const audioScene = { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'prism-aurora' as const };
  const deck = { nodes: [{ kind: 'box' as const, geometry: { size: [3, 0.5, 2] as [number, number, number] } }] };
  const glsl = '#version 300 es\nprecision highp float;\nout vec4 color;void main(){color=vec4(.4);}';

  it.each([true, false])('3D 节点格式反思携带最近一次原文并收敛失败提示（能修复 %s）', async (canRepair) => {
    const rejected = (source: string, repairIndex?: number) => ({
      aborted: false,
      modelName: '测试',
      replyText: '已经搭建唱片机。',
      patch: null,
      scene3dRepairSource: source,
      rejectedActions: [
        {
          tool: 'update_scene',
          label: '导演动作未执行',
          status: 'rejected' as const,
          detail: 'scene-3d.nodes[0].kind：允许值为 group、box',
          repairIndex,
        },
      ],
    });
    const original = '{"nodes":[{"kind":"Turntable"}]}';
    const revised = '{"nodes":[{"kind":"Vinyl"}]}';
    const failures: (string | undefined)[] = [];
    const stage = {
      compileCustom3DScene: async () => ({ ok: true }),
    } as unknown as StudioDirectorInputs['stageEngine'];
    const f = createFixture(false, '', undefined, {
      audio: importedAudio,
      scene: audioScene,
      stageEngine: stage,
      run: async (request) => {
        if (request.type !== 'studio-reflect' || request.kind !== 'action-validation') return rejected(original);
        failures.push(request.scene3dRepairSource);
        if (request.attempt === 1 || !canRepair) return rejected(revised, 1);
        return {
          aborted: false,
          modelName: '测试',
          replyText: '',
          patch: null,
          actions: [{ tool: 'update_scene', repairIndex: 1, args: { shaderId: 'custom-3d', custom3dScene: deck } }],
        };
      },
    });
    await f.submit('能不能3D建模一个唱片机');
    expect(failures).toEqual([original, revised]);
    expect(f.director.directorErrorMessage.value).toBe('');
    const message = f.director.directorMessages.value.at(-1);
    if (canRepair) {
      expect(f.liveScene.value.custom3dScene).toEqual(deck);
      expect(f.versions()).toHaveLength(1);
      expect(message?.actionTrace).toMatchObject([{ status: 'applied' }]);
    } else {
      expect(f.liveScene.value.shaderId).toBe(audioScene.shaderId);
      expect(f.versions()).toHaveLength(0);
      expect(message?.content).toBe('这次生成的 3D 舞台未能应用，当前舞台的 3D 场景未被替换。');
      expect(message?.actionTrace).toEqual([
        { tool: 'update_scene', status: 'rejected', label: '3D 舞台未应用', detail: '场景格式未通过校验。' },
      ]);
    }
  });

  it('拒绝快捷预设并在同一轮采用真正编译的原创 GLSL', async () => {
    const calls: string[] = [];
    const stage = { compileCustomShader: () => ({ ok: true }) } as unknown as StudioDirectorInputs['stageEngine'];
    const f = createFixture(false, '', undefined, {
      audio: importedAudio,
      scene: audioScene,
      stageEngine: stage,
      run: async (request) => {
        if (request.type === 'studio-reflect' && request.kind === 'action-validation') {
          calls.push(request.kind);
          expect(request.validationErrors[0]).toContain('velvet-bokeh');
          return {
            aborted: false,
            replyText: '让低频推动暗红的环形波纹。',
            modelName: '测试',
            patch: { shaderId: 'custom', customFragmentShader: glsl },
            actions: [
              { tool: 'update_scene', repairIndex: 1, args: { shaderId: 'custom', customFragmentShader: glsl } },
            ],
          };
        }
        return {
          aborted: false,
          replyText: '套用模板。',
          patch: null,
          modelName: '测试',
          actions: [{ tool: 'update_scene', args: { shaderId: 'velvet-bokeh' } }],
        };
      },
    });
    await f.submit('根据歌曲生成一个符合意境的 WebGL 画面');
    expect(calls).toEqual(['action-validation']);
    expect(f.liveScene.value.customFragmentShader).toBe(glsl);
    expect(f.versions()[0]?.content).toContain('暗红的环形波纹');
  });

  it.each([true, false])('3D 试渲染失败后的修复与保留画面（能修复 %s）', async (canRepair) => {
    let attempts = 0;
    let compiled = 0;
    const repaired = { ...deck, camera: { fov: 42 } };
    const stage = {
      compileCustom3DScene: async () => ({ ok: ++compiled > 1 && canRepair, error: '试渲染失败' }),
    } as unknown as StudioDirectorInputs['stageEngine'];
    const f = createFixture(false, '', undefined, {
      audio: importedAudio,
      scene: audioScene,
      stageEngine: stage,
      run: async (request) => {
        if (request.type === 'studio-reflect' && request.kind === 'scene-3d-compile') {
          attempts += 1;
          return { aborted: false, replyText: '', patch: { custom3dScene: repaired }, modelName: '测试' };
        }
        return {
          aborted: false,
          replyText: '开始搭建。',
          patch: null,
          modelName: '测试',
          actions: [{ tool: 'update_scene', args: { shaderId: 'custom-3d', custom3dScene: deck } }],
        };
      },
    });
    await f.submit('做一个复古 3D 黑胶唱片机');
    if (canRepair) {
      expect(attempts).toBe(1);
      expect(f.liveScene.value.custom3dScene).toEqual(repaired);
      expect(f.versions()[0]?.shaderStatus).toBe('custom-3d-repaired');
    } else {
      expect(attempts).toBe(2);
      expect(f.liveScene.value.shaderId).toBe(audioScene.shaderId);
      expect(f.versions()).toHaveLength(0);
      expect(f.director.directorMessages.value.at(-1)?.actionTrace).toContainEqual(
        expect.objectContaining({ tool: 'update_scene', status: 'failed' })
      );
    }
  });
});
