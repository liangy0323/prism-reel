import { analyzePcmAudio, DEFAULT_WAVEFORM_BAR_COUNT } from './pcm-analyzer';
import type { AnalyzedAudioTrack } from './pcm-analyzer';

/**
 * 渲染线程发往音频分析 Worker 的消息载荷
 */
export interface AudioWorkerAnalyzeRequest {
  requestId: number;
  channelData: Float32Array;
  sampleRate: number;
  barCount?: number;
}

/**
 * 音频分析 Worker 回传给主线程的消息载荷
 */
export interface AudioWorkerAnalyzeResponse {
  requestId: number;
  result?: AnalyzedAudioTrack;
  error?: string;
}

const workerScope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<AudioWorkerAnalyzeRequest>) => void) | null;
  postMessage: (message: AudioWorkerAnalyzeResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<AudioWorkerAnalyzeRequest>): void => {
  const { requestId, channelData, sampleRate, barCount } = event.data;
  try {
    const result = analyzePcmAudio(channelData, sampleRate, barCount ?? DEFAULT_WAVEFORM_BAR_COUNT);
    workerScope.postMessage(
      {
        requestId,
        result,
      },
      [
        result.waveformPeaks.buffer,
        result.bassTrack.buffer,
        result.midTrack.buffer,
        result.highTrack.buffer,
        result.beatTrack.buffer,
        result.spectrumTrack.buffer,
      ]
    );
  } catch (error) {
    workerScope.postMessage({
      requestId,
      error: error instanceof Error ? error.message : '音频离线波形与频谱分析失败。',
    });
  }
};
