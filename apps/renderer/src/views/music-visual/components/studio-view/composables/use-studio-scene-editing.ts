import { DEFAULT_MUSIC_VISUAL_SCENE, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type {
  AspectRatio,
  LyricLine,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicVisualForegroundMode,
  MusicVisualInspiration,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  ThemePalette,
} from '@prism-reel/shared';

import { computeSmartCoverPlacement, createPostFxForPreset, renderSceneThumbnail, resolvePostFxConfig } from '@/engine';
import type { StudioSceneEditingInputs } from '@/types';

/**
 * 将编辑器对标题、歌词和场景的操作写入本地草稿，并按交互频率选择立即保存或防抖保存。
 *
 * @param inputs 当前项目的草稿、预览与保存能力。
 * @returns 制作页表单与微调面板使用的编辑入口。
 */
export const useStudioSceneEditing = (inputs: StudioSceneEditingInputs) => {
  const {
    activeProject,
    editableTitle,
    liveTrackTitle,
    liveArtist,
    liveScene,
    liveTrim,
    liveEnable8D,
    liveLyrics,
    activeVersionId,
    hasActiveLyrics,
    hasActiveStoryboard,
    activeStoryboardSection,
    directorBaseFeedback,
    cloneSceneDraft,
    startShaderTransition,
    requestStaticRedraw,
    scheduleDebouncedSave,
    commitProjectPatchNow,
  } = inputs;

  /**
   * 失焦或回车提交项目标题修改并写入本地 SQLite
   */
  const handleCommitTitle = async (): Promise<void> => {
    const current = activeProject.value;
    if (!current) {
      return;
    }

    const normalized = editableTitle.value.trim();
    if (!normalized) {
      editableTitle.value = current.name;
      return;
    }
    if (normalized === current.name) {
      return;
    }

    if (!current.audio) {
      liveTrackTitle.value = normalized;
      requestStaticRedraw();
    }
    await commitProjectPatchNow({ name: normalized });
  };

  /**
   * 回车后主动失焦以复用统一标题保存逻辑
   */
  const handleBlurTitle = (event: KeyboardEvent): void => {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      target.blur();
    }
  };

  /**
   * 切换画幅并即时持久化到本地 SQLite，若已启用 AI 自动择位封面则同步安全重算坐标
   */
  const handleChangeAspectRatio = async (aspectRatio: AspectRatio): Promise<void> => {
    if (liveScene.value.aspectRatio === aspectRatio) {
      return;
    }

    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      aspectRatio,
    };
    if (nextScene.cover?.enabled && nextScene.cover.placementMode === 'auto-ai') {
      const advice = computeSmartCoverPlacement(nextScene, hasActiveLyrics.value);
      nextScene.cover = {
        ...nextScene.cover,
        placement: advice.placement,
      };
    }
    liveScene.value = nextScene;
    requestStaticRedraw();

    await commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  /**
   * 切换首发 WebGL2 背景着色器与色板，触发双着色器交叉溶解并同步刷新 SQLite 封面缩略图
   */
  const handleSwitchShaderPreset = async (inspiration: MusicVisualInspiration): Promise<void> => {
    const prevScene = cloneSceneDraft(liveScene.value);
    const nextScene: MusicVisualScene = {
      ...prevScene,
      shaderId: inspiration.scene.shaderId,
      palette: { ...inspiration.scene.palette },
      foregroundMode: inspiration.scene.foregroundMode,
    };
    delete nextScene.customFragmentShader;
    liveScene.value = nextScene;
    activeVersionId.value = null;
    if (hasActiveStoryboard.value) {
      const segName = activeStoryboardSection.value?.label ?? '当前段落';
      directorBaseFeedback.value = `已将「项目基准」切换为「${inspiration.title}」；当前画面仍由分镜「${segName}」接管，暂停分镜即可直接预览基准画面。`;
    } else {
      directorBaseFeedback.value = '';
    }
    if (prevScene.shaderId !== nextScene.shaderId || prevScene.palette.c1 !== nextScene.palette.c1) {
      startShaderTransition(prevScene, 'crossfade');
    } else {
      requestStaticRedraw();
    }

    await commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  /**
   * 在「AI 增强」控制面板切换电影后期与虚拟镜头档位（纯净原画 / 电影胶片 / 高能现场）并立即落盘
   */
  const handleSelectPostFxPreset = (preset: MusicPostFxPreset): void => {
    const nextPostFx = createPostFxForPreset(preset);
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      postFx: nextPostFx,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    void commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  /**
   * 实时微调电影后期四维光学滑块（泛光 / 颗粒 / 色散 / 镜头脉冲）并防抖落盘
   */
  const handleUpdatePostFx = (patch: Partial<MusicPostFxConfig>): void => {
    const currentPostFx = resolvePostFxConfig(liveScene.value.postFx);
    const nextPostFx = resolvePostFxConfig({
      ...currentPostFx,
      ...patch,
    });
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      postFx: nextPostFx,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  /**
   * 更新前景主标题（已导入音频时写入 audio.trackTitle，未导入时同步项目名）
   */
  const handleUpdateTrackTitle = (value: string): void => {
    liveTrackTitle.value = value;
    requestStaticRedraw();

    const current = activeProject.value;
    if (!current) {
      return;
    }

    if (current.audio) {
      scheduleDebouncedSave({
        audio: {
          ...current.audio,
          trackTitle: value.trim() || current.audio.trackTitle,
          trim: { ...liveTrim.value },
          enable8D: liveEnable8D.value,
        },
      });
    } else if (value.trim()) {
      editableTitle.value = value.trim();
      scheduleDebouncedSave({ name: value.trim() });
    }
  };

  /**
   * 更新前景歌手/创作者副标题
   */
  const handleUpdateArtist = (value: string): void => {
    liveArtist.value = value;
    requestStaticRedraw();

    const current = activeProject.value;
    if (current?.audio) {
      scheduleDebouncedSave({
        audio: {
          ...current.audio,
          artist: value.trim(),
          trim: { ...liveTrim.value },
          enable8D: liveEnable8D.value,
        },
      });
    }
  };

  /**
   * 更新左上角频道印记并防抖持久化
   */
  const handleUpdateChannelWatermark = (value: string): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      channelWatermark: value,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 切换单语歌词排版模式（三行景深 / 电影单行 / 隐藏歌词）
   */
  const handleUpdateLyricStyle = (lyricStyle: MusicVisualLyricStyle): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      lyricStyle,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    void commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 调整歌词整体时间偏移并实时重绘
   */
  const handleUpdateLyricOffset = (lyricOffsetSec: number): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      lyricOffsetSec,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 调整歌词字号缩放倍率并实时重绘，同步防抖持久化到本地 SQLite
   */
  const handleUpdateLyricScale = (lyricScale: number): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      lyricScale,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 更新单语歌词时间轴并防抖持久化到本地 SQLite
   */
  const handleUpdateLyrics = (lyrics: LyricLine[]): void => {
    liveLyrics.value = lyrics;
    requestStaticRedraw();
    scheduleDebouncedSave({ lyrics });
  };

  /**
   * 切换平台安全区参考线预设并立即持久化，若开启了 AI 自动择位封面则同步避让平台图标区
   */
  const handleSelectSafeArea = (safeAreaPreset: MusicVisualSafeAreaPreset): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      safeAreaPreset,
    };
    if (nextScene.cover?.enabled && nextScene.cover.placementMode === 'auto-ai') {
      const advice = computeSmartCoverPlacement(nextScene, hasActiveLyrics.value);
      nextScene.cover = {
        ...nextScene.cover,
        placement: advice.placement,
      };
    }
    liveScene.value = nextScene;
    requestStaticRedraw();
    void commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 切换前景视觉主体模式（纯净电影 / 拟物黑胶 / 声场光轨）
   */
  const handleUpdateForegroundMode = (foregroundMode: MusicVisualForegroundMode): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      foregroundMode,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    void commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 实时调整音画律动响应强度并防抖持久化
   */
  const handleUpdateIntensity = (intensity: number): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      intensity,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 实时调整背景光影流速并防抖持久化
   */
  const handleUpdateSpeed = (speed: number): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      speed,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 实时调整场景五色色板并防抖持久化（同步更新缩略图）
   */
  const handleUpdatePalette = (palette: ThemePalette): void => {
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      palette: { ...palette },
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    scheduleDebouncedSave({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  /**
   * 将当前场景色板重置为当前激活着色器的默认配色
   */
  const handleResetPalette = (): void => {
    const matched = MUSIC_VISUAL_INSPIRATIONS.find((item) => item.scene.shaderId === liveScene.value.shaderId);
    const fallbackPalette = matched?.scene.palette ?? DEFAULT_MUSIC_VISUAL_SCENE.palette;
    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      palette: { ...fallbackPalette },
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    void commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, inputs.getBackgroundImageForScene(nextScene)),
    });
  };

  return {
    handleCommitTitle,
    handleBlurTitle,
    handleChangeAspectRatio,
    handleSwitchShaderPreset,
    handleSelectPostFxPreset,
    handleUpdatePostFx,
    handleUpdateTrackTitle,
    handleUpdateArtist,
    handleUpdateChannelWatermark,
    handleUpdateLyricStyle,
    handleUpdateLyricOffset,
    handleUpdateLyricScale,
    handleUpdateLyrics,
    handleSelectSafeArea,
    handleUpdateForegroundMode,
    handleUpdateIntensity,
    handleUpdateSpeed,
    handleUpdatePalette,
    handleResetPalette,
  };
};
