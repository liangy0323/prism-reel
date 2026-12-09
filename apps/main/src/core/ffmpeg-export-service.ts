import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import type { Writable } from 'node:stream';
import { app, dialog, MessageChannelMain, shell } from 'electron';
import type { BrowserWindow, MessagePortMain } from 'electron';
import ffmpegStatic from 'ffmpeg-static';
import { IPC_CHANNELS } from '@prism-reel/shared';
import type {
  ExportAudioSourceMode,
  ExportCapabilities,
  ExportMainMessage,
  ExportPickSavePathOptions,
  ExportPickSavePathResult,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportStartOptions,
  ExportStartResult,
  ExportVideoEncoderInfo,
  ExportVideoEncoderKind,
} from '@prism-reel/shared';

import {
  buildFfmpegExportArgs,
  buildVideoEncoderArgs,
  getVideoEncoderInfo,
  isAllowedExportAudioExtension,
  resolveUnpackedFfmpegPath,
  sanitizeExportFileName,
} from './ffmpeg-args';

/**
 * 默认背压信用窗口大小（YUV420p 1080p 下 6 帧仅占 ~18.6MB，兼顾高吞吐流水线与低内存）
 */
const EXPORT_CREDIT_WINDOW = 6;

/**
 * 单个预渲染 WAV 字节流上限（160 MB），防止异常超大输入撑爆内存
 */
const MAX_RENDERED_WAV_BYTES = 160 * 1024 * 1024;

interface QueuedFrame {
  seq: number;
  chunk: Buffer;
}

interface ActiveExportSession {
  readonly outputPath: string;
  readonly tempAudioPath: string | null;
  readonly startedAt: number;
  readonly child: ChildProcess;
  readonly port: MessagePortMain;
  readonly expectedFrameBytes: number;
  readonly queue: QueuedFrame[];
  encodedFrames: number;
  draining: boolean;
  finishRequested: boolean;
  settled: boolean;
  canceled: boolean;
  stderrTail: string;
  cancel: (reason?: string) => Promise<void>;
}

let activeSession: ActiveExportSession | null = null;
let lastExportedFilePath: string | null = null;
let cachedCapabilities: ExportCapabilities | null = null;
let capabilitiesProbePromise: Promise<ExportCapabilities> | null = null;

/**
 * 获取当前操作系统优先探测的 GPU 硬件编码器候选顺序
 */
const getHardwareEncoderCandidatesForPlatform = (): ExportVideoEncoderKind[] => {
  if (process.platform === 'win32') {
    return ['h264_nvenc', 'h264_amf', 'h264_qsv', 'h264_mf'];
  }
  if (process.platform === 'darwin') {
    return ['h264_videotoolbox'];
  }
  return ['h264_nvenc'];
};

/**
 * 对单个候选硬件编码器执行轻量化真机编码探测（4 帧 640×360 yuv420p → null，复用正式导出同款参数）
 */
const probeSingleEncoder = (ffmpegPath: string, encoder: ExportVideoEncoderKind): Promise<boolean> => {
  return new Promise<boolean>((resolve) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=640x360:r=30:d=0.15',
      '-frames:v',
      '4',
      ...buildVideoEncoderArgs(encoder, 'high'),
      '-f',
      'null',
      '-',
    ];

    let settled = false;
    const child = spawn(ffmpegPath, args, {
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // 忽略已退出异常。
        }
        resolve(false);
      }
    }, 3_500);

    child.once('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    });

    child.once('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(code === 0);
      }
    });
  });
};

/**
 * 探测并缓存本机可用的 FFmpeg GPU 硬件 H.264 编码器（单次并发去重，失败安全回退 CPU x264）
 */
export const getExportCapabilities = async (): Promise<ExportCapabilities> => {
  if (cachedCapabilities) {
    return cachedCapabilities;
  }
  if (capabilitiesProbePromise) {
    return capabilitiesProbePromise;
  }

  capabilitiesProbePromise = (async (): Promise<ExportCapabilities> => {
    const cpuFallback = getVideoEncoderInfo('libx264');
    const ffmpegPath = resolveFfmpegBinaryPath();
    if (!ffmpegPath) {
      return { preferredEncoder: cpuFallback, availableHardwareEncoders: [] };
    }

    const candidates = getHardwareEncoderCandidatesForPlatform();
    const available: ExportVideoEncoderInfo[] = [];

    for (const candidate of candidates) {
      const ok = await probeSingleEncoder(ffmpegPath, candidate);
      if (ok) {
        available.push(getVideoEncoderInfo(candidate));
        // 命中第一档原生专有硬件编码器（NVENC/AMF/QSV/VideoToolbox）即可短路返回，缩短探测耗时
        if (candidate !== 'h264_mf') {
          break;
        }
      }
    }

    const result: ExportCapabilities = {
      preferredEncoder: available[0] ?? cpuFallback,
      availableHardwareEncoders: available,
    };
    cachedCapabilities = result;
    return result;
  })().finally(() => {
    capabilitiesProbePromise = null;
  });

  return capabilitiesProbePromise;
};

/**
 * 解析当前平台可用的本地 FFmpeg 二进制路径（支持环境变量覆盖与 asarUnpack 路径替换）
 */
const resolveFfmpegBinaryPath = (): string | null => {
  const envOverride = process.env.PRISM_REEL_FFMPEG_PATH?.trim();
  if (envOverride && existsSync(envOverride)) {
    return envOverride;
  }

  const staticPath = resolveUnpackedFfmpegPath(ffmpegStatic, app.isPackaged);
  if (staticPath && existsSync(staticPath)) {
    return staticPath;
  }

  return null;
};

/**
 * 将单帧原始 RGBA 缓冲区写入 FFmpeg stdin，并在内核管道满时严格等待 drain 事件（零内存堆积）
 */
const writeChunkWithBackpressure = (stdin: Writable, chunk: Buffer): Promise<void> => {
  if (stdin.destroyed || stdin.writableEnded) {
    return Promise.reject(new Error('FFmpeg 帧输入管道已关闭。'));
  }

  const accepted = stdin.write(chunk);
  if (accepted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      stdin.off('drain', onDrain);
      stdin.off('error', onError);
      stdin.off('close', onClose);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onClose = (): void => {
      cleanup();
      reject(new Error('FFmpeg 输入管道在写入完成前关闭。'));
    };

    stdin.once('drain', onDrain);
    stdin.once('error', onError);
    stdin.once('close', onClose);
  });
};

/**
 * 安全向渲染端导出端口发送一条控制/背压消息
 */
const safePostPortMessage = (port: MessagePortMain, message: ExportMainMessage): void => {
  try {
    port.postMessage(message);
  } catch {
    // 窗口或端口已关闭时忽略发送异常。
  }
};

/**
 * 清理导出产生的临时 WAV 文件（以及取消/失败时残留的半成品 MP4）
 */
const cleanupExportFiles = async (tempAudioPath: string | null, partialOutputPath: string | null): Promise<void> => {
  if (tempAudioPath) {
    await rm(tempAudioPath, { force: true, maxRetries: 6, retryDelay: 120 }).catch(() => undefined);
  }
  if (partialOutputPath) {
    await rm(partialOutputPath, { force: true, maxRetries: 6, retryDelay: 120 }).catch(() => undefined);
  }
};

/**
 * 弹出系统保存对话框供用户挑选 MP4 输出位置
 */
export const pickExportSavePath = async (
  win: BrowserWindow,
  options?: ExportPickSavePathOptions
): Promise<ExportPickSavePathResult> => {
  const safeName = sanitizeExportFileName(options?.suggestedFileName);
  let defaultDir: string;
  try {
    defaultDir = app.getPath('videos');
  } catch {
    defaultDir = app.getPath('desktop');
  }

  const result = await dialog.showSaveDialog(win, {
    title: '导出高清 MP4 成片',
    defaultPath: join(defaultDir, safeName),
    filters: [{ name: 'MP4 视频 (*.mp4)', extensions: ['mp4'] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  const filePath = result.filePath.toLowerCase().endsWith('.mp4') ? result.filePath : `${result.filePath}.mp4`;
  return {
    canceled: false,
    filePath,
  };
};

/**
 * 仅允许在系统文件管理器中定位本应用最近导出的 MP4 成片路径（防任意路径滥用）
 */
export const revealExportedFile = (targetPath: string): boolean => {
  if (!targetPath || !lastExportedFilePath) {
    return false;
  }
  if (normalize(targetPath) !== normalize(lastExportedFilePath)) {
    return false;
  }
  if (!existsSync(lastExportedFilePath)) {
    return false;
  }
  shell.showItemInFolder(lastExportedFilePath);
  return true;
};

/**
 * 取消当前正在进行的视频导出会话并干净回收 FFmpeg 子进程与临时文件
 */
export const cancelActiveExport = async (): Promise<void> => {
  if (!activeSession) {
    return;
  }
  await activeSession.cancel();
};

/**
 * 应用退出前同步终止可能仍在运行的 FFmpeg 子进程
 */
export const disposeActiveExport = (): void => {
  if (!activeSession) {
    return;
  }
  const session = activeSession;
  activeSession = null;
  session.canceled = true;
  session.settled = true;
  session.queue.length = 0;
  try {
    session.port.close();
  } catch {
    // 忽略端口重复关闭。
  }
  try {
    session.child.stdin?.destroy();
    session.child.kill('SIGKILL');
  } catch {
    // 忽略进程已退出异常。
  }
  void cleanupExportFiles(session.tempAudioPath, session.outputPath);
};

/**
 * 启动一次本地 FFmpeg 零拷贝背压 MP4 导出会话，并通过 `EXPORT_PORT` 向渲染进程移交直连 MessagePort
 */
export const startExportSession = async (
  win: BrowserWindow,
  options: ExportStartOptions
): Promise<ExportStartResult> => {
  if (activeSession && !activeSession.settled) {
    return {
      ok: false,
      reason: '当前已有视频正在导出，请等待完成或先取消后再开始新任务。',
    };
  }

  const ffmpegPath = resolveFfmpegBinaryPath();
  if (!ffmpegPath) {
    return {
      ok: false,
      reason: '未找到内置 FFmpeg 编码组件，请重新安装依赖或检查运行环境。',
    };
  }

  const rawWidth = Number.isFinite(options.width) ? Math.round(options.width) : 1920;
  const rawHeight = Number.isFinite(options.height) ? Math.round(options.height) : 1080;
  const width = Math.min(3840, Math.max(320, Math.floor(rawWidth / 2) * 2));
  const height = Math.min(3840, Math.max(320, Math.floor(rawHeight / 2) * 2));
  const fps = Math.min(60, Math.max(15, Math.round(Number.isFinite(options.fps) ? options.fps : 60)));
  const quality: ExportQualityPreset =
    options.quality === 'standard' || options.quality === 'master' ? options.quality : 'high';
  const pixelFormat: ExportPixelFormat = options.pixelFormat === 'yuv420p' ? 'yuv420p' : 'rgba';
  const preferHw = options.preferHardwareEncoder !== false;
  const capabilities = preferHw ? await getExportCapabilities() : null;
  const activeEncoder: ExportVideoEncoderInfo =
    preferHw && capabilities?.preferredEncoder.isHardware
      ? capabilities.preferredEncoder
      : getVideoEncoderInfo('libx264');

  let outputPath: string;
  if (options.outputPath?.trim()) {
    const normalizedOut = normalize(options.outputPath.trim());
    if (!isAbsolute(normalizedOut)) {
      return { ok: false, reason: '导出输出路径必须为绝对路径。' };
    }
    outputPath = normalizedOut.toLowerCase().endsWith('.mp4') ? normalizedOut : `${normalizedOut}.mp4`;
  } else {
    let defaultDir: string;
    const envDir = process.env.PRISM_REEL_EXPORT_DIR?.trim();
    if (envDir && isAbsolute(envDir)) {
      defaultDir = normalize(envDir);
    } else {
      try {
        defaultDir = app.getPath('videos');
      } catch {
        defaultDir = tmpdir();
      }
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const baseName = sanitizeExportFileName(options.suggestedFileName).replace(/\.mp4$/i, '');
    outputPath = join(defaultDir, `${baseName}-${stamp}.mp4`);
  }

  await mkdir(dirname(outputPath), { recursive: true });

  // 处理可选音频混流源（预渲染 8D WAV 写临时文件，或白名单本地原音频直读）
  let audioMode: ExportAudioSourceMode = 'none';
  let audioInputPath: string | undefined;
  let tempAudioPath: string | null = null;

  if (options.audio?.mode === 'rendered-wav' && options.audio.wavBytes) {
    const wavView = options.audio.wavBytes;
    if (wavView.byteLength > 44 && wavView.byteLength <= MAX_RENDERED_WAV_BYTES) {
      tempAudioPath = join(
        tmpdir(),
        `prismreel-export-audio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`
      );
      const wavBuf = Buffer.from(wavView.buffer, wavView.byteOffset, wavView.byteLength);
      await writeFile(tempAudioPath, wavBuf);
      audioMode = 'rendered-wav';
      audioInputPath = tempAudioPath;
    }
  } else if (options.audio?.mode === 'source-file' && options.audio.sourcePath?.trim()) {
    const normalizedAudio = normalize(options.audio.sourcePath.trim());
    if (!isAbsolute(normalizedAudio) || !isAllowedExportAudioExtension(normalizedAudio)) {
      return { ok: false, reason: '音频源路径不合法或不在支持的音频格式白名单中。' };
    }
    if (!existsSync(normalizedAudio)) {
      return { ok: false, reason: '找不到原始本地音频文件，请重新导入音频后再导出。' };
    }
    audioMode = 'source-file';
    audioInputPath = normalizedAudio;
  }

  const ffmpegArgs = buildFfmpegExportArgs({
    width,
    height,
    fps,
    quality,
    pixelFormat,
    videoEncoder: activeEncoder.encoder,
    outputPath,
    audioMode,
    audioInputPath,
    trimStartSec: options.audio?.trimStartSec,
    clipDurationSec: options.audio?.clipDurationSec,
    fadeInSec: options.audio?.fadeInSec,
    fadeOutSec: options.audio?.fadeOutSec,
    enable8D: options.audio?.enable8D,
    panSpeedHz: options.audio?.panSpeedHz,
    fxPreset: options.audio?.fxPreset,
    fxIntensity: options.audio?.fxIntensity,
    playbackRate: options.audio?.playbackRate,
  });

  const child = spawn(ffmpegPath, ffmpegArgs, {
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  });

  if (!child.stdin) {
    child.kill('SIGKILL');
    await cleanupExportFiles(tempAudioPath, null);
    return { ok: false, reason: '无法打开 FFmpeg 标准输入管道。' };
  }

  const { port1, port2 } = new MessageChannelMain();
  const expectedFrameBytes = pixelFormat === 'yuv420p' ? (width * height * 3) / 2 : width * height * 4;

  const session: ActiveExportSession = {
    outputPath,
    tempAudioPath,
    startedAt: Date.now(),
    child,
    port: port1,
    expectedFrameBytes,
    queue: [],
    encodedFrames: 0,
    draining: false,
    finishRequested: false,
    settled: false,
    canceled: false,
    stderrTail: '',
    cancel: async () => {
      if (session.settled) {
        return;
      }
      session.canceled = true;
      session.settled = true;
      session.queue.length = 0;
      if (activeSession === session) {
        activeSession = null;
      }
      try {
        session.child.stdin?.destroy();
        session.child.kill('SIGTERM');
      } catch {
        // 忽略进程已退出异常。
      }
      const killTimer = setTimeout(() => {
        if (session.child.exitCode === null) {
          try {
            session.child.kill('SIGKILL');
          } catch {
            // 忽略已退出异常。
          }
        }
      }, 1_500);
      killTimer.unref();

      try {
        session.port.close();
      } catch {
        // 忽略端口已关闭异常。
      }
      await cleanupExportFiles(session.tempAudioPath, session.outputPath);
    },
  };

  activeSession = session;

  const failSession = (message: string): void => {
    if (session.settled) {
      return;
    }
    session.settled = true;
    session.queue.length = 0;
    if (activeSession === session) {
      activeSession = null;
    }
    safePostPortMessage(session.port, { type: 'error', message });
    try {
      session.child.stdin?.destroy();
      if (session.child.exitCode === null) {
        session.child.kill('SIGKILL');
      }
    } catch {
      // 忽略清理异常。
    }
    try {
      session.port.close();
    } catch {
      // 忽略关闭异常。
    }
    void cleanupExportFiles(session.tempAudioPath, session.outputPath);
  };

  const drainFrameQueue = async (): Promise<void> => {
    if (session.draining || session.settled) {
      return;
    }
    session.draining = true;

    try {
      while (!session.settled && session.queue.length > 0) {
        const next = session.queue.shift()!;
        await writeChunkWithBackpressure(child.stdin!, next.chunk);
        if (session.settled) {
          return;
        }
        session.encodedFrames += 1;
        safePostPortMessage(session.port, {
          type: 'ack',
          seq: next.seq,
          encodedFrames: session.encodedFrames,
        });
      }

      if (!session.settled && session.finishRequested && session.queue.length === 0) {
        safePostPortMessage(session.port, { type: 'finalizing' });
        if (!child.stdin!.writableEnded) {
          child.stdin!.end();
        }
      }
    } catch (error) {
      const detail = session.stderrTail.trim() || (error instanceof Error ? error.message : '写入视频帧管道失败。');
      failSession(`FFmpeg 帧编码异常：${detail}`);
    } finally {
      session.draining = false;
    }
  };

  child.stderr?.on('data', (chunk: Buffer) => {
    session.stderrTail = (session.stderrTail + chunk.toString('utf8')).slice(-4_096);
  });

  child.stdin.on('error', (error: NodeJS.ErrnoException) => {
    if (session.settled || session.canceled) {
      return;
    }
    // 忽略正常收尾阶段可能出现的 EPIPE，等待 child close 统一判定退出码。
    if (error.code === 'EPIPE' && session.finishRequested) {
      return;
    }
    failSession(`FFmpeg 管道写入错误：${error.message}`);
  });

  child.on('error', (error) => {
    failSession(`启动 FFmpeg 子进程失败：${error.message}`);
  });

  child.on('close', (code) => {
    if (session.settled) {
      return;
    }
    session.settled = true;
    if (activeSession === session) {
      activeSession = null;
    }

    if (session.canceled) {
      void cleanupExportFiles(session.tempAudioPath, session.outputPath);
      try {
        session.port.close();
      } catch {
        // 忽略关闭异常。
      }
      return;
    }

    if (code !== 0) {
      const detail = session.stderrTail.trim() || `退出码 ${String(code)}`;
      safePostPortMessage(session.port, {
        type: 'error',
        message: `FFmpeg 导出失败：${detail}`,
      });
      void cleanupExportFiles(session.tempAudioPath, session.outputPath);
      try {
        session.port.close();
      } catch {
        // 忽略关闭异常。
      }
      return;
    }

    void (async () => {
      let fileSizeBytes: number;
      try {
        const info = await stat(session.outputPath);
        fileSizeBytes = info.size;
      } catch {
        fileSizeBytes = 0;
      }
      lastExportedFilePath = session.outputPath;
      safePostPortMessage(session.port, {
        type: 'done',
        outputPath: session.outputPath,
        durationMs: Math.max(1, Date.now() - session.startedAt),
        fileSizeBytes,
      });
      await cleanupExportFiles(session.tempAudioPath, null);
      try {
        session.port.close();
      } catch {
        // 忽略关闭异常。
      }
    })();
  });

  port1.on('message', (event) => {
    if (session.settled) {
      return;
    }
    const msg = event.data as ExportRendererMessage | undefined;
    if (!msg || typeof msg !== 'object') {
      failSession('导出通道收到无效空消息，请检查二进制帧传输格式。');
      return;
    }

    if (msg.type === 'cancel') {
      void session.cancel();
      return;
    }

    if (msg.type === 'finish') {
      session.finishRequested = true;
      void drainFrameQueue();
      return;
    }

    if (msg.type === 'frame') {
      const raw = msg.buffer;
      let chunk: Buffer;
      if (raw instanceof ArrayBuffer) {
        chunk = Buffer.from(raw);
      } else if (ArrayBuffer.isView(raw)) {
        const view = raw as ArrayBufferView;
        chunk = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
      } else {
        failSession('收到无效的视频帧缓冲区载荷。');
        return;
      }

      if (chunk.byteLength !== session.expectedFrameBytes) {
        failSession(`视频帧像素字节数不匹配：期望 ${session.expectedFrameBytes} 字节，实际 ${chunk.byteLength} 字节。`);
        return;
      }

      session.queue.push({ seq: msg.seq, chunk });
      void drainFrameQueue();
    }
  });

  win.webContents.once('destroyed', () => {
    if (activeSession === session) {
      void session.cancel();
    }
  });

  port1.start();
  win.webContents.postMessage(IPC_CHANNELS.EXPORT_PORT, null, [port2]);
  safePostPortMessage(port1, {
    type: 'ready',
    initialCredits: EXPORT_CREDIT_WINDOW,
  });

  return {
    ok: true,
    outputPath,
    encoder: activeEncoder,
  };
};
