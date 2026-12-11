import { describe, expect, it } from '@rstest/core';

import {
  analyzePcmAudio,
  BUILTIN_FRAGMENT_SHADERS,
  buildRuleBasedStoryboard,
  computeAudioFxDspParameters,
  computeCameraTransform,
  computeLineSweepProgress,
  computeSmartCoverPlacement,
  computeTextLegibilityProtection,
  computeTransitionBlend,
  computeYuv420PackDimensions,
  COVER_LIQUID_FRAGMENT_SHADER,
  createPostFxForPreset,
  DEMO_MUSIC_LYRICS,
  detectAudioSections,
  encodePcmChannelsToWav,
  evaluateStoryboardAtTime,
  findLoudestClipWindow,
  formatLrcText,
  isPostFxActive,
  parseLrcText,
  POST_FX_FRAGMENT_SHADER,
  resolveAudioFxState,
  resolveCoverAsset,
  resolveEffectiveClipBounds,
  resolveEffectivePlaybackRate,
  resolveExportDimensions,
  resolveExportedClipDurationSec,
  resolveLyricScale,
  resolveLyricTimelineState,
  resolvePostFxConfig,
  resolveStageResolution,
  resolveStoryboardConfig,
  sampleAnalyzedAudioFrame,
  sampleSyntheticAudioFrame,
  splitEditorialPhrases,
  YUV420_PACK_FRAGMENT_SHADER,
} from '../../src/engine';
import { DEFAULT_MUSIC_VISUAL_SCENE, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';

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

  it('7 态多声场 DSP 参数映射向后兼容旧版 enable8D 并准确区分各声场声学特征', () => {
    const legacy8d = resolveAudioFxState({ enable8D: true });
    expect(legacy8d.preset).toBe('8d-orbit');
    expect(legacy8d.playbackRate).toBe(1);

    const legacyOff = resolveAudioFxState({ enable8D: false });
    expect(legacyOff.preset).toBe('off');

    const p8d = computeAudioFxDspParameters(legacy8d);
    expect(p8d.impulseProfile).toBe('hall');
    expect(p8d.spatialPanDepth).toBeGreaterThan(0.5);

    const pConcert = computeAudioFxDspParameters(resolveAudioFxState({ preset: 'concert-hall', intensity: 0.8 }));
    expect(pConcert.impulseProfile).toBe('arena');
    expect(pConcert.wetGain).toBeGreaterThan(0.45);
    expect(pConcert.spatialPanDepth).toBe(0);

    const pLofi = computeAudioFxDspParameters(resolveAudioFxState({ preset: 'lofi-vinyl', intensity: 0.75 }));
    expect(pLofi.vinylNoiseGain).toBeGreaterThan(0.02);
    expect(pLofi.toneFreqHz).toBeLessThan(7000);

    const pSlowed = computeAudioFxDspParameters(
      resolveAudioFxState({ preset: 'slowed-reverb', intensity: 0.8, playbackRate: 0.85 })
    );
    expect(pSlowed.impulseProfile).toBe('dream');
    expect(pSlowed.effectivePlaybackRate).toBe(0.85);

    const pMuffled = computeAudioFxDspParameters(resolveAudioFxState({ preset: 'muffled-room', intensity: 0.8 }));
    expect(pMuffled.toneFreqHz).toBeLessThan(1200);
    expect(pMuffled.bassGainDb).toBeGreaterThan(3);

    const pBass = computeAudioFxDspParameters(resolveAudioFxState({ preset: 'bass-boost', intensity: 0.8 }));
    expect(pBass.bassGainDb).toBeGreaterThan(8);
    expect(pBass.visualBassBoost).toBeGreaterThan(1.15);
    expect(pBass.compressorRatio).toBeGreaterThanOrEqual(4);
  });

  it('Slowed + Reverb 播放倍速受控裁剪并精确重映射导出成片时长', () => {
    expect(resolveEffectivePlaybackRate('8d-orbit', 0.82)).toBe(1);
    expect(resolveEffectivePlaybackRate('slowed-reverb', 0.5)).toBe(0.78);
    expect(resolveEffectivePlaybackRate('slowed-reverb', 1.2)).toBe(0.94);
    expect(resolveEffectivePlaybackRate('slowed-reverb', 0.86)).toBe(0.86);

    const normalDur = resolveExportedClipDurationSec(6, 18, '8d-orbit', 0.86);
    expect(normalDur).toBeCloseTo(12, 3);

    const slowedDur = resolveExportedClipDurationSec(6, 18, 'slowed-reverb', 0.86);
    expect(slowedDur).toBeCloseTo(12 / 0.86, 3);
  });

  it('电影后期配置兜底兼容旧项目并准确区分纯净原画零开销路径与电影胶片/高能现场档位', () => {
    const fallback = resolvePostFxConfig(undefined);
    expect(fallback.preset).toBe('cinema');
    expect(isPostFxActive(fallback)).toBe(true);

    const clean = resolvePostFxConfig({ preset: 'clean', bloom: 0.9, grain: 0.8 });
    expect(clean).toEqual({
      preset: 'clean',
      bloom: 0,
      grain: 0,
      chromaticOnBeat: 0,
      cameraPunch: 0,
    });
    expect(isPostFxActive(clean)).toBe(false);

    const livePunch = createPostFxForPreset('live-punch');
    expect(livePunch.preset).toBe('live-punch');
    expect(livePunch.bloom).toBeGreaterThan(fallback.bloom);
    expect(livePunch.chromaticOnBeat).toBeGreaterThan(fallback.chromaticOnBeat);
    expect(livePunch.cameraPunch).toBeGreaterThan(fallback.cameraPunch);

    const clamped = resolvePostFxConfig({ preset: 'cinema', bloom: 3.5, grain: -0.4 });
    expect(clamped.bloom).toBe(1);
    expect(clamped.grain).toBe(0);
  });

  it('虚拟电影镜头与前景 3D 视差完全确定，且与背景在 8D 方位上反向位移营造纵深层次', () => {
    const clean = createPostFxForPreset('clean');
    expect(computeCameraTransform(12.5, { bass: 0.9, beat: 0.95, pan: 0.8 }, clean)).toEqual({
      bgScale: 1,
      bgOffsetX: 0,
      bgOffsetY: 0,
      fgShiftX: 0,
      fgShiftY: 0,
      fgScale: 1,
    });

    const live = createPostFxForPreset('live-punch');
    const sampleA = computeCameraTransform(9.2, { bass: 0.72, beat: 0.85, pan: 0.75 }, live);
    const sampleB = computeCameraTransform(9.2, { bass: 0.72, beat: 0.85, pan: 0.75 }, live);
    expect(sampleA).toEqual(sampleB);
    expect(sampleA.bgScale).toBeGreaterThan(1.01);
    expect(sampleA.fgScale).toBeGreaterThan(1);
    // 8D 声像偏右（pan > 0）时，背景向右轻移、前景向左反向视差微移
    expect(sampleA.bgOffsetX).toBeGreaterThan(0);
    expect(sampleA.fgShiftX).toBeLessThan(0);
  });

  it('双着色器转场混合曲线满足首尾边界契约，Pass 2 GLSL 300 es 着色器声明完整 Uniform 集合', () => {
    for (const style of ['crossfade', 'beat-flash', 'zoom-cut'] as const) {
      const start = computeTransitionBlend(0, style);
      const end = computeTransitionBlend(1, style);
      expect(start.mixWeight).toBeCloseTo(0, 4);
      expect(end.mixWeight).toBeCloseTo(1, 4);
      expect(start.flashIntensity).toBeCloseTo(0, 4);
      expect(end.flashIntensity).toBeCloseTo(0, 4);
      expect(start.zoomBoost).toBeCloseTo(0, 4);
      expect(end.zoomBoost).toBeCloseTo(0, 4);
    }

    const midFlash = computeTransitionBlend(0.5, 'beat-flash');
    expect(midFlash.flashIntensity).toBeGreaterThan(0.25);

    const midZoom = computeTransitionBlend(0.5, 'zoom-cut');
    expect(midZoom.zoomBoost).toBeGreaterThan(0.06);

    expect(POST_FX_FRAGMENT_SHADER).toContain('#version 300 es');
    for (const uniformName of [
      'uTexA',
      'uTexB',
      'uMix',
      'uTransFlash',
      'uTransZoom',
      'uBloom',
      'uGrain',
      'uChromatic',
      'uCameraPunch',
    ]) {
      expect(POST_FX_FRAGMENT_SHADER).toContain(uniformName);
    }
  });

  it('智能封面严格默认关闭，且构图择位引擎能精准避开黑洞奇点、抖音安全区与高光亮区', () => {
    const defaultCover = resolveCoverAsset(undefined);
    expect(defaultCover.enabled).toBe(false);

    // 即使传入 enabled: true 但缺少有效图像数据，也绝不渲染空框
    const emptyEnabled = resolveCoverAsset({ enabled: true, dataUrl: '' });
    expect(emptyEnabled.enabled).toBe(false);

    // 星际黑洞（vinyl-orbit）中心存在奇点，应优先紧凑徽标并避开中上正中
    const blackHoleAdvice = computeSmartCoverPlacement(
      {
        ...DEFAULT_MUSIC_VISUAL_SCENE,
        shaderId: 'vinyl-orbit',
        aspectRatio: '16:9',
      },
      true
    );
    expect(blackHoleAdvice.style).toBe('corner-badge');
    expect(blackHoleAdvice.placement.anchor).not.toBe('center-top');
    expect(blackHoleAdvice.placement.reason).toContain('黑洞');

    // 9:16 竖屏开启抖音安全区时，严格避让右侧 14% 交互栏与底部文案区
    const douyinAdvice = computeSmartCoverPlacement(
      {
        ...DEFAULT_MUSIC_VISUAL_SCENE,
        shaderId: 'prism-aurora',
        aspectRatio: '9:16',
        safeAreaPreset: 'douyin',
      },
      true
    );
    expect(douyinAdvice.placement.anchor).not.toBe('top-right');
    expect(douyinAdvice.placement.anchor).not.toBe('bottom-left');
    expect(douyinAdvice.placement.xRatio).toBeLessThan(0.6);
    expect(douyinAdvice.placement.yRatio).toBeLessThan(0.65);

    // 实拍九宫格亮度感知：左上极亮且复杂、右上极暗纯净时，应将封面自动引导至右上暗部留白
    const metricsAdvice = computeSmartCoverPlacement(
      {
        ...DEFAULT_MUSIC_VISUAL_SCENE,
        shaderId: 'sonic-terrain',
        aspectRatio: '16:9',
        foregroundMode: 'sound-rail',
      },
      true,
      {
        lumaGrid: [0.95, 0.85, 0.05, 0.88, 0.8, 0.7, 0.75, 0.8, 0.75],
        busyGrid: [0.95, 0.9, 0.05, 0.9, 0.9, 0.8, 0.8, 0.85, 0.8],
        averageLuma: 0.74,
      }
    );
    expect(metricsAdvice.placement.anchor).toBe('top-right');

    // 液态流体封面 WebGL2 着色器满足 GLSL 300 es 与 uCoverTex 契约
    expect(COVER_LIQUID_FRAGMENT_SHADER).toContain('#version 300 es');
    expect(COVER_LIQUID_FRAGMENT_SHADER).toContain('uniform sampler2D uCoverTex');
    expect(COVER_LIQUID_FRAGMENT_SHADER).toContain('out vec4 outColor');
  });

  it('增强型逐字 LRC 解析无损往返，并确定性推导逐字与智能字符加权流光扫色进度', () => {
    const enhancedRaw = '[00:10.00]<00:10.00>潮<00:10.50>汐<00:11.00>漫过\n[00:14.00]普通逐行歌词';
    const parsed = parseLrcText(enhancedRaw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.text).toBe('潮汐漫过');
    expect(parsed[0]!.words).toHaveLength(3);
    expect(parsed[0]!.words![0]).toEqual({ startSec: 10, endSec: 10.5, text: '潮' });
    expect(parsed[0]!.words![1]).toEqual({ startSec: 10.5, endSec: 11, text: '汐' });

    const serialized = formatLrcText(parsed);
    expect(serialized).toContain('[00:10.00]<00:10.00>潮<00:10.50>汐<00:11.00>漫过');

    // 精确逐字驱动：10.50s 刚扫过 1/4（第 1 个字）
    const wordMid = computeLineSweepProgress(parsed[0]!, 14, 10.5);
    expect(wordMid.lineProgress).toBeCloseTo(0.25, 2);

    // 普通逐行智能加权扫色：起止严格落在 [0, 1] 且单调递增
    const lineStart = computeLineSweepProgress(parsed[1]!, 18, 14);
    const lineMid = computeLineSweepProgress(parsed[1]!, 18, 15.8);
    const lineEnd = computeLineSweepProgress(parsed[1]!, 18, 17.8);
    expect(lineStart.lineProgress).toBe(0);
    expect(lineMid.lineProgress).toBeGreaterThan(0.4);
    expect(lineMid.lineProgress).toBeLessThan(0.65);
    expect(lineEnd.lineProgress).toBe(1);
  });

  it('杂志潮流爆发排版分词器优先按语义标点切分、保护英文词边界并对短句整句爆发', () => {
    expect(splitEditorialPhrases('左耳是微凉夜雾，右耳是回声渐起')).toEqual({
      lead: '左耳是微凉夜雾',
      hero: '右耳是回声渐起',
    });

    const unbrokenCn = splitEditorialPhrases('潮汐漫过凌晨两点半的海岸线');
    expect(unbrokenCn.lead.length).toBeGreaterThanOrEqual(3);
    expect(unbrokenCn.hero.length).toBeGreaterThanOrEqual(5);
    expect(unbrokenCn.lead + unbrokenCn.hero).toBe('潮汐漫过凌晨两点半的海岸线');

    expect(splitEditorialPhrases('星环亮起')).toEqual({
      lead: '',
      hero: '星环亮起',
    });

    const english = splitEditorialPhrases('Dancing under midnight neon lights');
    expect(english.lead).toBe('Dancing under');
    expect(english.hero).toBe('midnight neon lights');
  });

  it('纯 TS 音频情绪段落切分与确定性分镜求值能识别副歌 Drop 并生成跨段双着色器转场', () => {
    const sampleRate = 22050;
    const durationSec = 12;
    const totalSamples = sampleRate * durationSec;
    const pcm = new Float32Array(totalSamples);

    // 构造清晰三段能量结构：0~4s 静谧前奏 -> 4~8.2s 爆发强拍副歌 -> 8.2~12s 柔和尾奏
    for (let i = 0; i < totalSamples; i += 1) {
      const t = i / sampleRate;
      if (t < 4.0) {
        pcm[i] = 0.08 * Math.sin(2 * Math.PI * 220 * t);
      } else if (t < 8.2) {
        const beatPhase = (t * 2.0) % 1;
        const kickEnv = Math.exp(-beatPhase * 10);
        pcm[i] = 0.72 * kickEnv * Math.sin(2 * Math.PI * 65 * t) + 0.32 * Math.sin(2 * Math.PI * 440 * t);
      } else {
        pcm[i] = 0.07 * Math.sin(2 * Math.PI * 196 * t);
      }
    }

    const track = analyzePcmAudio(pcm, sampleRate, 30);
    const lyrics = [
      { timeSec: 1.0, text: '海风轻轻吹过凌晨岸边' },
      { timeSec: 5.0, text: '心跳随低音鼓点彻底引爆' },
      { timeSec: 9.5, text: '余韵慢慢沉入深蓝海面' },
    ];

    const sections = detectAudioSections(
      track,
      { startSec: 0, endSec: durationSec, fadeInSec: 0, fadeOutSec: 0 },
      lyrics
    );
    expect(sections.length).toBeGreaterThanOrEqual(3);
    expect(sections[0]!.startSec).toBe(0);
    expect(sections[sections.length - 1]!.endSec).toBeCloseTo(durationSec, 1);

    // 各段首尾连续无空洞且包含高能副歌段
    for (let i = 1; i < sections.length; i += 1) {
      expect(sections[i]!.startSec).toBeCloseTo(sections[i - 1]!.endSec, 1);
    }
    const chorusSection = sections.find((item) => item.kind === 'chorus');
    expect(chorusSection).toBeDefined();
    expect(chorusSection!.avgEnergy).toBeGreaterThan(sections[0]!.avgEnergy);

    // 离线能量导演生成完整分镜剧本
    const storyboard = buildRuleBasedStoryboard(DEFAULT_MUSIC_VISUAL_SCENE, sections);
    expect(storyboard.enabled).toBe(true);
    expect(storyboard.advisor).toBe('energy-director');
    expect(storyboard.sections).toHaveLength(sections.length);

    // 未启用分镜时零修改原样透传
    const disabledEval = evaluateStoryboardAtTime(DEFAULT_MUSIC_VISUAL_SCENE, 5.5);
    expect(disabledEval.activeScene).toBe(DEFAULT_MUSIC_VISUAL_SCENE);
    expect(disabledEval.transition).toBeNull();

    const sceneWithStoryboard = {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      storyboard: resolveStoryboardConfig(storyboard),
    };

    const chorusPlan = storyboard.sections.find((item) => item.kind === 'chorus')!;
    const introEval = evaluateStoryboardAtTime(sceneWithStoryboard, 0.8);
    const chorusMidEval = evaluateStoryboardAtTime(
      sceneWithStoryboard,
      Math.min(chorusPlan.endSec - 0.1, chorusPlan.startSec + chorusPlan.transitionSec + 0.4)
    );
    expect(chorusMidEval.activeSection?.kind).toBe('chorus');
    expect(chorusMidEval.activeScene.shaderId).not.toBe(introEval.activeScene.shaderId);
    expect(chorusMidEval.activeScene.lyricStyle).toBe('editorial-kinetic');
    expect(chorusMidEval.activeScene.postFx?.preset).toBe('live-punch');
    expect(chorusMidEval.transition).toBeNull();

    // 跨段入场转场窗内确定性返回双着色器转场描述符
    const chorusTransEval = evaluateStoryboardAtTime(sceneWithStoryboard, chorusPlan.startSec + 0.25);
    expect(chorusTransEval.transition).not.toBeNull();
    expect(chorusTransEval.transition!.style).toBe('beat-flash');
    expect(chorusTransEval.transition!.progress).toBeGreaterThan(0);
    expect(chorusTransEval.transition!.progress).toBeLessThan(1);

    // 若用户原本选择隐藏歌词，分镜必须严格尊重 hidden 绝不强行弹出歌词
    const hiddenStoryboard = buildRuleBasedStoryboard(
      { ...DEFAULT_MUSIC_VISUAL_SCENE, lyricStyle: 'hidden' },
      sections
    );
    expect(hiddenStoryboard.sections.every((sec) => sec.scenePatch.lyricStyle === 'hidden')).toBe(true);
  });

  it('GPU YUV420p 打包尺寸与单 Pass 着色器契约正确，且旧版液态封面自动平滑回退为 3D 悬浮卡', () => {
    const pack1080 = computeYuv420PackDimensions(1920, 1080);
    expect(pack1080).toEqual({
      packWidth: 480,
      packHeight: 1620,
      byteLength: (1920 * 1080 * 3) / 2,
    });
    const packPortrait = computeYuv420PackDimensions(1080, 1920);
    expect(packPortrait).toEqual({
      packWidth: 270,
      packHeight: 2880,
      byteLength: (1080 * 1920 * 3) / 2,
    });
    expect(computeYuv420PackDimensions(1002, 720)).toBeNull();
    expect(YUV420_PACK_FRAGMENT_SHADER).toContain('#version 300 es');
    expect(YUV420_PACK_FRAGMENT_SHADER).toContain('uniform sampler2D uBgTex');
    expect(YUV420_PACK_FRAGMENT_SHADER).toContain('uniform sampler2D uFgTex');

    // 旧项目遗留 cover-liquid 时应自动回退为不破坏原背景的 floating-card
    const legacyCover = resolveCoverAsset({
      enabled: true,
      dataUrl: 'data:image/jpeg;base64,AAAA',
      style: 'cover-liquid' as unknown as 'floating-card',
    });
    expect(legacyCover.enabled).toBe(true);
    expect(legacyCover.style).toBe('floating-card');
  });

  it('8 大音乐流派首发灵感与 5 套历史兼容着色器均符合 GLSL 300 es 契约且默认场景为流体丝绸极光', () => {
    expect(DEFAULT_MUSIC_VISUAL_SCENE.shaderId).toBe('prism-aurora');
    expect(MUSIC_VISUAL_INSPIRATIONS).toHaveLength(8);

    const uniqueShaders = new Set(MUSIC_VISUAL_INSPIRATIONS.map((item) => item.scene.shaderId));
    expect(uniqueShaders.size).toBe(8);
    expect(MUSIC_VISUAL_INSPIRATIONS[0]!.scene.shaderId).toBe('prism-aurora');

    for (const inspiration of MUSIC_VISUAL_INSPIRATIONS) {
      const source = BUILTIN_FRAGMENT_SHADERS[inspiration.scene.shaderId as keyof typeof BUILTIN_FRAGMENT_SHADERS];
      expect(source).toBeDefined();
      expect(source).toContain('#version 300 es');
      expect(source).toContain('out vec4 outColor');
    }

    // 历史项目 5 套内置着色器继续保留向后兼容
    for (const legacyId of ['ocean-glow', 'rain-glass', 'vinyl-orbit', 'sonic-terrain', 'spectrum-matrix'] as const) {
      expect(BUILTIN_FRAGMENT_SHADERS[legacyId]).toContain('#version 300 es');
    }
  });

  it('前景文字可读性护航配置随背景亮度、高能鼓点与 beat-flash 闪切确定性动态增强', () => {
    const calmDark = computeTextLegibilityProtection(
      { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'velvet-bokeh', intensity: 0.8 },
      { bass: 0.12, mid: 0.14, high: 0.1, beat: 0.05 }
    );
    const brightPeak = computeTextLegibilityProtection(
      {
        ...DEFAULT_MUSIC_VISUAL_SCENE,
        shaderId: 'golden-dusk',
        intensity: 1.3,
        palette: { bg: '#201824', c1: '#7e5548', c2: '#f4b96b', c3: '#3c2a3a', accent: '#fde68a' },
      },
      { bass: 0.85, mid: 0.88, high: 0.76, beat: 0.92 }
    );
    const flashMid = computeTextLegibilityProtection(
      { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'neon-stage', intensity: 1.2 },
      { bass: 0.75, mid: 0.78, high: 0.72, beat: 0.85 },
      { fromScene: DEFAULT_MUSIC_VISUAL_SCENE, progress: 0.5, style: 'beat-flash' }
    );

    expect(brightPeak.titleScrimAlpha).toBeGreaterThan(calmDark.titleScrimAlpha);
    expect(brightPeak.lyricScrimAlpha).toBeGreaterThan(calmDark.lyricScrimAlpha);
    expect(brightPeak.strokeAlpha).toBeGreaterThan(calmDark.strokeAlpha);
    expect(flashMid.lyricScrimAlpha).toBeGreaterThan(calmDark.lyricScrimAlpha + 0.18);
    expect(flashMid.titleScrimAlpha).toBeLessThanOrEqual(0.68);
    expect(flashMid.lyricScrimAlpha).toBeLessThanOrEqual(0.74);
  });

  it('歌词字号缩放倍率在缺失、非有限数及越界输入下安全规整至 [0.7, 1.6]', () => {
    expect(DEFAULT_MUSIC_VISUAL_SCENE.lyricScale).toBe(1);
    expect(resolveLyricScale(undefined)).toBe(1);
    expect(resolveLyricScale(Number.NaN)).toBe(1);
    expect(resolveLyricScale(0.2)).toBe(0.7);
    expect(resolveLyricScale(1.35)).toBe(1.35);
    expect(resolveLyricScale(2.8)).toBe(1.6);
  });
});

describe('原生整曲分镜时间轴', () => {
  const parts = [
    { id: 'intro', kind: 'intro' as const, label: '前奏', startSec: 0, endSec: 4, avgEnergy: 0.3, peakBass: 0.4 },
    { id: 'chorus', kind: 'chorus' as const, label: '副歌', startSec: 4, endSec: 8, avgEnergy: 0.8, peakBass: 0.9 },
  ];
  const makeImage = (assetId: string, fileName: string) => ({
    assetId,
    fileName,
    width: 1920,
    height: 1080,
    fitMode: 'cover' as const,
    zoom: 1,
    focalX: 0.5,
    focalY: 0.5,
    dim: 0.2,
    blur: 0,
    drift: 0.1,
    beatZoom: 0.1,
    panParallax: 0.1,
    attribution: { source: 'local' as const, title: fileName },
  });

  it('离线原图仅调整镜头，多图转场使用两份元数据并保留署名', () => {
    const imageA = makeImage('image-first', 'first.png');
    const imageB = makeImage('image-second', 'second.png');
    const base = { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'image-backdrop' as const, backgroundImage: imageA };
    const plan = buildRuleBasedStoryboard(base, parts);
    const offline = { ...base, storyboard: plan };
    expect(plan.mode).toBe('image-cinema');
    expect(evaluateStoryboardAtTime(offline, 1).activeScene.backgroundImage).toMatchObject({
      assetId: imageA.assetId,
      fitMode: 'contain',
    });
    expect(evaluateStoryboardAtTime(offline, 6).activeScene.backgroundImage).toMatchObject({
      assetId: imageA.assetId,
      zoom: 1.25,
    });
    const edited = {
      ...base,
      storyboard: {
        ...plan,
        imageAssets: [imageA, imageB],
        sections: plan.sections.map((section) =>
          section.kind === 'chorus'
            ? {
                ...section,
                scenePatch: { ...section.scenePatch, backgroundImagePatch: { assetId: imageB.assetId, focalX: 0.8 } },
              }
            : section
        ),
      },
    };
    const frame = evaluateStoryboardAtTime(edited, 4.2);
    expect(frame.activeScene.backgroundImage).toMatchObject({
      assetId: imageB.assetId,
      focalX: 0.8,
      attribution: imageB.attribution,
    });
    expect(frame.transition?.fromScene.backgroundImage?.assetId).toBe(imageA.assetId);
    expect(evaluateStoryboardAtTime(edited, 4.2)).toEqual(frame);
  });

  it('自定义分镜切换两套源码，同时保留离线自定义基准和缺失键回退', () => {
    const base = { ...DEFAULT_MUSIC_VISUAL_SCENE, shaderId: 'custom' as const, customFragmentShader: '基准源码' };
    const baseline = buildRuleBasedStoryboard(base, parts);
    expect(evaluateStoryboardAtTime({ ...base, storyboard: baseline }, 5).activeScene.customFragmentShader).toBe(
      '基准源码'
    );
    const scene = {
      ...base,
      storyboard: {
        ...baseline,
        customShaders: { main: '主歌源码', chorus: '高潮源码' },
        sections: baseline.sections.map((section, index) => ({
          ...section,
          scenePatch: { ...section.scenePatch, customShaderKey: index ? 'chorus' : 'main' },
        })),
      },
    };
    const frame = evaluateStoryboardAtTime(scene, 4.15);
    expect(frame.activeScene.customFragmentShader).toBe('高潮源码');
    expect(frame.transition?.fromScene.customFragmentShader).toBe('主歌源码');
    const fallback = { ...scene, storyboard: { ...scene.storyboard, customShaders: { main: '主歌源码' } } };
    expect(evaluateStoryboardAtTime(fallback, 5).activeScene.customFragmentShader).toBe('基准源码');
  });
});
