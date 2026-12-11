import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE, IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type { AgentClientMessage, AgentServerMessage } from '@prism-reel/shared';

import { ensureAgentPort, runAgentMusicRequest } from '@/utils/modules/agent-client';

const payload: Extract<AgentClientMessage, { type: 'music-direct' }> = {
  type: 'music-direct',
  requestId: 'request',
  prompt: '调整画幅',
  modelId: null,
  currentScene: DEFAULT_MUSIC_VISUAL_SCENE,
  history: [],
  audioContext: { trackTitle: '', artist: '', durationSec: 0, bpm: 120, enable8D: false },
};
const aborted = { aborted: true, replyText: '', patch: null, modelName: '' };
let closePort: (() => void) | undefined;

/**
 * 手动控制预加载端口交接时机与回包，覆盖 Worker 完全失联和已取消请求的迟到数据。
 */
const setupPort = () => {
  const connect = rs.fn().mockResolvedValue(undefined);
  const host = Object.assign(new EventTarget(), { electronAPI: { agent: { connect } } });
  rs.stubGlobal('window', host);
  const postMessage = rs.fn<(message: AgentClientMessage) => void>();
  const port = Object.assign(new EventTarget(), {
    start: () => undefined,
    close: () => undefined,
    postMessage,
    onmessage: null as ((event: { data: AgentServerMessage }) => void) | null,
    onmessageerror: null as (() => void) | null,
  });
  closePort = () => port.dispatchEvent(new Event('close'));
  const attach = async () => {
    host.dispatchEvent(
      Object.assign(new Event('message'), {
        source: host,
        data: { tag: PORT_BRIDGE_TAG, channel: IPC_CHANNELS.AGENT_PORT },
        ports: [port],
      })
    );
    await ensureAgentPort();
    await Promise.resolve();
  };
  const reply = (data: AgentServerMessage) => port.onmessage?.({ data });
  return { attach, reply, postMessage, connect, port };
};

afterEach(() => {
  closePort?.();
  closePort = undefined;
  rs.unstubAllGlobals();
  rs.useRealTimers();
});

describe('导演流式请求生命周期', () => {
  it('预先取消跳过连接，等待端口时取消能立即结算且不会影响共享连接的其他请求', async () => {
    const f = setupPort();
    const stopped = new AbortController();
    stopped.abort();
    await expect(runAgentMusicRequest(payload, { signal: stopped.signal })).resolves.toEqual(aborted);
    expect(f.connect).not.toHaveBeenCalled();
    const control = new AbortController();
    const first = runAgentMusicRequest(payload, { signal: control.signal });
    const second = runAgentMusicRequest({ ...payload, requestId: 'next' });
    control.abort();
    await expect(first).resolves.toEqual(aborted);
    await f.attach();
    expect(f.postMessage.mock.calls.map(([message]) => message.type)).toEqual(['music-direct']);
    f.reply({ type: 'done', requestId: 'next' });
    expect((await second).aborted).toBe(false);
  });

  it('发出请求后取消仅通知一次，中途已收到的结果和后续分片均不再交付', async () => {
    const f = setupPort();
    const control = new AbortController();
    const onTextDelta = rs.fn();
    const call = runAgentMusicRequest(payload, { signal: control.signal, onTextDelta });
    await f.attach();
    f.reply({
      type: 'music-result',
      requestId: payload.requestId,
      replyText: '部分结果',
      patch: null,
      modelName: '测试',
      actions: [],
    });
    control.abort();
    control.abort();
    await expect(call).resolves.toEqual(aborted);
    expect(f.postMessage.mock.calls.map(([message]) => message.type)).toEqual(['music-direct', 'cancel']);
    f.reply({ type: 'text-delta', requestId: payload.requestId, chunk: '迟到' });
    expect(onTextDelta).not.toHaveBeenCalled();
    const next = runAgentMusicRequest(payload);
    await ensureAgentPort();
    f.reply({ type: 'done', requestId: payload.requestId });
    expect((await next).aborted).toBe(false);
  });

  it('正常结束、Worker 报错和发送异常都释放 abort 监听与等待定时器', async () => {
    rs.useFakeTimers();
    const f = setupPort();
    for (const end of ['done', 'error', 'post-error']) {
      const control = new AbortController();
      const remove = rs.spyOn(control.signal, 'removeEventListener');
      if (end === 'post-error')
        f.postMessage.mockImplementationOnce(() => {
          throw new Error('发送失败');
        });
      const call = runAgentMusicRequest(payload, { signal: control.signal });
      if (end === 'done') {
        await f.attach();
        f.reply({ type: 'done', requestId: payload.requestId });
        expect((await call).aborted).toBe(false);
      } else {
        await ensureAgentPort();
        if (end === 'error')
          f.reply({ type: 'error', requestId: payload.requestId, message: '模型错误', code: 'UNKNOWN' });
        await expect(call).rejects.toThrow(end === 'error' ? '模型错误' : '发送失败');
      }
      expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
      control.abort();
      expect(rs.getTimerCount()).toBe(0);
    }
    expect(f.postMessage.mock.calls.map(([message]) => message.type)).not.toContain('cancel');
  });

  it('端口传输失败时清理请求并报告连接错误', async () => {
    rs.useFakeTimers();
    const f = setupPort();
    const call = runAgentMusicRequest(payload);
    await f.attach();
    f.port.onmessageerror?.();
    await expect(call).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(rs.getTimerCount()).toBe(0);
  });
});
