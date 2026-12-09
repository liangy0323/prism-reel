import { describe, expect, it } from '@rstest/core';

import {
  analyzePcmAudio,
  DEMO_MUSIC_LYRICS,
  encodePcmChannelsToWav,
  findLoudestClipWindow,
  formatLrcText,
  parseLrcText,
  resolveEffectiveClipBounds,
  resolveExportDimensions,
  resolveLyricTimelineState,
  resolveStageResolution,
  sampleAnalyzedAudioFrame,
  sampleSyntheticAudioFrame,
} from '../../src/engine';

describe('音乐视效纯 TS 渲染内核确定性契约', () => {
  it('能正确解析标准 LRC、多时间戳与纯文本，并双向格式化', () => {
    const raw = ['[ti:测试曲目]', '[ar:测试歌手]', '[00:12.50][01:02.00]副歌重复句', '[00:04.20]开场第一句', ''].join(
      '\n'
    );

    const parsed = parseLrcText(raw);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({ timeSec: 4.2, text: '开场第一句' });
    expect(parsed[1]).toEqual({ timeSec: 12.5, text: '副歌重复句' });
    expect(parsed[2]).toEqual({ timeSec: 62, text: '副歌重复句' });

    const serialized = formatLrcText(parsed);
    expect(serialized).toContain('[00:04.20]开场第一句');
    expect(serialized).toContain('[01:02.00]副歌重复句');

    const plain = parseLrcText('第一行纯歌词\n第二行纯歌词');
    expect(plain).toEqual([
      { timeSec: 0, text: '第一行纯歌词' },
      { timeSec: 4.5, text: '第二行纯歌词' },
    ]);
  });

  it('歌词弹簧滚动索引完全由时间点与偏移决定，支持任意跳转零漂移', () => {
    const first = resolveLyricTimelineState(DEMO_MUSIC_LYRICS, 10.78, 0);
    const second = resolveLyricTimelineState(DEMO_MUSIC_LYRICS, 10.78, 0);
    expect(first).toEqual(second);
    expect(first.activeIndex).toBe(2);
    expect(first.displayIndex).toBeGreaterThan(1);
    expect(first.displayIndex).toBeLessThan(2);

    // 正向偏移 1 秒意味着歌词延后 1 秒出现，10.78s 仍停留在第 1 句（timeSec: 5.2）。
    const delayed = resolveLyricTimelineState(DEMO_MUSIC_LYRICS, 10.78, 1);
    expect(delayed.activeIndex).toBe(1);
    expect(delayed.displayIndex).toBe(1);

    expect(resolveLyricTimelineState([], 5, 0).activeIndex).toBe(-1);
  });

  it('合成音频帧采样具备完全确定性并严格遵守 8D 与裁剪边界', () => {
    const frameA = sampleSyntheticAudioFrame(14.35, {
      enable8D: true,
      panSpeedHz: 0.2,
      durationSec: 210,
      trim: { startSec: 15, endSec: 45, fadeInSec: 2, fadeOutSec: 2 },
      animated: true,
    });
    const frameB = sampleSyntheticAudioFrame(14.35, {
      enable8D: true,
      panSpeedHz: 0.2,
      durationSec: 210,
      trim: { startSec: 15, endSec: 45, fadeInSec: 2, fadeOutSec: 2 },
      animated: true,
    });

    expect(frameA).toEqual(frameB);
    expect(frameA.spectrum).toHaveLength(32);
    expect(frameA.trimStartSec).toBe(15);
    expect(frameA.trimEndSec).toBe(45);

    const monoFrame = sampleSyntheticAudioFrame(14.35, { enable8D: false, animated: true });
    expect(monoFrame.pan).toBe(0);

    const fallbackBounds = resolveEffectiveClipBounds(0, null);
    expect(fallbackBounds).toEqual({ durationSec: 180, trimStartSec: 0, trimEndSec: 180 });
  });

  it('能按 16:9 / 9:16 / 1:1 画幅推导标准双层分辨率并限制高分屏倍率', () => {
    expect(resolveStageResolution('16:9', 3)).toEqual({
      bgWidth: 960,
      bgHeight: 540,
      fgWidth: 960,
      fgHeight: 540,
      pixelRatio: 2,
    });
    expect(resolveStageResolution('9:16', 1.5)).toEqual({
      bgWidth: 540,
      bgHeight: 960,
      fgWidth: 540,
      fgHeight: 960,
      pixelRatio: 1.5,
    });
    expect(resolveStageResolution('1:1', 1)).toEqual({
      bgWidth: 720,
      bgHeight: 720,
      fgWidth: 720,
      fgHeight: 720,
      pixelRatio: 1,
    });
  });

  it('离线 PCM/FFT 分析能提取波形峰谷、高潮区间并支持确定性时间点采样', () => {
    const sampleRate = 22_050;
    const durationSec = 12;
    const totalSamples = sampleRate * durationSec;
    const pcm = new Float32Array(totalSamples);

    // 0~6s 轻柔前奏，6~10s 120 BPM 高能量副歌底鼓 + 旋律，10~12s 渐弱尾奏
    for (let i = 0; i < totalSamples; i += 1) {
      const t = i / sampleRate;
      const isChorus = t >= 6 && t < 10;
      const beatPhase = (t * 2) % 1;
      const kick = Math.exp(-beatPhase * 18) * Math.sin(2 * Math.PI * 80 * t);
      const melody = Math.sin(2 * Math.PI * 880 * t) * 0.25;
      pcm[i] = isChorus ? kick * 0.85 + melody : kick * 0.14;
    }

    const analyzed = analyzePcmAudio(pcm, sampleRate, 120);
    expect(analyzed.durationSec).toBeCloseTo(durationSec, 2);
    expect(analyzed.waveformPeaks).toHaveLength(120);
    expect(analyzed.frameCount).toBeGreaterThanOrEqual(durationSec * 30);
    expect(analyzed.bpm).toBeGreaterThanOrEqual(110);
    expect(analyzed.bpm).toBeLessThanOrEqual(130);

    // 滑动窗口定位 4 秒高潮区，应准确落在 6~10s 高能区间附近
    const loudest = findLoudestClipWindow(analyzed.waveformPeaks, analyzed.durationSec, 4);
    expect(loudest.startSec).toBeGreaterThanOrEqual(5);
    expect(loudest.startSec).toBeLessThanOrEqual(7);
    expect(loudest.endSec - loudest.startSec).toBeCloseTo(4, 1);

    // 相同时间点多次采样结果必须完全一致（确定性 renderAt(t) 契约），且鼓点时刻低频能量显著高于拍间空隙
    const frameOnBeat = sampleAnalyzedAudioFrame(analyzed, 7.02, { enable8D: true, animated: true });
    const frameOnBeatRepeat = sampleAnalyzedAudioFrame(analyzed, 7.02, { enable8D: true, animated: true });
    const frameOffBeat = sampleAnalyzedAudioFrame(analyzed, 7.25, { enable8D: true, animated: true });
    expect(frameOnBeat).toEqual(frameOnBeatRepeat);
    expect(frameOnBeat.spectrum).toHaveLength(32);
    expect(frameOnBeat.bass).toBeGreaterThan(0.35);
    expect(frameOnBeat.bass).toBeGreaterThan(frameOffBeat.bass);
    expect(frameOffBeat.mid).toBeGreaterThan(frameOffBeat.bass);
  });

  it('离线导出尺寸推导保证偶像素分辨率且前景逻辑尺寸与实时舞台 1:1 对齐', () => {
    const landscape1080 = resolveExportDimensions('16:9', '1080p');
    expect(landscape1080).toEqual({
      width: 1920,
      height: 1080,
      logicalWidth: 960,
      logicalHeight: 540,
      pixelRatio: 2,
    });

    const portrait720 = resolveExportDimensions('9:16', '720p');
    expect(portrait720.width).toBe(720);
    expect(portrait720.height).toBe(1280);
    expect(Math.round(portrait720.logicalWidth * portrait720.pixelRatio)).toBe(720);
    expect(Math.round(portrait720.logicalHeight * portrait720.pixelRatio)).toBe(1280);

    const square1080 = resolveExportDimensions('1:1', '1080p');
    expect(square1080).toEqual({
      width: 1080,
      height: 1080,
      logicalWidth: 720,
      logicalHeight: 720,
      pixelRatio: 1.5,
    });
  });

  it('立体声 16-bit PCM WAV 编码器生成合法 RIFF/WAVE 头并防止样本溢出削波', () => {
    const left = new Float32Array([0, 0.5, 1.8, -1.5]);
    const right = new Float32Array([0, -0.5, -1.0, 1.0]);
    const wav = encodePcmChannelsToWav(left, right, 44_100);

    expect(wav.byteLength).toBe(44 + 4 * 4);
    const header = String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12), ...wav.slice(36, 40));
    expect(header).toBe('RIFFWAVEdata');

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44_100);
    expect(view.getUint16(34, true)).toBe(16);
    // 第 3 帧左声道 1.8 被钳位至 +32767，第 4 帧左声道 -1.5 被钳位至 -32768
    expect(view.getInt16(44 + 8, true)).toBe(32767);
    expect(view.getInt16(44 + 12, true)).toBe(-32768);
  });
});
