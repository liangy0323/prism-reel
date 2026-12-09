export {
  analyzeAudioBufferInWorker,
  disposeAudioAnalysisWorker,
  downmixAudioBufferToMono,
} from './audio/audio-analyzer-client';
export { encodePcmChannelsToWav, renderOfflineMusicAudioWav } from './audio/offline-audio-renderer';
export type { OfflineAudioRenderOptions } from './audio/offline-audio-renderer';
export {
  AUDIO_ANALYSIS_FPS,
  AUDIO_SPECTRUM_BANDS,
  analyzePcmAudio,
  DEFAULT_WAVEFORM_BAR_COUNT,
  findLoudestClipWindow,
  sampleAnalyzedAudioFrame,
} from './audio/pcm-analyzer';
export type { AnalyzedAudioTrack, AnalyzedSampleOptions } from './audio/pcm-analyzer';
export {
  DEFAULT_PREVIEW_DURATION_SEC,
  resolveEffectiveClipBounds,
  sampleSyntheticAudioFrame,
} from './audio/synthetic-audio';
export type { SyntheticAudioOptions } from './audio/synthetic-audio';
export { buildProceduralHallImpulse, WebAudioMusicPlayer } from './audio/web-audio-player';
export { ForegroundCanvasRenderer } from './canvas2d/foreground-renderer';
export { OffscreenMusicCompositor } from './export/offscreen-compositor';
export { DEMO_MUSIC_LYRICS, formatLrcText, parseLrcText, resolveLyricTimelineState } from './lyrics/lrc-parser';
export { MusicVisualEngine } from './music-visual-engine';
export { resolveExportDimensions, resolveStageResolution } from './types';
export type {
  EngineAudioFrame,
  ExportCanvasDimensions,
  ForegroundOverlayContext,
  LyricTimelineState,
  StageRenderResolution,
} from './types';
export { hexToRgb01 } from './webgl/color';
export type { RgbTuple } from './webgl/color';
export { BUILTIN_FRAGMENT_SHADERS, FULLSCREEN_VERTEX_SHADER } from './webgl/shaders';
export type { BuiltinMusicShaderId } from './webgl/shaders';
export { DEFAULT_PREVIEW_AUDIO_SAMPLE, WebGLShaderRenderer } from './webgl/shader-renderer';
export type { ShaderAudioSample, ShaderCompileResult } from './webgl/shader-renderer';
export { disposeThumbnailRenderer, renderSceneThumbnail } from './webgl/thumbnail-service';
