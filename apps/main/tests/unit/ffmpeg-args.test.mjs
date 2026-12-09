import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  buildFfmpegExportArgs,
  buildVideoEncoderArgs,
  getVideoEncoderInfo,
  isAllowedExportAudioExtension,
  resolveUnpackedFfmpegPath,
  resolveVideoBitrateProfile,
  resolveVideoQualityFlags,
  sanitizeExportFileName,
} = require('../../dist/core/ffmpeg-args.js');

describe('主进程 FFmpeg 导出参数与路径解析（ffmpeg-args）', () => {
  it('打包态将 app.asar 内 ffmpeg-static 路径改写为 app.asar.unpacked，开发态保持原路径', () => {
    const winAsar = 'C:\\Apps\\PrismReel\\resources\\app.asar\\node_modules\\ffmpeg-static\\ffmpeg.exe';
    assert.equal(
      resolveUnpackedFfmpegPath(winAsar, true),
      'C:\\Apps\\PrismReel\\resources\\app.asar.unpacked\\node_modules\\ffmpeg-static\\ffmpeg.exe'
    );
    assert.equal(resolveUnpackedFfmpegPath(winAsar, false), winAsar);

    const posixAsar = '/Applications/PrismReel.app/Contents/Resources/app.asar/node_modules/ffmpeg-static/ffmpeg';
    assert.equal(
      resolveUnpackedFfmpegPath(posixAsar, true),
      '/Applications/PrismReel.app/Contents/Resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg'
    );
    assert.equal(resolveUnpackedFfmpegPath('', true), null);
  });

  it('清洗导出建议文件名中的非法字符并补齐 .mp4 后缀', () => {
    assert.equal(sanitizeExportFileName('午夜/樱花:光雨*?.mp4'), '午夜 樱花 光雨.mp4');
    assert.equal(sanitizeExportFileName('   '), 'PrismReel-MusicVisual.mp4');
    assert.equal(sanitizeExportFileName('海浪回声-8D'), '海浪回声-8D.mp4');
  });

  it('严格校验导出音频源白名单扩展名', () => {
    assert.equal(isAllowedExportAudioExtension('C:\\music\\demo.mp3'), true);
    assert.equal(isAllowedExportAudioExtension('C:\\music\\demo.WAV'), true);
    assert.equal(isAllowedExportAudioExtension('C:\\music\\demo.flac'), true);
    assert.equal(isAllowedExportAudioExtension('C:\\music\\secret.txt'), false);
    assert.equal(isAllowedExportAudioExtension('C:\\music\\run.exe'), false);
  });

  it('构建无音轨纯视觉与预渲染 8D WAV 混流 FFmpeg 命令行参数', () => {
    const silentArgs = buildFfmpegExportArgs({
      width: 1921,
      height: 1081,
      fps: 60,
      quality: 'high',
      outputPath: 'D:\\out\\silent.mp4',
      audioMode: 'none',
    });
    assert.ok(silentArgs.includes('1920x1080'), '宽高应向下取偶以兼容 yuv420p');
    assert.ok(silentArgs.includes('-an'));
    assert.ok(silentArgs.includes('yuv420p'));
    assert.ok(silentArgs.includes('+faststart'));
    assert.equal(silentArgs.at(-1), 'D:\\out\\silent.mp4');

    const wavMuxArgs = buildFfmpegExportArgs({
      width: 1080,
      height: 1920,
      fps: 30,
      quality: 'master',
      outputPath: 'D:\\out\\portrait.mp4',
      audioMode: 'rendered-wav',
      audioInputPath: 'C:\\tmp\\8d.wav',
    });
    assert.ok(wavMuxArgs.includes('1080x1920'));
    assert.ok(wavMuxArgs.includes('C:\\tmp\\8d.wav'));
    assert.ok(wavMuxArgs.includes('aac'));
    assert.ok(wavMuxArgs.includes('-shortest'));
    assert.ok(wavMuxArgs.includes('16'));
    assert.ok(wavMuxArgs.includes('-maxrate') && wavMuxArgs.includes('20000k'));
    assert.ok(wavMuxArgs.includes('-g') && wavMuxArgs.includes('60'));
    assert.ok(!wavMuxArgs.includes('-an'));
  });

  it('构建 source-file 兜底模式的裁剪、8D 环绕滤镜与首尾淡入淡出参数', () => {
    const args = buildFfmpegExportArgs({
      width: 1280,
      height: 720,
      fps: 30,
      quality: 'standard',
      outputPath: 'D:\\out\\fallback.mp4',
      audioMode: 'source-file',
      audioInputPath: 'D:\\music\\track.mp3',
      trimStartSec: 12.5,
      clipDurationSec: 15,
      fadeInSec: 2,
      fadeOutSec: 2,
      enable8D: true,
      panSpeedHz: 0.16,
    });
    const ssIdx = args.indexOf('-ss');
    const audioInputIdx = args.indexOf('D:\\music\\track.mp3');
    assert.ok(ssIdx > 0 && ssIdx < audioInputIdx, '-ss 应位于音频输入 -i 之前以实现快速定位');
    const afIdx = args.indexOf('-af');
    assert.ok(afIdx > 0);
    const filterChain = args[afIdx + 1];
    assert.ok(filterChain.includes('apulsator=mode=sine:hz=0.160'));
    assert.ok(filterChain.includes('afade=t=in:st=0:d=2.000'));
    assert.ok(filterChain.includes('afade=t=out:st=13.000:d=2.000'));
    assert.deepEqual(resolveVideoQualityFlags('standard'), { preset: 'superfast', crf: '22' });
    assert.deepEqual(resolveVideoQualityFlags('high'), { preset: 'veryfast', crf: '19' });
    assert.deepEqual(resolveVideoQualityFlags('master'), { preset: 'medium', crf: '16' });
    assert.deepEqual(resolveVideoBitrateProfile('high', 30), {
      targetKbps: 8000,
      maxKbps: 12000,
      bufKbps: 16000,
      gopFrames: 60,
    });
    assert.deepEqual(resolveVideoBitrateProfile('high', 60), {
      targetKbps: 11000,
      maxKbps: 16000,
      bufKbps: 22000,
      gopFrames: 120,
    });
    assert.deepEqual(resolveVideoBitrateProfile('standard', 30), {
      targetKbps: 4500,
      maxKbps: 6500,
      bufKbps: 9000,
      gopFrames: 60,
    });
    assert.deepEqual(resolveVideoBitrateProfile('master', 60), {
      targetKbps: 18000,
      maxKbps: 26000,
      bufKbps: 36000,
      gopFrames: 120,
    });
  });

  it('支持 GPU 直出 yuv420p 输入管道与多厂商 GPU 硬件 H.264 编码器参数构造', () => {
    const amfArgs = buildFfmpegExportArgs({
      width: 1920,
      height: 1080,
      fps: 30,
      quality: 'high',
      pixelFormat: 'yuv420p',
      videoEncoder: 'h264_amf',
      outputPath: 'D:\\out\\gpu-amf.mp4',
      audioMode: 'none',
    });
    const pixIdx = amfArgs.indexOf('-pixel_format');
    assert.equal(amfArgs[pixIdx + 1], 'yuv420p');
    assert.ok(amfArgs.includes('h264_amf'));
    assert.ok(amfArgs.includes('-rc') && amfArgs.includes('vbr_peak'));
    assert.ok(amfArgs.includes('-b:v') && amfArgs.includes('8000k'));
    assert.ok(amfArgs.includes('-maxrate') && amfArgs.includes('12000k'));
    assert.ok(amfArgs.includes('-bufsize') && amfArgs.includes('16000k'));
    assert.ok(amfArgs.includes('-g') && amfArgs.includes('60'));
    assert.equal(getVideoEncoderInfo('h264_amf').isHardware, true);
    assert.equal(getVideoEncoderInfo('libx264').isHardware, false);

    const nvenc60 = buildVideoEncoderArgs('h264_nvenc', 'high', 60);
    assert.ok(nvenc60.includes('h264_nvenc') && nvenc60.includes('16000k') && nvenc60.includes('120'));
    assert.ok(buildVideoEncoderArgs('h264_qsv', 'standard', 30).includes('h264_qsv'));
    assert.ok(buildVideoEncoderArgs('h264_mf', 'master', 30).includes('h264_mf'));
    assert.ok(buildVideoEncoderArgs('h264_videotoolbox', 'high', 30).includes('h264_videotoolbox'));
  });

  it('构建多声场 source-file 兜底滤镜（Slowed + Reverb、Lo-Fi、重低音）', () => {
    const slowedArgs = buildFfmpegExportArgs({
      width: 1280,
      height: 720,
      fps: 30,
      quality: 'high',
      outputPath: 'D:\\out\\slowed.mp4',
      audioMode: 'source-file',
      audioInputPath: 'D:\\music\\track.mp3',
      clipDurationSec: 10,
      fxPreset: 'slowed-reverb',
      fxIntensity: 0.8,
      playbackRate: 0.85,
      fadeOutSec: 2,
    });
    const slowedAf = slowedArgs[slowedArgs.indexOf('-af') + 1];
    assert.ok(slowedAf.includes('asetrate=37485,aresample=44100'));
    assert.ok(slowedAf.includes('aecho='));
    // 10 / 0.85 = 11.765s，淡出应从 ~9.765s 开始
    assert.ok(slowedAf.includes('afade=t=out:st=9.76'));

    const bassArgs = buildFfmpegExportArgs({
      width: 1280,
      height: 720,
      fps: 30,
      quality: 'high',
      outputPath: 'D:\\out\\bass.mp4',
      audioMode: 'source-file',
      audioInputPath: 'D:\\music\\track.mp3',
      clipDurationSec: 10,
      fxPreset: 'bass-boost',
      fxIntensity: 0.8,
    });
    const bassAf = bassArgs[bassArgs.indexOf('-af') + 1];
    assert.ok(bassAf.includes('bass=g=') && bassAf.includes('alimiter=limit=0.95'));
  });
});
