import { getDirectorSceneChange } from '@/views/music-visual/components/studio-view/composables/director-action-validation';
import { createPinia, setActivePinia } from 'pinia';
import { computed, effectScope, ref, shallowRef } from 'vue';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import type {
  AppendMusicDirectorMessageInput,
  MusicDirectorMessage,
  ModelProfile,
  MusicProjectImageAssetSummary,
  MusicVisualProject,
  MusicVisualScene,
} from '@prism-reel/shared';

import { useComposerFiles } from '@/components/business/prompt-composer/composables/use-composer-files';
import { useComposerModelResume } from '@/components/business/prompt-composer/composables/use-composer-model-resume';
import {
  detectLocalImagePathsInText,
  removeDetectedPathFromText,
  stripLocalImagePathsFromPrompt,
} from '@/components/business/prompt-composer/utils/local-path-detector';
import { IMAGE_BACKDROP_FRAGMENT_SHADER } from '@/engine';
import { useMusicVisualStore } from '@/stores';
import { useStudioBackgroundAssets } from '@/views/music-visual/components/studio-view/composables/use-studio-background-assets';
import {
  buildSanitizedExternalSearchQuery,
  isExplicitImageSearchRequest,
  isNetworkSearchRejectedPrompt,
  resolveExplicitImageBackgroundIntent,
} from '@/views/music-visual/components/studio-view/composables/director-intent';
import { mergeDirectorPatchIntoScene } from '@/views/music-visual/components/studio-view/composables/music-director-tools';
import { useStudioDirector } from '@/views/music-visual/components/studio-view/composables/use-studio-director';

const cloneScene = (scene: MusicVisualScene): MusicVisualScene => ({
  ...scene,
  palette: { ...scene.palette },
  ...(scene.backgroundImage ? { backgroundImage: { ...scene.backgroundImage } } : {}),
});

/**
 * 模拟主进程的单事务响应，失败时不向制作页交付版本快照。
 */
const commitTestTurn = (message: AppendMusicDirectorMessageInput, succeeds: boolean): MusicDirectorMessage => {
  if (!succeeds) throw new Error('场景保存失败');
  return {
    ...message,
    id: crypto.randomUUID(),
    createdAt: 1,
    content: message.content,
    versionLabel: 'V1',
    versionTitle: message.versionTitle ?? '',
    sceneSnapshot: message.sceneSnapshot ?? null,
    shaderStatus: message.shaderStatus ?? 'none',
    modelName: message.modelName ?? '',
  };
};

const SAMPLE_ASSET: MusicProjectImageAssetSummary = {
  assetId: 'img-hanfu8k01',
  fileName: 'hanfu-bridal-portrait-8k.png',
  mimeType: 'image/png',
  width: 2560,
  height: 1440,
  byteLength: 1_250_000,
};

describe('本地图片背景闭环、路径探测与导演真实变更校验', () => {
  it('内置图片背景 WebGL2 着色器遵守 GLSL 300 es 契约并声明完整构图/动效 uniform', () => {
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER.startsWith('#version 300 es')).toBe(true);
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER).toContain('uniform sampler2D uBgImageTex;');
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER).toContain('uniform vec2 uBgImageSize;');
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER).toContain('uniform vec4 uBgImageLayout;');
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER).toContain('uniform vec4 uBgImageMotion;');
    expect(IMAGE_BACKDROP_FRAGMENT_SHADER).toContain('uniform float uBgImageParallax;');
  });

  it('能准确探测含双引号、空格与中文的本地图片绝对路径，并在确认导入后干净移除路径保留指令', () => {
    const raw = '"D:\\我的 素材\\hanfu bridal 8k.png"\n用这个图片做背景';
    const detected = detectLocalImagePathsInText(raw);
    expect(detected).toHaveLength(1);
    expect(detected[0]).toEqual({
      rawMatch: '"D:\\我的 素材\\hanfu bridal 8k.png"',
      normalizedPath: 'D:\\我的 素材\\hanfu bridal 8k.png',
      fileName: 'hanfu bridal 8k.png',
    });

    const cleaned = removeDetectedPathFromText(raw, detected[0]!.rawMatch);
    expect(cleaned).toBe('用这个图片做背景');
    expect(stripLocalImagePathsFromPrompt(raw)).toBe('用这个图片做背景');

    // 非图片扩展名路径不应误触图片导入条
    expect(detectLocalImagePathsInText('"D:\\assets\\readme.txt"')).toHaveLength(0);
  });

  it('通用输入框附件队列支持添加显式确认的本地路径图片、按语义分类并自动去重', () => {
    const scope = effectScope();
    const filesState = scope.run(() =>
      useComposerFiles({
        allowDrop: true,
        accept: ['.png', '.jpg', '.jpeg', '.webp', '.mp3'],
        maxFiles: 4,
        maxFileSizeMb: 50,
      })
    )!;

    try {
      const added = filesState.addConfirmedLocalPath('D:\\assets\\hanfu-8k.png', 'hanfu-8k.png');
      expect(added).not.toBeNull();
      expect(added?.kind).toBe('image');
      expect(added?.file).toBeNull();
      expect(added?.localPath).toBe('D:\\assets\\hanfu-8k.png');
      expect(filesState.attachmentList.value).toHaveLength(1);

      // 相同路径重复添加应去重
      const dup = filesState.addConfirmedLocalPath('d:\\assets\\hanfu-8k.png', 'hanfu-8k.png');
      expect(dup).toBeNull();
      expect(filesState.attachmentList.value).toHaveLength(1);

      // 不在白名单内的扩展名应给出提示并拒绝
      const rejected = filesState.addConfirmedLocalPath('D:\\assets\\script.svg', 'script.svg');
      expect(rejected).toBeNull();
      expect(filesState.fileNotice.value).toContain('不支持的文件格式');
    } finally {
      scope.stop();
    }
  });

  it('导演合并补丁支持绑定本地图片、同一张图连续微调，并拒绝编造不存在的 assetId 与无变更空补丁', () => {
    const baseScene = cloneScene(DEFAULT_MUSIC_VISUAL_SCENE);

    // 1. 编造不存在的 assetId 必须被拦截
    const invalid = mergeDirectorPatchIntoScene(
      baseScene,
      { shaderId: 'image-backdrop', backgroundImage: { assetId: 'img-hallucinated' } },
      '用这张图做背景',
      cloneScene,
      [SAMPLE_ASSET]
    );
    expect(invalid.scene).toBeNull();
    expect(invalid.invalidReason).toContain('未在当前项目中找到');

    // 2. 首轮正确绑定已导入图片
    const first = mergeDirectorPatchIntoScene(
      baseScene,
      {
        summary: '原图背景',
        shaderId: 'image-backdrop',
        backgroundImage: { assetId: SAMPLE_ASSET.assetId, dim: 0.3 },
      },
      '用这个图片做背景',
      cloneScene,
      [SAMPLE_ASSET],
      SAMPLE_ASSET.assetId
    );
    expect(first.scene).not.toBeNull();
    expect(first.scene?.shaderId).toBe('image-backdrop');
    expect(first.scene?.backgroundImage?.assetId).toBe(SAMPLE_ASSET.assetId);
    expect(first.scene?.backgroundImage?.fileName).toBe(SAMPLE_ASSET.fileName);
    expect(first.scene?.backgroundImage?.dim).toBe(0.3);
    expect(getDirectorSceneChange(baseScene, first.scene!)).toBe(true);

    // 3. 第二轮在同一张图上继续调构图与鼓点推近，保留原 assetId 与先前的 dim
    const second = mergeDirectorPatchIntoScene(
      first.scene!,
      {
        summary: '居中 · 鼓点推近',
        backgroundImage: { focalX: 0.5, focalY: 0.36, beatZoom: 0.65 },
      },
      '保持人物居中，鼓点时轻轻推近',
      cloneScene,
      [SAMPLE_ASSET]
    );
    expect(second.scene).not.toBeNull();
    expect(second.scene?.shaderId).toBe('image-backdrop');
    expect(second.scene?.backgroundImage?.assetId).toBe(SAMPLE_ASSET.assetId);
    expect(second.scene?.backgroundImage?.dim).toBe(0.3);
    expect(second.scene?.backgroundImage?.focalY).toBe(0.36);
    expect(second.scene?.backgroundImage?.beatZoom).toBe(0.65);
    expect(getDirectorSceneChange(first.scene!, second.scene!)).toBe(true);

    // 4. 重复原参数未产生实际视觉差异时，hasDirectorSceneChanged 必须为 false
    const noop = mergeDirectorPatchIntoScene(
      second.scene!,
      { summary: '无变化说明', backgroundImage: { focalY: 0.36 } },
      '只解释一下',
      cloneScene,
      [SAMPLE_ASSET]
    );
    expect(noop.scene).not.toBeNull();
    expect(getDirectorSceneChange(second.scene!, noop.scene!)).toBe(false);
  });

  it('起始页到制作页的暂存导演任务能完整交接附件队列，且单次消费后自动清空', () => {
    setActivePinia(createPinia());
    const store = useMusicVisualStore();

    store.stagePendingDirectorPrompt({
      prompt: '用这张图做背景',
      modelId: 'model-1',
      attachments: [
        {
          id: 'att-1',
          name: 'hanfu.png',
          kind: 'image',
          size: 0,
          mimeType: 'image/png',
          localPath: 'D:\\assets\\hanfu.png',
          file: null,
        },
      ],
    });

    const consumed = store.consumePendingDirectorPrompt();
    expect(consumed?.prompt).toBe('用这张图做背景');
    expect(consumed?.attachments).toHaveLength(1);
    expect(consumed?.attachments?.[0]?.localPath).toBe('D:\\assets\\hanfu.png');
    expect(store.consumePendingDirectorPrompt()).toBeNull();
  });

  it('P1 缓存隔离：A 图已应用时导入 B 图不会提前污染预览/导出取图，仅在正式提交换图与恢复版本时精确切换', async () => {
    const scope = effectScope();
    const imgA = { naturalWidth: 1920, naturalHeight: 1080, alt: 'image-A' } as unknown as HTMLImageElement;
    const imgB = { naturalWidth: 1920, naturalHeight: 1080, alt: 'image-B' } as unknown as HTMLImageElement;
    let redrawCount = 0;

    const projectA: MusicVisualProject = {
      id: 'proj-cache-01',
      name: '缓存隔离测试',
      scene: {
        ...cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
        shaderId: 'image-backdrop',
      },
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const activeProject = shallowRef<MusicVisualProject | null>(projectA);
    const liveScene = ref<MusicVisualScene>(cloneScene(DEFAULT_MUSIC_VISUAL_SCENE));

    const bgAssets = scope.run(() =>
      useStudioBackgroundAssets({
        activeProject,
        liveScene,
        requestStaticRedraw: () => {
          redrawCount += 1;
        },
        decodeImageBytes: async (bytes) => (bytes[0] === 0x0a ? imgA : imgB),
      })
    )!;

    try {
      const fileA = new File([new Uint8Array([0x0a, 1, 2, 3])], 'a-red.png', { type: 'image/png' });
      const fileB = new File([new Uint8Array([0x0b, 4, 5, 6])], 'b-blue.png', { type: 'image/png' });

      const importedA = await bgAssets.importImageAttachmentToProject(projectA.id, {
        id: 'att-a',
        kind: 'image',
        name: 'a-red.png',
        size: 4,
        mimeType: 'image/png',
        localPath: null,
        file: fileA,
      });
      // 仅导入附件 A 尚未应用到场景时，不应触发舞台重绘
      expect(redrawCount).toBe(0);

      // 正式将 A 应用为当前场景（版本 V1）
      const sceneA: MusicVisualScene = {
        ...cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
        shaderId: 'image-backdrop',
        backgroundImage: {
          assetId: importedA.asset.assetId,
          fileName: importedA.asset.fileName,
          width: 1920,
          height: 1080,
          fitMode: 'cover',
          focalX: 0.5,
          focalY: 0.5,
          zoom: 1,
          dim: 0.3,
          blur: 0,
          drift: 0.2,
          beatZoom: 0.3,
          panParallax: 0.2,
        },
      };
      liveScene.value = cloneScene(sceneA);
      expect(bgAssets.getBackgroundImageForScene(liveScene.value)).toBe(imgA);

      // 导入附件 B（模拟用户附加 B 后导演仅说明、取消或执行失败）
      const importedB = await bgAssets.importImageAttachmentToProject(projectA.id, {
        id: 'att-b',
        kind: 'image',
        name: 'b-blue.png',
        size: 4,
        mimeType: 'image/png',
        localPath: null,
        file: fileB,
      });

      // 导入 B 绝不能触发重绘，且当前舞台场景（A）与基于场景快照的导出取图仍精确拿到 imgA！
      expect(redrawCount).toBe(0);
      expect(bgAssets.getBackgroundImageForScene(liveScene.value)).toBe(imgA);
      expect(bgAssets.getBackgroundImageForScene(sceneA)).toBe(imgA);

      // 正式提交换图到 B 后，预览与 B 快照精确拿到 imgB，而旧快照 sceneA 依然对应 imgA
      const sceneB: MusicVisualScene = {
        ...cloneScene(sceneA),
        backgroundImage: {
          ...sceneA.backgroundImage!,
          assetId: importedB.asset.assetId,
          fileName: importedB.asset.fileName,
        },
      };
      liveScene.value = cloneScene(sceneB);
      expect(bgAssets.getBackgroundImageForScene(liveScene.value)).toBe(imgB);
      expect(bgAssets.getBackgroundImageForScene(sceneA)).toBe(imgA);

      // 恢复版本 A 后，舞台取图立刻回到 imgA
      liveScene.value = cloneScene(sceneA);
      expect(bgAssets.getBackgroundImageForScene(liveScene.value)).toBe(imgA);
    } finally {
      bgAssets.disposeBackgroundAssets();
      scope.stop();
    }
  });

  it('P1 冲突补丁拦截与多图消歧：拒绝替代着色器与无效 assetId，多图未指明先澄清，正确补丁精确生效', () => {
    const assetA: MusicProjectImageAssetSummary = {
      assetId: 'img-a-0001',
      fileName: 'a-red.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const assetB: MusicProjectImageAssetSummary = {
      assetId: 'img-b-0002',
      fileName: 'b-blue.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const baseScene = cloneScene(DEFAULT_MUSIC_VISUAL_SCENE);

    // 1. 单图明确指定背景
    expect(resolveExplicitImageBackgroundIntent('用这张图片做背景', [assetA.assetId], [assetA])).toEqual({
      kind: 'target',
      assetId: assetA.assetId,
      fileName: assetA.fileName,
    });

    // 2. 双图未指明哪张 -> 必须先澄清
    const ambiguous = resolveExplicitImageBackgroundIntent(
      '用这张图片做背景',
      [assetA.assetId, assetB.assetId],
      [assetA, assetB]
    );
    expect(ambiguous.kind).toBe('ambiguous');

    // 3. 双图明确指明文件名或序号 -> 唯一命中
    expect(
      resolveExplicitImageBackgroundIntent('用 b-blue.png 做背景', [assetA.assetId, assetB.assetId], [assetA, assetB])
    ).toEqual({
      kind: 'target',
      assetId: assetB.assetId,
      fileName: assetB.fileName,
    });
    expect(
      resolveExplicitImageBackgroundIntent('用第二张做背景', [assetA.assetId, assetB.assetId], [assetA, assetB])
    ).toEqual({
      kind: 'target',
      assetId: assetB.assetId,
      fileName: assetB.fileName,
    });

    // 4. 明确要求不要换背景/切程序着色器 -> 不强制锁定图片
    expect(resolveExplicitImageBackgroundIntent('不要换背景，帮我看看配色', [assetA.assetId], [assetA])).toEqual({
      kind: 'none',
    });

    // 5. 指定真实附件 A 时，模型擅自返回替代程序着色器 ink-landscape -> 严格拒绝！
    const conflictShader = mergeDirectorPatchIntoScene(
      baseScene,
      { summary: '水墨山水', shaderId: 'ink-landscape' },
      '用这张图片做背景',
      cloneScene,
      [assetA],
      assetA.assetId,
      assetA.assetId
    );
    expect(conflictShader.scene).toBeNull();
    expect(conflictShader.invalidReason).toContain('替代程序化场景');

    // 6. 指定真实附件 A 时，模型返回不一致或无效 assetId -> 严格拒绝！
    const conflictAsset = mergeDirectorPatchIntoScene(
      baseScene,
      { summary: '换图', shaderId: 'image-backdrop', backgroundImage: { assetId: 'img-fake-999' } },
      '用这张图片做背景',
      cloneScene,
      [assetA],
      assetA.assetId,
      assetA.assetId
    );
    expect(conflictAsset.scene).toBeNull();
    expect(conflictAsset.invalidReason).toContain('不一致');

    // 7. 模型返回正确图片补丁 -> 精确应用目标图片
    const validPatch = mergeDirectorPatchIntoScene(
      baseScene,
      {
        summary: '原图背景',
        shaderId: 'image-backdrop',
        foregroundMode: 'minimal-cinema',
        backgroundImage: { assetId: assetA.assetId, dim: 0.35 },
      },
      '用这张图片做背景',
      cloneScene,
      [assetA],
      assetA.assetId,
      assetA.assetId
    );
    expect(validPatch.scene?.shaderId).toBe('image-backdrop');
    expect(validPatch.scene?.backgroundImage?.assetId).toBe(assetA.assetId);
    expect(validPatch.scene?.foregroundMode).toBe('minimal-cinema');
  });

  it('P1+P2 导演端到端状态机：拒绝替代着色器、保存失败不新增版本卡且回滚场景，重试成功后仅建 1 个版本', async () => {
    const scope = effectScope();
    const imgA = { naturalWidth: 1920, naturalHeight: 1080, alt: 'image-A' } as unknown as HTMLImageElement;
    const assetA: MusicProjectImageAssetSummary = {
      assetId: 'img-a-0001',
      fileName: 'a-red.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const readyProfile: ModelProfile = {
      id: 'model-ds-1',
      name: 'DeepSeek Mock',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      modelId: 'deepseek-chat',
      hasApiKey: true,
      apiKeyHint: 'sk-••••mock',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    };
    const project: MusicVisualProject = {
      id: 'proj-dir-state-01',
      name: '导演状态机测试',
      scene: cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: readyProfile.id,
      createdAt: 1,
      updatedAt: 1,
    };

    const isSettingsOpen = ref(false);
    const activeProject = shallowRef<MusicVisualProject | null>(project);
    const modelList = shallowRef<ModelProfile[]>([readyProfile]);
    const activeModel = computed(() => readyProfile);
    const liveLyrics = ref([]);
    const liveTrackTitle = ref('测试曲目');
    const liveArtist = ref('');
    const analyzedDurationSec = ref(0);
    const analyzedBpm = ref(120);
    const liveEnable8D = computed(() => false);
    const liveScene = ref<MusicVisualScene>(cloneScene(DEFAULT_MUSIC_VISUAL_SCENE));
    const hasActiveStoryboard = computed(() => false);
    const activeStoryboardSection = computed(() => null);
    const directorBaseFeedback = ref('');
    const hasRealAudioTrack = ref(false);
    const projectImageAssets = shallowRef<MusicProjectImageAssetSummary[]>([assetA]);

    let commitShouldSucceed = true;
    let agentMockResponse: {
      replyText: string;
      patch: Record<string, unknown> | null;
    } = {
      replyText: '先用国风水墨替代',
      patch: { summary: '水墨山水', shaderId: 'ink-landscape' },
    };
    let agentCallCount = 0;

    const director = scope.run(() =>
      useStudioDirector({
        isSettingsOpen,
        activeProject,
        cloneSceneDraft: cloneScene,
        modelList,
        activeModel,
        liveLyrics,
        liveTrackTitle,
        liveArtist,
        analyzedDurationSec,
        analyzedBpm,
        liveEnable8D,
        liveScene,
        stageEngine: null,
        hasActiveStoryboard,
        activeStoryboardSection,
        directorBaseFeedback,
        startShaderTransition: () => undefined,
        commitProjectPatchNow: async () => commitShouldSucceed,
        commitDirectorTurn: async (message) => commitTestTurn(message, commitShouldSucceed),
        openSettings: () => undefined,
        importAudioFileToStudio: async () => undefined,
        loadModels: async () => [readyProfile],
        syncCoverImageCache: async () => null,
        hasRealAudioTrack,
        projectImageAssets,
        getBackgroundImageForScene: (scene) =>
          scene.shaderId === 'image-backdrop' && scene.backgroundImage?.assetId === assetA.assetId ? imgA : null,
        importImageAttachmentToProject: async (_pid, att) => {
          const summary: MusicProjectImageAssetSummary =
            att.name === 'b-blue.png'
              ? {
                  assetId: 'img-b-0002',
                  fileName: 'b-blue.png',
                  mimeType: 'image/png',
                  width: 1920,
                  height: 1080,
                  byteLength: 1024,
                }
              : assetA;
          projectImageAssets.value = [
            summary,
            ...projectImageAssets.value.filter((item) => item.assetId !== summary.assetId),
          ];
          return { asset: summary, image: imgA };
        },
        syncBackgroundImageCache: async (_pid, assetId) => (assetId === assetA.assetId ? imgA : null),
        runAgentRequest: async () => {
          agentCallCount += 1;
          return {
            aborted: false,
            replyText: agentMockResponse.replyText,
            patch: agentMockResponse.patch as never,
            modelName: readyProfile.name,
          };
        },
      })
    )!;

    try {
      const fileA = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a-red.png', { type: 'image/png' });
      const fileB = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'b-blue.png', { type: 'image/png' });

      // 场景 1（P1）：携带真实附件 A 提交「用这张图片做背景」，模型返回冲突的 ink-landscape -> 必须拒绝，不建版本卡
      await director.handleDirectorSubmit({
        prompt: '用这张图片做背景',
        modelId: readyProfile.id,
        attachments: [
          {
            id: 'att-a',
            kind: 'image',
            name: 'a-red.png',
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileA,
          },
        ],
      });
      expect(liveScene.value.shaderId).toBe(DEFAULT_MUSIC_VISUAL_SCENE.shaderId);
      expect(director.directorMessages.value.filter((m) => m.sceneSnapshot !== null)).toHaveLength(0);
      expect(director.directorErrorMessage.value).toContain('替代程序化场景');

      // 场景 2（P1 多图歧义）：一次提交 2 张图片但未指明哪张 -> 宿主直接澄清，零模型调用，零版本卡
      const callsBeforeAmbiguous = agentCallCount;
      await director.handleDirectorSubmit({
        prompt: '用这张图片做背景',
        modelId: readyProfile.id,
        attachments: [
          {
            id: 'att-a2',
            kind: 'image',
            name: 'a-red.png',
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileA,
          },
          {
            id: 'att-b2',
            kind: 'image',
            name: 'b-blue.png',
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileB,
          },
        ],
      });
      expect(agentCallCount).toBe(callsBeforeAmbiguous);
      expect(director.directorMessages.value.filter((m) => m.sceneSnapshot !== null)).toHaveLength(0);
      expect(director.directorMessages.value.at(-1)?.content).toContain('a-red.png');
      expect(director.directorMessages.value.at(-1)?.content).toContain('b-blue.png');

      // 场景 3（P2 保存失败）：模型返回正确图片补丁，但项目保存失败 -> 必须回滚场景、不创建版本卡、提示可重试
      commitShouldSucceed = false;
      agentMockResponse = {
        replyText: '已将 a-red.png 设为背景。',
        patch: {
          summary: '原图背景 · A图',
          shaderId: 'image-backdrop',
          foregroundMode: 'minimal-cinema',
          backgroundImage: { assetId: assetA.assetId, dim: 0.35 },
        },
      };
      await director.handleDirectorSubmit({
        prompt: '用 a-red.png 做背景',
        modelId: readyProfile.id,
        attachments: [],
      });
      expect(liveScene.value.shaderId).toBe(DEFAULT_MUSIC_VISUAL_SCENE.shaderId);
      expect(director.activeVersionId.value).toBeNull();
      expect(director.directorMessages.value.filter((m) => m.sceneSnapshot !== null)).toHaveLength(0);
      expect(director.directorErrorMessage.value).toContain('保存失败');

      // 场景 4（P2 重试成功）：项目保存恢复正常 -> 仅新增 1 个版本卡且场景与激活版本正确同步
      commitShouldSucceed = true;
      await director.handleDirectorSubmit({
        prompt: '用 a-red.png 做背景',
        modelId: readyProfile.id,
        attachments: [],
      });
      const versionsAfterRetry = director.directorMessages.value.filter((m) => m.sceneSnapshot !== null);
      expect(versionsAfterRetry).toHaveLength(1);
      expect(liveScene.value.shaderId).toBe('image-backdrop');
      expect(liveScene.value.backgroundImage?.assetId).toBe(assetA.assetId);
      expect(director.activeVersionId.value).toBe(versionsAfterRetry[0]!.id);

      // 场景 5（P2 恢复版本保存失败）：保持当前画面与激活版本不变，绝不发生前后端脑裂
      const prevVersionId = director.activeVersionId.value;
      commitShouldSucceed = false;
      await director.handleRestoreVersion({
        id: 'mock-older-version',
        projectId: project.id,
        role: 'assistant',
        content: '旧版本',
        versionLabel: 'V0',
        versionTitle: '极光旧版',
        sceneSnapshot: cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
        shaderStatus: 'builtin',
        modelName: readyProfile.name,
        createdAt: 1,
      });
      expect(liveScene.value.shaderId).toBe('image-backdrop');
      expect(director.activeVersionId.value).toBe(prevVersionId);
      expect(director.directorErrorMessage.value).toContain('恢复版本保存失败');

      // 场景 6（明确搜图意图防护）：用户问“你能搜索一个合适的图片配我选择的歌嘛”，即使模型擅自吐出改原图补丁也不得建版本卡
      expect(isExplicitImageSearchRequest('你能搜索一个合适的图片配我选择的歌嘛', [], [assetA])).toBe(true);
      expect(isExplicitImageSearchRequest('用 a-red.png 做背景', [], [assetA])).toBe(false);
      commitShouldSucceed = true;
      const versionCountBeforeSearch = director.directorMessages.value.filter((m) => m.sceneSnapshot !== null).length;
      agentMockResponse = {
        replyText: '我这边没法联网搜索或下载外部图片，我把原图调暗了一点。',
        patch: {
          summary: '原图夜色 · 冷蓝漂浮人像',
          shaderId: 'image-backdrop',
          backgroundImage: { assetId: assetA.assetId, dim: 0.65 },
        },
      };
      await director.handleDirectorSubmit({
        prompt: '你能搜索一个合适的图片配我选择的歌嘛',
        modelId: readyProfile.id,
        attachments: [],
      });
      expect(director.directorMessages.value.filter((m) => m.sceneSnapshot !== null)).toHaveLength(
        versionCountBeforeSearch
      );
      expect(liveScene.value.backgroundImage?.dim).toBe(0.35);
    } finally {
      scope.stop();
    }
  });

  it('P1 联网边界与隐私最小化：拒绝联网/只用本地/分析图片时零外部请求，明确搜图时仅发送英文氛围词', async () => {
    const scope = effectScope();
    const assetA: MusicProjectImageAssetSummary = {
      assetId: 'img-local-a',
      fileName: 'secret-family-photo.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const readyProfile: ModelProfile = {
      id: 'model-ds-1',
      name: 'DeepSeek Mock',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      modelId: 'deepseek-chat',
      hasApiKey: true,
      apiKeyHint: 'sk-••••mock',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    };
    const project: MusicVisualProject = {
      id: 'proj-net-guard-01',
      name: '联网边界测试',
      scene: cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: readyProfile.id,
      createdAt: 1,
      updatedAt: 1,
    };

    const searchCoverCalls: Array<Record<string, unknown>> = [];
    const globalRef = globalThis as unknown as { window?: Record<string, unknown> };
    const prevWindow = globalRef.window;
    globalRef.window = {
      electronAPI: {
        musicVisual: {
          searchCover: async (input: Record<string, unknown>) => {
            searchCoverCalls.push(input);
            return {
              primary: null,
              candidates: [],
              source: 'none',
              searchQuery: String(input.query ?? ''),
              message: '',
            };
          },
        },
      },
    };

    const activeProject = shallowRef<MusicVisualProject | null>(project);
    const liveScene = ref<MusicVisualScene>(cloneScene(DEFAULT_MUSIC_VISUAL_SCENE));
    const projectImageAssets = shallowRef<MusicProjectImageAssetSummary[]>([assetA]);
    const privateLyric = 'Quartz Cobalt Zebra Acorn';
    let suggestedImageQuery = 'midnight neon rain street';

    const director = scope.run(() =>
      useStudioDirector({
        isSettingsOpen: ref(false),
        activeProject,
        cloneSceneDraft: cloneScene,
        modelList: shallowRef<ModelProfile[]>([readyProfile]),
        activeModel: computed(() => readyProfile),
        liveLyrics: ref([{ timeSec: 1, text: privateLyric }]),
        liveTrackTitle: ref('合成测试秘密曲名'),
        liveArtist: ref('合成测试秘密歌手'),
        analyzedDurationSec: ref(120),
        analyzedBpm: ref(120),
        liveEnable8D: computed(() => false),
        liveScene,
        stageEngine: null,
        hasActiveStoryboard: computed(() => false),
        activeStoryboardSection: computed(() => null),
        directorBaseFeedback: ref(''),
        startShaderTransition: () => undefined,
        commitProjectPatchNow: async () => true,
        commitDirectorTurn: async (message) => commitTestTurn(message, true),
        openSettings: () => undefined,
        importAudioFileToStudio: async () => undefined,
        loadModels: async () => [readyProfile],
        syncCoverImageCache: async () => null,
        hasRealAudioTrack: ref(true),
        projectImageAssets,
        getBackgroundImageForScene: () => null,
        importImageAttachmentToProject: async () => {
          throw new Error('not used');
        },
        syncBackgroundImageCache: async () => null,
        runAgentRequest: async () => ({
          aborted: false,
          replyText: '已收到。',
          patch: null,
          modelName: readyProfile.name,
          // 刻意模拟模型主动吐出 suggestedImageQuery，检验宿主是否在拒绝联网与非搜图场景下零外部请求
          suggestedImageQuery,
        }),
      })
    )!;

    try {
      expect(isNetworkSearchRejectedPrompt('不要联网找图片，先保留当前画面')).toBe(true);
      const blockedPrompts = [
        '不要联网找图片，先保留当前画面',
        '只用本地图片',
        '仅在本地找一张背景图',
        '只在项目里找一张背景图',
        '从当前项目中选一张背景图',
        '离线找一张背景图',
        '帮我分析这张图',
      ];

      // 本地限定、拒绝联网和纯分析指令均只在本地处理。
      for (const blockedPrompt of blockedPrompts) {
        expect(isExplicitImageSearchRequest(blockedPrompt, [], [assetA])).toBe(false);
        await director.handleDirectorSubmit({
          prompt: blockedPrompt,
          modelId: readyProfile.id,
          attachments: [],
        });
      }
      expect(searchCoverCalls).toHaveLength(0);

      // 2. 明确请求联网搜图时触发一次外部请求，且只含抽象英文氛围词，严禁泄漏原始提示词/曲名/歌手/歌词
      await director.handleDirectorSubmit({
        prompt: '帮我联网搜几张雨夜氛围的图片配这首歌',
        modelId: readyProfile.id,
        attachments: [],
      });
      expect(searchCoverCalls).toHaveLength(1);
      const sentPayload = searchCoverCalls[0]!;
      expect(sentPayload.query).toBe('midnight atmospheric dark moody rainy night window reflection cinematic');
      expect(sentPayload.trackTitle).toBeUndefined();
      expect(sentPayload.artist).toBeUndefined();
      const serialized = JSON.stringify(sentPayload);
      expect(serialized).not.toContain('合成测试秘密曲名');
      expect(serialized).not.toContain('合成测试秘密歌手');
      expect(serialized).not.toContain(privateLyric);
      expect(serialized).not.toContain('secret-family-photo');

      // 模型照抄英文歌词时，外部查询仍只能来自预定义词组。
      suggestedImageQuery = privateLyric;
      await director.handleDirectorSubmit({
        prompt: '帮我联网搜几张雨夜氛围的图片配这首歌',
        modelId: readyProfile.id,
        attachments: [],
      });
      expect(searchCoverCalls).toHaveLength(2);
      expect(searchCoverCalls[1]?.query).toBe('rainy night window reflection cinematic');
      expect(JSON.stringify(searchCoverCalls[1])).not.toContain(privateLyric);

      // 模型未给词时也按氛围匹配预定义词组。
      const fallbackQuery = buildSanitizedExternalSearchQuery(undefined, [
        '合成测试秘密曲名 雨夜',
        '绝密歌词原句不能外发',
      ]);
      expect(fallbackQuery).toMatch(/^[a-z0-9\s-]+$/i);
      expect(fallbackQuery).toContain('rainy');
    } finally {
      globalRef.window = prevWindow;
      scope.stop();
    }
  });

  it('P1 多图澄清顺序与山水/霓虹图片意图优先：按展示顺序选对第一张/第二张，且照片内容词不误判切着色器', async () => {
    const scope = effectScope();
    const imgA = { naturalWidth: 1920, naturalHeight: 1080, alt: 'A' } as unknown as HTMLImageElement;
    const imgB = { naturalWidth: 1920, naturalHeight: 1080, alt: 'B' } as unknown as HTMLImageElement;
    const assetA: MusicProjectImageAssetSummary = {
      assetId: 'img-clarify-a',
      fileName: 'landscape-photo-A.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const assetB: MusicProjectImageAssetSummary = {
      assetId: 'img-clarify-b',
      fileName: 'neon-photo-B.png',
      mimeType: 'image/png',
      width: 1920,
      height: 1080,
      byteLength: 1024,
    };
    const readyProfile: ModelProfile = {
      id: 'model-ds-1',
      name: 'DeepSeek Mock',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      modelId: 'deepseek-chat',
      hasApiKey: true,
      apiKeyHint: 'sk-••••mock',
      isDefault: true,
      createdAt: 1,
      updatedAt: 1,
    };
    const project: MusicVisualProject = {
      id: 'proj-clarify-01',
      name: '澄清与意图优先级测试',
      scene: cloneScene(DEFAULT_MUSIC_VISUAL_SCENE),
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: readyProfile.id,
      createdAt: 1,
      updatedAt: 1,
    };

    const activeProject = shallowRef<MusicVisualProject | null>(project);
    const liveScene = ref<MusicVisualScene>(cloneScene(DEFAULT_MUSIC_VISUAL_SCENE));
    // 刻意模拟真实 upsertProjectAsset 后的倒序（最新导入 B 在前，A 在后）
    const projectImageAssets = shallowRef<MusicProjectImageAssetSummary[]>([]);

    let nextMockPatch: Record<string, unknown> | null = null;
    let canSaveScene = true;
    const director = scope.run(() =>
      useStudioDirector({
        isSettingsOpen: ref(false),
        activeProject,
        cloneSceneDraft: cloneScene,
        modelList: shallowRef<ModelProfile[]>([readyProfile]),
        activeModel: computed(() => readyProfile),
        liveLyrics: ref([]),
        liveTrackTitle: ref('测试'),
        liveArtist: ref(''),
        analyzedDurationSec: ref(0),
        analyzedBpm: ref(120),
        liveEnable8D: computed(() => false),
        liveScene,
        stageEngine: null,
        hasActiveStoryboard: computed(() => false),
        activeStoryboardSection: computed(() => null),
        directorBaseFeedback: ref(''),
        startShaderTransition: () => undefined,
        commitProjectPatchNow: async () => canSaveScene,
        commitDirectorTurn: async (message) => commitTestTurn(message, canSaveScene),
        openSettings: () => undefined,
        importAudioFileToStudio: async () => undefined,
        loadModels: async () => [readyProfile],
        syncCoverImageCache: async () => null,
        hasRealAudioTrack: ref(false),
        projectImageAssets,
        getBackgroundImageForScene: (scene) =>
          scene.backgroundImage?.assetId === assetA.assetId
            ? imgA
            : scene.backgroundImage?.assetId === assetB.assetId
              ? imgB
              : null,
        importImageAttachmentToProject: async (_pid, att) => {
          const picked = att.name === assetA.fileName ? assetA : assetB;
          // 模拟真实最新导入置顶（A 先导入，B 后导入 -> projectImageAssets 变成 [B, A]）
          projectImageAssets.value = [picked, ...projectImageAssets.value.filter((i) => i.assetId !== picked.assetId)];
          return { asset: picked, image: picked === assetA ? imgA : imgB };
        },
        syncBackgroundImageCache: async (_pid, assetId) =>
          assetId === assetA.assetId ? imgA : assetId === assetB.assetId ? imgB : null,
        runAgentRequest: async () => ({
          aborted: false,
          replyText: '已处理。',
          patch: nextMockPatch as never,
          modelName: readyProfile.name,
        }),
      })
    )!;

    try {
      const fileA = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], assetA.fileName, { type: 'image/png' });
      const fileB = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], assetB.fileName, { type: 'image/png' });

      // 1. 按 A、B 顺序附加并提交含糊指令 -> 澄清显示 1. A / 2. B，尽管 projectImageAssets 为 [B, A]
      await director.handleDirectorSubmit({
        prompt: '用这张图片做背景',
        modelId: readyProfile.id,
        attachments: [
          {
            id: 'att-a',
            kind: 'image',
            name: assetA.fileName,
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileA,
          },
          {
            id: 'att-b',
            kind: 'image',
            name: assetB.fileName,
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileB,
          },
        ],
      });
      expect(projectImageAssets.value.map((i) => i.assetId)).toEqual([assetB.assetId, assetA.assetId]);
      const clarifyText = director.directorMessages.value.at(-1)?.content ?? '';
      expect(clarifyText).toContain(`1. ${assetA.fileName}`);
      expect(clarifyText).toContain(`2. ${assetB.fileName}`);

      // 冲突补丁或保存失败后，重试仍须按澄清消息里展示的顺序选择。
      const chooseFirstImage = {
        prompt: '用第一张做背景',
        modelId: readyProfile.id,
        attachments: [],
      };
      nextMockPatch = { summary: '水墨山水', shaderId: 'ink-landscape' };
      await director.handleDirectorSubmit(chooseFirstImage);
      expect(director.directorErrorMessage.value).toContain('替代程序化场景');
      expect(liveScene.value.backgroundImage).toBeUndefined();

      nextMockPatch = {
        summary: '选定第一张 A 图',
        shaderId: 'image-backdrop',
        backgroundImage: { dim: 0.3 },
      };
      canSaveScene = false;
      await director.handleDirectorSubmit(chooseFirstImage);
      expect(director.directorErrorMessage.value).toContain('场景保存失败');
      expect(liveScene.value.backgroundImage).toBeUndefined();
      expect(director.directorMessages.value.some((message) => message.sceneSnapshot)).toBe(false);

      canSaveScene = true;
      await director.handleDirectorSubmit(chooseFirstImage);
      expect(liveScene.value.shaderId).toBe('image-backdrop');
      expect(liveScene.value.backgroundImage?.assetId).toBe(assetA.assetId);

      // 3. 再次测试「换成这张山水图做背景」与「用这张霓虹图做背景」-> 必须继续约束指定图片，拒绝替代着色器！
      const intentLandscape = resolveExplicitImageBackgroundIntent(
        '换成这张山水图做背景',
        [assetA.assetId],
        [assetB, assetA],
        liveScene.value
      );
      expect(intentLandscape).toEqual({ kind: 'target', assetId: assetA.assetId, fileName: assetA.fileName });

      const intentNeon = resolveExplicitImageBackgroundIntent(
        '用这张霓虹图做背景',
        [assetB.assetId],
        [assetB, assetA],
        liveScene.value
      );
      expect(intentNeon).toEqual({ kind: 'target', assetId: assetB.assetId, fileName: assetB.fileName });

      // 模拟模型在「换成这张山水图做背景」下擅自吐出 ink-landscape -> 必须拒绝并保留原画面与版本数！
      const versionsBeforeConflict = director.directorMessages.value.filter((m) => m.sceneSnapshot !== null).length;
      nextMockPatch = { summary: '水墨山水', shaderId: 'ink-landscape' };
      await director.handleDirectorSubmit({
        prompt: '换成这张山水图做背景',
        modelId: readyProfile.id,
        attachments: [
          {
            id: 'att-a-re',
            kind: 'image',
            name: assetA.fileName,
            size: 4,
            mimeType: 'image/png',
            localPath: null,
            file: fileA,
          },
        ],
      });
      expect(liveScene.value.shaderId).toBe('image-backdrop');
      expect(liveScene.value.backgroundImage?.assetId).toBe(assetA.assetId);
      expect(director.directorMessages.value.filter((m) => m.sceneSnapshot !== null)).toHaveLength(
        versionsBeforeConflict
      );
      expect(director.directorErrorMessage.value).toContain('替代程序化场景');

      // 4. 即使指令提到具体预设，导演仍只接受原创媒介，保留原图直到有可执行画面。
      const intentProcedural = resolveExplicitImageBackgroundIntent(
        '移除图片，切换到墨韵玉岚山水着色器',
        [],
        [assetB, assetA],
        liveScene.value
      );
      expect(intentProcedural).toEqual({ kind: 'none' });
      nextMockPatch = { summary: '切换墨韵山水着色器', shaderId: 'ink-landscape' };
      await director.handleDirectorSubmit({
        prompt: '移除图片，切换到墨韵玉岚山水着色器',
        modelId: readyProfile.id,
        attachments: [],
      });
      expect(liveScene.value.shaderId).toBe('image-backdrop');
      expect(liveScene.value.backgroundImage?.assetId).toBe(assetA.assetId);
      expect(director.directorErrorMessage.value).toContain('不可匹配快捷体验预设');
    } finally {
      scope.stop();
    }
  });

  it('P1 未配置模型自动续发：配置后自动发送一次并带完整附件，取消保草稿、重复关设置及切项目不误发', async () => {
    const scope = effectScope();
    const isSettingsOpen = ref(false);
    const scopeKey = ref('start-view');
    const readyModel = ref<ModelProfile | null>(null);
    const resumedPayloads: Array<{ prompt: string; modelId: string | null; attachmentNames: string[] }> = [];

    const controller = scope.run(() =>
      useComposerModelResume({
        resumeScopeKey: () => scopeKey.value,
        isSettingsOpen,
        isDisabled: () => false,
        isGenerating: () => false,
        resolveReadyModel: async () => readyModel.value,
        onResumeSubmit: (payload) => {
          resumedPayloads.push({
            prompt: payload.prompt,
            modelId: payload.modelId,
            attachmentNames: payload.attachments.map((a) => a.name),
          });
        },
      })
    )!;

    const flushMicrotasks = async (): Promise<void> => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    try {
      const sampleAtt = {
        id: 'att-img-1',
        kind: 'image' as const,
        name: 'cover-a.png',
        size: 128,
        mimeType: 'image/png',
        localPath: 'D:\\assets\\cover-a.png',
        file: null,
      };

      // 1. 起始页带附件被拦截 -> 点击「立即去配置」-> 取消未配模型直接关设置 -> 不发送
      controller.stageBlockedSubmit({ prompt: '用这张图做背景', modelId: null, attachments: [sampleAtt] });
      controller.armResumeAfterSettings();
      isSettingsOpen.value = true;
      await flushMicrotasks();
      isSettingsOpen.value = false;
      await flushMicrotasks();
      expect(resumedPayloads).toHaveLength(0);

      // 2. 再次提交 -> 点击「立即去配置」-> 保存模型并关闭设置 -> 自动续发恰好一次且带完整附件
      controller.stageBlockedSubmit({ prompt: '用这张图做背景', modelId: null, attachments: [sampleAtt] });
      controller.armResumeAfterSettings();
      isSettingsOpen.value = true;
      await flushMicrotasks();
      readyModel.value = {
        id: 'model-ready-1',
        name: 'DeepSeek',
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        modelId: 'deepseek-chat',
        hasApiKey: true,
        apiKeyHint: 'sk-••••1111',
        isDefault: true,
        createdAt: 1,
        updatedAt: 1,
      };
      isSettingsOpen.value = false;
      await flushMicrotasks();
      expect(resumedPayloads).toEqual([
        { prompt: '用这张图做背景', modelId: 'model-ready-1', attachmentNames: ['cover-a.png'] },
      ]);

      // 3. 重复开关设置弹窗 -> 绝不二次误发
      isSettingsOpen.value = true;
      await flushMicrotasks();
      isSettingsOpen.value = false;
      await flushMicrotasks();
      expect(resumedPayloads).toHaveLength(1);

      // 4. 制作页项目 A 暂存后切换到项目 B 再关闭设置 -> 作用域隔离，绝不向项目 B 误发
      scopeKey.value = 'proj-a';
      await flushMicrotasks();
      controller.stageBlockedSubmit({ prompt: '项目 A 的指令', modelId: null, attachments: [sampleAtt] });
      controller.armResumeAfterSettings();
      isSettingsOpen.value = true;
      await flushMicrotasks();
      scopeKey.value = 'proj-b';
      await flushMicrotasks();
      isSettingsOpen.value = false;
      await flushMicrotasks();
      expect(resumedPayloads).toHaveLength(1);
    } finally {
      scope.stop();
    }
  });
});
