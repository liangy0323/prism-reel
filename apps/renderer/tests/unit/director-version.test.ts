import { describe, expect, it } from '@rstest/core';
import { computed, effectScope, ref, shallowRef } from 'vue';
import { DEFAULT_MUSIC_COVER_ASSET, DEFAULT_MUSIC_POST_FX, DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import type { MusicCoverCandidate, MusicDirectorMessage, MusicVisualScene } from '@prism-reel/shared';
import type { StudioDirectorInputs } from '@/types';
import { matchesDirectorVersion } from '@/views/music-visual/components/studio-view/composables/music-director-tools';
import { useStudioDirector } from '@/views/music-visual/components/studio-view/composables/use-studio-director';

/**
 * 让测试分别停在受控导入和 SQLite 提交阶段，以精确插入手动编辑或另一种版本操作。
 */
const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, promise };
};

describe('导演版本快照与推荐图写入互斥', () => {
  it('按完整内容匹配版本，兼容旧版后期缺省，直接比较封面字符串并忽略键顺序', () => {
    const dataUrl = 'data:image/png;base64,' + 'A'.repeat(256_000);
    const scene = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      postFx: undefined,
      cover: { ...DEFAULT_MUSIC_COVER_ASSET, dataUrl },
    };
    const { cover, ...remaining } = scene;
    const same = { cover: { ...cover }, ...remaining, postFx: DEFAULT_MUSIC_POST_FX };
    expect(matchesDirectorVersion(scene, same)).toBe(true);
    expect(
      matchesDirectorVersion(scene, { ...same, cover: { ...scene.cover, dataUrl: dataUrl.slice(0, -1) + 'B' } })
    ).toBe(false);
    expect(matchesDirectorVersion(scene, { ...same, channelWatermark: '新水印' })).toBe(false);
    expect(
      matchesDirectorVersion(scene, { ...same, safeAreaPreset: scene.safeAreaPreset === 'none' ? 'douyin' : 'none' })
    ).toBe(false);
  });

  it('两次等待期间保留手动编辑，导入与恢复互斥，结束后释放写入权', async () => {
    const importing = gate();
    const saving = gate();
    const startedSave = gate();
    const restoring = gate();
    const scope = effectScope();
    const liveScene = shallowRef<MusicVisualScene>({ ...DEFAULT_MUSIC_VISUAL_SCENE });
    const project = {
      id: 'project-images',
      name: '推荐图版本测试',
      scene: liveScene.value,
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: null,
      createdAt: 1,
      updatedAt: 1,
    };
    const image = { naturalWidth: 1280, naturalHeight: 720 } as HTMLImageElement;
    const asset = {
      assetId: 'suggested-1',
      width: 1280,
      height: 720,
      mimeType: 'image/png' as const,
      byteLength: 100,
      fileName: 'test.png',
    };
    const candidate: MusicCoverCandidate = {
      id: 'fixture',
      source: 'openverse',
      dataUrl: 'data:image/png;base64,AA==',
      title: '雨夜',
    };
    const historical: MusicDirectorMessage = {
      id: 'old',
      projectId: project.id,
      content: '旧版本',
      role: 'assistant',
      createdAt: 1,
      sceneSnapshot: project.scene,
      shaderStatus: 'builtin',
      versionTitle: '测试版本',
      versionLabel: 'V1',
      modelName: '',
    };
    let imports = 0;
    let restores = 0;
    const inputs: StudioDirectorInputs = {
      activeProject: shallowRef(project),
      liveScene,
      isSettingsOpen: ref(false),
      modelList: shallowRef([]),
      activeModel: computed(() => null),
      stageEngine: null,
      liveLyrics: ref([]),
      liveTrackTitle: ref(''),
      liveArtist: ref(''),
      analyzedDurationSec: ref(0),
      analyzedBpm: ref(0),
      liveEnable8D: computed(() => false),
      hasActiveStoryboard: computed(() => false),
      activeStoryboardSection: computed(() => null),
      directorBaseFeedback: ref(''),
      startShaderTransition: () => undefined,
      openSettings: () => undefined,
      loadModels: async () => [],
      hasRealAudioTrack: ref(false),
      projectImageAssets: shallowRef([]),
      cloneSceneDraft: (scene) => structuredClone(scene),
      importAudioFileToStudio: async () => undefined,
      syncCoverImageCache: async () => null,
      syncBackgroundImageCache: async () => image,
      getBackgroundImageForScene: () => image,
      importImageAttachmentToProject: async () => {
        imports++;
        await importing.promise;
        return { asset, image };
      },
      commitProjectPatchNow: async (patch) => {
        if (patch.scene?.backgroundImage?.assetId === asset.assetId) {
          expect(patch.scene.speed).toBe(1.32);
          project.scene = patch.scene;
        } else {
          restores++;
          await restoring.promise;
        }
        return true;
      },
      commitDirectorTurn: async (message, patch) => {
        startedSave.open();
        await saving.promise;
        expect(patch.scene?.lyricScale).toBe(1.12);
        return { ...historical, ...message, id: 'next', sceneSnapshot: patch.scene ?? null };
      },
    };
    try {
      const director = scope.run(() => useStudioDirector(inputs))!;
      const applying = director.handleApplySuggestedImage(candidate);
      await director.handleRestoreVersion(historical);
      expect(restores).toBe(0);
      liveScene.value = { ...liveScene.value, lyricScale: 1.12 };
      importing.open();
      await startedSave.promise;
      liveScene.value = { ...liveScene.value, speed: 1.32 };
      saving.open();
      await applying;
      expect(liveScene.value.backgroundImage?.assetId).toBe(asset.assetId);
      expect(liveScene.value.lyricScale).toBe(1.12);
      expect(liveScene.value.speed).toBe(1.32);
      expect(project.scene).toEqual(liveScene.value);
      const restore = director.handleRestoreVersion(historical);
      await director.handleApplySuggestedImage(candidate);
      expect(imports).toBe(1);
      expect(restores).toBe(1);
      restoring.open();
      await restore;
      expect(matchesDirectorVersion(historical.sceneSnapshot!, liveScene.value)).toBe(true);
      const conflicting = director.handleApplySuggestedImage(candidate);
      liveScene.value = { ...liveScene.value, shaderId: 'neon-stage' };
      await conflicting;
      expect(liveScene.value.shaderId).toBe('neon-stage');
      expect(director.directorMessages.value).toHaveLength(1);
      expect(director.directorErrorMessage.value).toContain('已保留最新背景');
    } finally {
      scope.stop();
    }
  });
});
