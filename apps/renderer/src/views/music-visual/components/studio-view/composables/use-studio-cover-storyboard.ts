import { MUSIC_TRANSITION_STYLES } from '@prism-reel/shared';
import type {
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicStoryboardSection,
  MusicVisualCoverAsset,
  MusicVisualScene,
  MusicVisualStoryboard,
  ThemePalette,
} from '@prism-reel/shared';
import {
  buildRuleBasedStoryboard,
  compressImageToCoverDataUrl,
  computeSmartCoverPlacement,
  detectAudioSections,
  extractCoverPaletteFromImage,
  generateProceduralCoverDataUrl,
  loadImageFromDataUrl,
  renderSceneThumbnail,
  resolveAnchorCoordinates,
  resolveCoverAsset,
  resolveStoryboardConfig,
} from '@/engine';
import { runAgentCoverAdvice, runAgentStoryboardPlan } from '@/utils';
import { getShaderDisplayName } from '../../../utils/format-helpers';
import type { StudioCoverStoryboardInputs } from '@/types';

/**
 * 管理封面解码、智能择位与分镜生成。通过序号丢弃已过期的异步结果。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioCoverStoryboard = (inputs: StudioCoverStoryboardInputs) => {
  const { liveCover, activeStoryboardSectionId } = inputs;
  const liveStoryboard = computed<MusicVisualStoryboard>(() =>
    resolveStoryboardConfig(inputs.liveScene.value.storyboard)
  );
  const hasActiveStoryboard = computed<boolean>(
    () => liveStoryboard.value.enabled && liveStoryboard.value.sections.length > 0
  );
  const activeStoryboardSection = computed<MusicStoryboardSection | null>(() => {
    if (!hasActiveStoryboard.value) {
      return null;
    }
    return (
      liveStoryboard.value.sections.find((item) => item.id === activeStoryboardSectionId.value) ??
      liveStoryboard.value.sections[0] ??
      null
    );
  });
  const activeStoryboardSummary = computed<string>(() => {
    const sec = activeStoryboardSection.value;
    if (!sec) {
      return '';
    }
    const shaderLabel = sec.scenePatch.shaderId ? getShaderDisplayName(sec.scenePatch.shaderId) : '延续项目基准';
    return `${sec.label} · ${shaderLabel}`;
  });
  const isPlanningStoryboard = ref(false);
  const storyboardStatusMessage = ref('');
  const isResolvingCover = ref(false);
  const coverStatusMessage = ref('');
  const coverCandidates = shallowRef<MusicCoverCandidate[]>([]);
  let loadedCoverImage: HTMLImageElement | null = null;
  let loadedCoverDataUrl = '';
  let coverDecodeSeq = 0;
  let coverResolveSeq = 0;
  let storyboardPlanSeq = 0;

  /**
   * 异步同步封面图像解码缓存（非响应式普通变量，绝不污染 60fps rAF 渲染循环）
   */
  const syncCoverImageCache = async (dataUrl: string): Promise<HTMLImageElement | null> => {
    const trimmed = dataUrl.trim();
    if (!trimmed) {
      coverDecodeSeq += 1;
      loadedCoverImage = null;
      loadedCoverDataUrl = '';
      return null;
    }
    if (trimmed === loadedCoverDataUrl && loadedCoverImage) {
      return loadedCoverImage;
    }

    const seq = ++coverDecodeSeq;
    const img = await loadImageFromDataUrl(trimmed);
    if (seq !== coverDecodeSeq) {
      return null;
    }
    loadedCoverImage = img;
    loadedCoverDataUrl = img ? trimmed : '';
    if (img && liveCover.value.enabled) {
      inputs.requestStaticRedraw();
    }
    return img;
  };

  /**
   * 压缩封面图并萃取暗场协调色板，确保落盘 SQLite 体积紧凑且离线导出零外部依赖
   */
  const prepareCompressedCoverPayload = async (
    rawDataUrl: string
  ): Promise<{ dataUrl: string; image: HTMLImageElement; extractedPalette?: ThemePalette } | null> => {
    const rawImg = await loadImageFromDataUrl(rawDataUrl);
    if (!rawImg) {
      return null;
    }
    const compressedUrl = compressImageToCoverDataUrl(rawImg, 640, 0.86) || rawDataUrl;
    const finalImg = compressedUrl === rawDataUrl ? rawImg : ((await loadImageFromDataUrl(compressedUrl)) ?? rawImg);
    const extractedPalette = extractCoverPaletteFromImage(finalImg) ?? undefined;
    return {
      dataUrl: compressedUrl,
      image: finalImg,
      ...(extractedPalette ? { extractedPalette } : {}),
    };
  };

  /**
   * 结合当前 WebGL2/Canvas 实拍九宫格亮度分布，向 AI 导演或离线构图引擎求解最佳封面落位与形态
   */
  const resolveSmartPlacementForCurrentStage = async () => {
    const metrics = inputs.stageEngine
      ? inputs.stageEngine.sampleCompositionMetrics(
          inputs.previewTimeSec,
          inputs.resolveAudioFrameAt(inputs.previewTimeSec, false),
          inputs.liveScene.value,
          inputs.buildForegroundOverlay(),
          1
        )
      : null;

    const baselineAdvice = computeSmartCoverPlacement(inputs.liveScene.value, inputs.hasActiveLyrics.value, metrics);
    const readyModel = inputs.resolveReadyModelProfile(null);
    if (!readyModel) {
      return baselineAdvice;
    }

    const aiAdvice = await runAgentCoverAdvice(
      {
        type: 'music-cover-advise',
        requestId: `cover-advise-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        modelId: readyModel.id,
        currentScene: inputs.cloneSceneDraft(inputs.liveScene.value),
        audioContext: inputs.buildAgentAudioContext(),
        hasLyrics: inputs.hasActiveLyrics.value,
        ...(metrics ? { compositionMetrics: metrics } : {}),
      },
      6_500
    );

    if (!aiAdvice) {
      return baselineAdvice;
    }

    // 抖音竖屏安全区硬性守卫：即便模型建议偏右，仍按安全区锚点坐标兜底，绝不遮挡平台交互栏
    const safeCoords =
      inputs.liveScene.value.aspectRatio === '9:16' && inputs.liveScene.value.safeAreaPreset === 'douyin'
        ? resolveAnchorCoordinates(
            aiAdvice.placement.anchor === 'top-right' ? 'top-left' : aiAdvice.placement.anchor,
            inputs.liveScene.value.aspectRatio,
            inputs.liveScene.value.safeAreaPreset,
            aiAdvice.style
          )
        : { xRatio: aiAdvice.placement.xRatio, yRatio: aiAdvice.placement.yRatio };

    return {
      ...aiAdvice,
      placement: {
        ...aiAdvice.placement,
        xRatio: safeCoords.xRatio,
        yRatio: safeCoords.yRatio,
        reason: aiAdvice.placement.reason || baselineAdvice.placement.reason,
      },
    };
  };

  /**
   * 按需开启智能封面融合（仅在首次渲染完成 + 音频就绪后可点击：4 级零 Key 找图 + AI 画面择位）
   */
  const handleEnableSmartCover = async (): Promise<void> => {
    if (!inputs.hasRealAudioTrack.value || !inputs.hasFirstFrameRendered.value || isResolvingCover.value) {
      return;
    }

    const seq = ++coverResolveSeq;
    isResolvingCover.value = true;
    coverStatusMessage.value = '正在感知当前画布光影暗区并寻找适配封面…';

    try {
      const advice = await resolveSmartPlacementForCurrentStage();
      if (seq !== coverResolveSeq || !inputs.activeProject.value) {
        return;
      }

      const coverApi = window.electronAPI?.musicVisual;
      const resolved = coverApi?.resolveCover
        ? await coverApi.resolveCover({
            localPath: inputs.activeProject.value.audio?.localPath ?? null,
            trackTitle: inputs.liveTrackTitle.value || inputs.activeProject.value.name,
            artist: inputs.liveArtist.value,
            durationSec: inputs.analyzedDurationSec.value || inputs.activeProject.value.audio?.durationSec || 0,
            ...(advice.moodQuery ? { moodKeywords: advice.moodQuery } : {}),
            allowOnline: true,
          })
        : {
            primary: null,
            candidates: [],
            source: 'none' as const,
            searchQuery: advice.moodQuery ?? '',
            message: '当前为纯浏览器模式，已生成本地程序艺术封套',
          };

      if (seq !== coverResolveSeq || !inputs.activeProject.value) {
        return;
      }

      let finalSource: MusicVisualCoverAsset['source'] = 'procedural';
      let finalAttribution: string | undefined;
      let rawDataUrl = '';

      if (resolved.primary?.dataUrl) {
        finalSource = resolved.primary.source;
        finalAttribution = resolved.primary.attribution;
        rawDataUrl = resolved.primary.dataUrl;
      } else {
        rawDataUrl = generateProceduralCoverDataUrl(
          inputs.liveTrackTitle.value || inputs.activeProject.value.name,
          inputs.liveArtist.value,
          inputs.liveScene.value.palette
        );
      }

      const prepared = await prepareCompressedCoverPayload(rawDataUrl);
      if (seq !== coverResolveSeq || !inputs.activeProject.value || !prepared) {
        return;
      }

      loadedCoverImage = prepared.image;
      loadedCoverDataUrl = prepared.dataUrl;
      coverCandidates.value = resolved.candidates;
      coverStatusMessage.value = resolved.message;

      const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
      const nextCover: MusicVisualCoverAsset = {
        enabled: true,
        source: finalSource,
        dataUrl: prepared.dataUrl,
        style: advice.style,
        placementMode: 'auto-ai',
        placement: advice.placement,
        ...(finalAttribution ? { attribution: finalAttribution } : {}),
        ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
      };

      const nextScene: MusicVisualScene = {
        ...prevScene,
        cover: nextCover,
      };
      inputs.liveScene.value = nextScene;
      inputs.requestStaticRedraw();

      await inputs.commitProjectPatchNow({
        scene: nextScene,
        coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
      });
    } catch {
      if (seq === coverResolveSeq) {
        coverStatusMessage.value = '智能封面匹配遇到异常，可重试或直接点击「本地换图」';
      }
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
        inputs.requestStaticRedraw();
      }
    }
  };

  /**
   * 一键关闭智能封面，回到最纯净的 WebGL2 光影舞台
   */
  const handleDisableCover = async (): Promise<void> => {
    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...prevScene,
      cover: {
        ...currentCover,
        enabled: false,
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
    });
  };

  /**
   * 依据当前最新画布内容重新执行 AI 构图择位（切换着色器、画幅或安全区后随时一键重算）
   */
  const handleRecomputeCoverPlacement = async (): Promise<void> => {
    if (!liveCover.value.enabled || isResolvingCover.value) {
      return;
    }
    const seq = ++coverResolveSeq;
    isResolvingCover.value = true;
    try {
      const advice = await resolveSmartPlacementForCurrentStage();
      if (seq !== coverResolveSeq || !inputs.activeProject.value) {
        return;
      }
      const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
      const nextCover: MusicVisualCoverAsset = {
        ...resolveCoverAsset(prevScene.cover),
        enabled: true,
        style: advice.style,
        placementMode: 'auto-ai',
        placement: advice.placement,
      };
      const nextScene: MusicVisualScene = {
        ...prevScene,
        cover: nextCover,
      };
      inputs.liveScene.value = nextScene;
      inputs.requestStaticRedraw();
      await inputs.commitProjectPatchNow({ scene: nextScene });
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
        inputs.requestStaticRedraw();
      }
    }
  };

  /**
   * 切换智能封面前景融合形态（3D 悬浮卡 / 真封面黑胶 / 电影徽标）
   */
  const handleSelectCoverStyle = async (style: MusicCoverStyle): Promise<void> => {
    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const currentCover = resolveCoverAsset(prevScene.cover);
    if (!currentCover.enabled || currentCover.style === style) {
      return;
    }
    const coords = resolveAnchorCoordinates(
      currentCover.placement.anchor,
      prevScene.aspectRatio,
      prevScene.safeAreaPreset,
      style
    );
    const nextScene: MusicVisualScene = {
      ...prevScene,
      cover: {
        ...currentCover,
        style,
        placement: {
          ...currentCover.placement,
          xRatio: coords.xRatio,
          yRatio: coords.yRatio,
        },
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 手动切换智能封面落位锚点（立即按画幅与安全区计算防越界坐标）
   */
  const handleSelectCoverAnchor = async (anchor: MusicCoverAnchor): Promise<void> => {
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    if (!currentCover.enabled) {
      return;
    }
    const coords = resolveAnchorCoordinates(
      anchor,
      inputs.liveScene.value.aspectRatio,
      inputs.liveScene.value.safeAreaPreset,
      currentCover.style
    );
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        placementMode: 'manual',
        placement: {
          ...currentCover.placement,
          anchor,
          xRatio: coords.xRatio,
          yRatio: coords.yRatio,
          reason: '已按手动选择的画幅锚点定位',
        },
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 实时微调智能封面尺寸缩放比例并防抖落盘
   */
  const handleUpdateCoverScale = (scale: number): void => {
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    if (!currentCover.enabled) {
      return;
    }
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        placement: {
          ...currentCover.placement,
          scale: Math.min(1.35, Math.max(0.65, scale)),
        },
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    inputs.scheduleDebouncedSave({ scene: nextScene });
  };

  /**
   * 从候选封面条中一键切换当前封面并重算封面协调配色
   */
  const handleSelectCoverCandidate = async (candidate: MusicCoverCandidate): Promise<void> => {
    const projectId = inputs.activeProject.value?.id ?? '';
    if (!projectId) {
      return;
    }
    const seq = ++coverResolveSeq;
    const prepared = await prepareCompressedCoverPayload(candidate.dataUrl);
    if (!prepared || seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    loadedCoverImage = prepared.image;
    loadedCoverDataUrl = prepared.dataUrl;
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        enabled: true,
        source: candidate.source,
        dataUrl: prepared.dataUrl,
        ...(candidate.attribution ? { attribution: candidate.attribution } : {}),
        ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene }, projectId);
  };

  /**
   * 响应用户输入中/英文意境关键词在免 Key Openverse CC 图库重新搜索候选封面
   */
  const handleSearchCover = async (query: string): Promise<void> => {
    const coverApi = window.electronAPI?.musicVisual;
    if (!coverApi?.searchCover || isResolvingCover.value) {
      return;
    }
    const seq = ++coverResolveSeq;
    isResolvingCover.value = true;
    coverStatusMessage.value = '正在免 Key Openverse CC 图库检索意境封面…';
    try {
      const result = await coverApi.searchCover({
        query,
        trackTitle: inputs.liveTrackTitle.value || inputs.activeProject.value?.name || '',
        artist: inputs.liveArtist.value,
        limit: 4,
      });
      if (seq !== coverResolveSeq) {
        return;
      }
      coverStatusMessage.value = result.message;
      if (result.candidates.length > 0) {
        coverCandidates.value = result.candidates;
        if (result.primary) {
          await handleSelectCoverCandidate(result.primary);
        }
      }
    } catch {
      if (seq === coverResolveSeq) {
        coverStatusMessage.value = '当前无法连接 Openverse 意境图库，请检查网络或使用「本地换图」';
      }
    } finally {
      if (seq === coverResolveSeq) {
        isResolvingCover.value = false;
      }
    }
  };

  /**
   * 读取用户选择的本地自定义封面图片（JPG/PNG/WebP），压缩后本地持久化并即时应用
   */
  const handleUploadCustomCover = async (file: File): Promise<void> => {
    const projectId = inputs.activeProject.value?.id ?? '';
    if (!projectId) {
      return;
    }
    const seq = ++coverResolveSeq;
    const rawUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
    if (seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    if (!rawUrl) {
      coverStatusMessage.value = '读取本地图片失败，请选择有效的 JPG / PNG / WebP 图片';
      return;
    }

    const prepared = await prepareCompressedCoverPayload(rawUrl);
    if (seq !== coverResolveSeq || inputs.activeProject.value?.id !== projectId) {
      return;
    }
    if (!prepared) {
      coverStatusMessage.value = '图片解码失败，请更换一张本地封面图';
      return;
    }

    loadedCoverImage = prepared.image;
    loadedCoverDataUrl = prepared.dataUrl;
    const currentCover = resolveCoverAsset(inputs.liveScene.value.cover);
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      cover: {
        ...currentCover,
        enabled: true,
        source: 'custom',
        dataUrl: prepared.dataUrl,
        ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
      },
    };
    delete nextScene.cover?.attribution;
    inputs.liveScene.value = nextScene;
    coverStatusMessage.value = `已载入本地封面：${file.name}`;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene }, projectId);
  };

  /**
   * 可选将当前封面萃取的深暗协调色板一键同步到舞台背景与强调色（绝不自动强行覆盖用户调色）
   */
  const handleApplyCoverPalette = async (): Promise<void> => {
    const extracted = liveCover.value.extractedPalette;
    if (!extracted) {
      return;
    }
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      palette: { ...extracted },
    };
    inputs.liveScene.value = nextScene;
    coverStatusMessage.value = '已将封面主色调同步至当前舞台色板';
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
    });
  };

  /**
   * 基于真实音频离线能量曲线切分歌曲结构段，并调用 AI 导演（或零模型离线能量导演）一键编排整曲情绪分镜
   */
  const handleGenerateStoryboard = async (): Promise<void> => {
    if (!inputs.hasRealAudioTrack.value || !inputs.audioPlayer.track || isPlanningStoryboard.value) {
      return;
    }

    const seq = ++storyboardPlanSeq;
    isPlanningStoryboard.value = true;
    storyboardStatusMessage.value = '正在离线分析曲目低频能量曲线与鼓点边界…';

    try {
      const detectedSections = detectAudioSections(
        inputs.audioPlayer.track,
        inputs.liveTrim.value,
        inputs.liveLyrics.value
      );
      const baselineStoryboard = buildRuleBasedStoryboard(inputs.liveScene.value, detectedSections);

      await inputs.loadModels(true).catch(() => undefined);
      const readyModel = inputs.resolveReadyModelProfile(null);
      let finalStoryboard: MusicVisualStoryboard = baselineStoryboard;

      if (readyModel) {
        storyboardStatusMessage.value = `已识别 ${detectedSections.length} 段情绪结构，AI 导演正在编排整曲分镜与转场…`;
        const aiPlan = await runAgentStoryboardPlan(
          {
            type: 'music-storyboard-plan',
            requestId: `storyboard-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            modelId: readyModel.id,
            currentScene: inputs.cloneSceneDraft(inputs.liveScene.value),
            audioContext: inputs.buildAgentAudioContext(),
            detectedSections,
          },
          14_000
        );
        if (aiPlan && aiPlan.enabled && aiPlan.sections.length > 0) {
          finalStoryboard = aiPlan;
        }
      }

      if (seq !== storyboardPlanSeq || !inputs.activeProject.value) {
        return;
      }

      const nextScene: MusicVisualScene = {
        ...inputs.cloneSceneDraft(inputs.liveScene.value),
        storyboard: finalStoryboard,
      };
      inputs.liveScene.value = nextScene;
      storyboardStatusMessage.value =
        finalStoryboard.advisor === 'ai-director'
          ? `AI 导演已完成 ${finalStoryboard.sections.length} 段整曲分镜编排，点击段落即可直达切景预览`
          : `已按离线能量与鼓点编排 ${finalStoryboard.sections.length} 段分镜，点击段落即可预览与调整转场`;

      inputs.renderStageAt(inputs.previewTimeSec, inputs.isPlaying.value);
      await inputs.commitProjectPatchNow({
        scene: nextScene,
        coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
      });
    } catch {
      if (seq === storyboardPlanSeq) {
        storyboardStatusMessage.value = '整曲分镜编排遇到异常，请稍后重试';
      }
    } finally {
      if (seq === storyboardPlanSeq) {
        isPlanningStoryboard.value = false;
      }
    }
  };

  /**
   * 关闭整曲情绪分镜，恢复单场景基准舞台配置
   */
  const handleDisableStoryboard = async (): Promise<void> => {
    const current = resolveStoryboardConfig(inputs.liveScene.value.storyboard);
    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      storyboard: {
        ...current,
        enabled: false,
      },
    };
    inputs.liveScene.value = nextScene;
    activeStoryboardSectionId.value = null;
    storyboardStatusMessage.value = '';
    inputs.directorBaseFeedback.value = '';
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
    });
  };

  /**
   * 点击分镜段落直达对应时间点预览（暂停态自动跨过入段转场窗，立即展示该段完整视觉）
   */
  const handleSeekStoryboardSection = (section: MusicStoryboardSection): void => {
    const sections = liveStoryboard.value.sections;
    const idx = sections.findIndex((item) => item.id === section.id);
    const span = Math.max(0.2, section.endSec - section.startSec);
    const settledOffset = idx > 0 ? Math.min(section.transitionSec + 0.12, span * 0.45) : Math.min(0.4, span * 0.2);
    const targetSec = inputs.isPlaying.value
      ? section.startSec
      : Math.min(section.endSec - 0.08, section.startSec + settledOffset);
    inputs.handleSeekTo(targetSec);
  };

  /**
   * 循环切换指定分镜段落的入段双着色器转场效果（溶解 → 闪切 → 推拉）并持久化
   */
  const handleCycleStoryboardTransition = async (sectionId: string): Promise<void> => {
    const current = resolveStoryboardConfig(inputs.liveScene.value.storyboard);
    if (!current.enabled || current.sections.length === 0) {
      return;
    }

    const nextSections = current.sections.map((section) => {
      if (section.id !== sectionId) {
        return section;
      }
      const curIdx = MUSIC_TRANSITION_STYLES.indexOf(section.transition);
      const nextTransition = MUSIC_TRANSITION_STYLES[(curIdx + 1) % MUSIC_TRANSITION_STYLES.length] ?? 'crossfade';
      return {
        ...section,
        transition: nextTransition,
      };
    });

    const nextScene: MusicVisualScene = {
      ...inputs.cloneSceneDraft(inputs.liveScene.value),
      storyboard: {
        ...current,
        sections: nextSections,
      },
    };
    inputs.liveScene.value = nextScene;
    inputs.requestStaticRedraw();
    await inputs.commitProjectPatchNow({ scene: nextScene });
  };

  /**
   * 从底部极简情绪分镜条一键唤起右侧「AI 增强」控制抽屉
   */
  const handleOpenStoryboardControl = (): void => {
    inputs.activePopover.value = null;
    inputs.isAiEnhanceDrawerOpen.value = true;
  };
  return {
    liveCover,
    liveStoryboard,
    hasActiveStoryboard,
    activeStoryboardSection,
    activeStoryboardSummary,
    isPlanningStoryboard,
    storyboardStatusMessage,
    activeStoryboardSectionId,
    isResolvingCover,
    coverStatusMessage,
    coverCandidates,
    get loadedCoverImage() {
      return loadedCoverImage;
    },
    set loadedCoverImage(value) {
      loadedCoverImage = value;
    },
    get loadedCoverDataUrl() {
      return loadedCoverDataUrl;
    },
    set loadedCoverDataUrl(value) {
      loadedCoverDataUrl = value;
    },
    get coverDecodeSeq() {
      return coverDecodeSeq;
    },
    set coverDecodeSeq(value) {
      coverDecodeSeq = value;
    },
    get coverResolveSeq() {
      return coverResolveSeq;
    },
    set coverResolveSeq(value) {
      coverResolveSeq = value;
    },
    get storyboardPlanSeq() {
      return storyboardPlanSeq;
    },
    set storyboardPlanSeq(value) {
      storyboardPlanSeq = value;
    },
    syncCoverImageCache,
    handleEnableSmartCover,
    handleDisableCover,
    handleRecomputeCoverPlacement,
    handleSelectCoverStyle,
    handleSelectCoverAnchor,
    handleUpdateCoverScale,
    handleSelectCoverCandidate,
    handleSearchCover,
    handleUploadCustomCover,
    handleApplyCoverPalette,
    handleGenerateStoryboard,
    handleDisableStoryboard,
    handleSeekStoryboardSection,
    handleCycleStoryboardTransition,
    handleOpenStoryboardControl,
  };
};
