import { afterEach, expect, it, rs } from '@rstest/core';
import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type { ExportRendererMessage } from '@prism-reel/shared';

import { ExportCanceledError, runMp4Export } from '@/utils/modules/mp4-export';

/**
 * 通过真实 MessageChannel 模拟渲染端与编码进程的通道，测试控制 ACK 的发放时机。
 *
 * @returns 编码端口、取消桩与逐条等待消息的入口。
 */
const createHost = () => {
  const { port1, port2 } = new MessageChannel();
  const cancel = rs.fn().mockResolvedValue(undefined);
  const windows = new EventTarget();
  rs.stubGlobal(
    'window',
    Object.assign(windows, {
      electronAPI: {
        export: {
          start: async () => {
            windows.dispatchEvent(
              Object.assign(new Event('message'), {
                source: windows,
                data: { tag: PORT_BRIDGE_TAG, channel: IPC_CHANNELS.EXPORT_PORT },
                ports: [port1],
              })
            );
            port2.postMessage({ type: 'ready', initialCredits: 1 });
            return { ok: true };
          },
          cancel,
        },
      },
    })
  );

  const queue: ExportRendererMessage[] = [];
  port2.onmessage = ({ data }) => queue.push(data);
  const next = async (type: ExportRendererMessage['type']) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const found = queue.find((message) => message.type === type);
      if (found) {
        queue.splice(queue.indexOf(found), 1);
        return found;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`编码端未收到 ${type}。`);
  };
  return {
    port: port2,
    cancel,
    next,
    close: () => {
      port1.close();
      port2.close();
    },
  };
};

afterEach(() => {
  rs.unstubAllGlobals();
});

it('等待 ACK 后才生产下一帧，并将结束回执转成导出结果', async () => {
  const host = createHost();
  const produceFrame = rs.fn(async () => new ArrayBuffer(16));
  try {
    const task = runMp4Export({ start: { width: 2, height: 2, fps: 2, durationSec: 1 }, produceFrame });
    expect(await host.next('frame')).toMatchObject({ seq: 0 });
    expect(produceFrame).toHaveBeenCalledTimes(1);
    host.port.postMessage({ type: 'ack', encodedFrames: 1 });
    expect(await host.next('frame')).toMatchObject({ seq: 1 });
    expect(produceFrame).toHaveBeenNthCalledWith(2, 1, 0.5);
    await host.next('finish');
    host.port.postMessage({ type: 'done', outputPath: 'demo.mp4', durationMs: 1000, fileSizeBytes: 32 });
    await expect(task.promise).resolves.toMatchObject({ outputPath: 'demo.mp4', totalFrames: 2 });
  } finally {
    host.close();
  }
});

it('等待信用额度时可以取消，且不生产额外帧', async () => {
  const host = createHost();
  const produceFrame = rs.fn(async () => new ArrayBuffer(16));
  try {
    const task = runMp4Export({ start: { width: 2, height: 2, fps: 2, durationSec: 1 }, produceFrame });
    await host.next('frame');
    const rejection = expect(task.promise).rejects.toBeInstanceOf(ExportCanceledError);
    await task.cancel();
    await rejection;
    expect(host.cancel).toHaveBeenCalledTimes(1);
    expect(produceFrame).toHaveBeenCalledTimes(1);
  } finally {
    host.close();
  }
});

it('在最后一帧让出事件循环时取消，不再发送封装指令', async () => {
  const host = createHost();
  let resumeYield: (() => void) | undefined;
  class ControlledYielder {
    port1 = { onmessage: null as (() => void) | null, close: () => undefined };
    port2 = {
      postMessage: () => {
        resumeYield = () => this.port1.onmessage?.();
      },
      close: () => undefined,
    };
  }
  rs.stubGlobal('MessageChannel', ControlledYielder);

  try {
    const task = runMp4Export({
      start: { width: 2, height: 2, fps: 2, durationSec: 1 },
      produceFrame: async () => new ArrayBuffer(16),
    });
    await host.next('frame');
    host.port.postMessage({ type: 'ack', encodedFrames: 1 });
    expect(await host.next('frame')).toMatchObject({ seq: 1 });
    expect(resumeYield).toBeTypeOf('function');

    const rejection = expect(task.promise).rejects.toBeInstanceOf(ExportCanceledError);
    await task.cancel();
    resumeYield?.();
    await rejection;
    await expect(host.next('finish')).rejects.toThrow('编码端未收到 finish');
  } finally {
    host.close();
  }
});
