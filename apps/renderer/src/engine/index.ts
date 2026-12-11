export {
  DEFAULT_AURORA_COLOR,
  formatWebGLRendererName,
  mountAuroraBanner,
  probeWebGLDeviceInfo,
} from './banner/prism-banner-renderer';
export {
  analyzeAudioBufferInWorker,
  disposeAudioAnalysisWorker,
  downmixAudioBufferToMono,
} from './audio/audio-analyzer-client';
export {
  AudioFxProcessorChain,
  buildSpatialImpulseBuffer,
  buildVinylTextureBuffer,
  computeAudioFxDspParameters,
  resolveAudioFxState,
  resolveEffectivePlaybackRate,
  resolveExportedClipDurationSec,
} from './audio/audio-fx-graph';
export { encodePcmChannelsToWav, renderOfflineMusicAudioWav } from './audio/offline-audio-renderer';
export {
  AUDIO_ANALYSIS_FPS,
  AUDIO_SPECTRUM_BANDS,
  analyzePcmAudio,
  DEFAULT_WAVEFORM_BAR_COUNT,
  findLoudestClipWindow,
  sampleAnalyzedAudioFrame,
} from './audio/pcm-analyzer';
export { detectAudioSections } from './audio/song-segmenter';
export {
  DEFAULT_PREVIEW_DURATION_SEC,
  resolveEffectiveClipBounds,
  sampleSyntheticAudioFrame,
} from './audio/synthetic-audio';
export { buildProceduralHallImpulse, WebAudioMusicPlayer } from './audio/web-audio-player';
export {
  computeTextLegibilityProtection,
  ForegroundCanvasRenderer,
  resolveLyricScale,
} from './canvas2d/foreground-renderer';
export {
  compressImageToCoverDataUrl,
  computeSmartCoverPlacement,
  extractCoverPaletteFromImage,
  generateProceduralCoverDataUrl,
  loadImageFromBytes,
  loadImageFromDataUrl,
  resolveAnchorCoordinates,
  resolveCoverAsset,
  sampleStageCompositionMetrics,
} from './cover/cover-composer';
export { OffscreenMusicCompositor } from './export/offscreen-compositor';
export { computeYuv420PackDimensions, YUV420_PACK_FRAGMENT_SHADER } from './export/yuv-packer';
export {
  computeLineSweepProgress,
  DEMO_MUSIC_LYRICS,
  formatLrcText,
  parseLrcText,
  resolveLyricTimelineState,
  splitEditorialPhrases,
} from './lyrics/lrc-parser';
export { MusicVisualEngine } from './music-visual-engine';
export {
  applySectionPatchToScene,
  buildRuleBasedStoryboard,
  evaluateStoryboardAtTime,
  resolveStoryboardConfig,
} from './storyboard/storyboard-engine';
export { resolveExportDimensions, resolveStageResolution } from './render-dimensions';
export { hexToRgb01 } from './webgl/color';
export { COVER_LIQUID_FRAGMENT_SHADER } from './webgl/cover-liquid-shader';
export { IMAGE_BACKDROP_FRAGMENT_SHADER } from './webgl/image-backdrop-shader';
export {
  computeCameraTransform,
  computeTransitionBlend,
  createPostFxForPreset,
  isPostFxActive,
  POST_FX_FRAGMENT_SHADER,
  resolvePostFxConfig,
} from './webgl/post-fx';
export { BUILTIN_FRAGMENT_SHADERS, FULLSCREEN_VERTEX_SHADER } from './webgl/shaders';
export { DEFAULT_PREVIEW_AUDIO_SAMPLE, WebGLShaderRenderer } from './webgl/shader-renderer';
export { disposeThumbnailRenderer, renderSceneThumbnail } from './webgl/thumbnail-service';

export { observeDirectorImage } from './vision/image-observation';

export { getLoadedThreeModule, loadThreeModule, sceneUsesThree } from './three/three-loader';
