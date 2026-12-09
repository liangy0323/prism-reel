import type { ResolvedModelCredentials } from '@/types';

import type { LlmChatMessage } from './director-prompt';

/**
 * 流式模型调用错误码，便于渲染端识别鉴权失败与网络超时
 */
export type LlmStreamErrorCode = 'AUTH_ERROR' | 'NETWORK_ERROR' | 'ABORTED' | 'UNKNOWN';

/**
 * 带结构化错误码的 LLM 调用异常
 */
export class LlmStreamError extends Error {
  public readonly code: LlmStreamErrorCode;

  public constructor(message: string, code: LlmStreamErrorCode) {
    super(message);
    this.name = 'LlmStreamError';
    this.code = code;
  }
}

/**
 * 流式生成回调集
 */
export interface LlmStreamCallbacks {
  /**
   * 收到正文增量分片
   */
  onTextDelta: (chunk: string) => void;

  /**
   * 收到推理思考链增量分片（适配 DeepSeek Reasoner / Claude Thinking）
   */
  onReasoningDelta?: (chunk: string) => void;
}

/**
 * 消费标准 Server-Sent Events（SSE）字节流，逐条回调每个 `data:` 载荷
 */
const consumeSseStream = async (
  body: ReadableStream<Uint8Array>,
  onData: (payload: string) => void,
  signal: AbortSignal
): Promise<void> => {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal.aborted) {
        throw new LlmStreamError('已取消当前生成。', 'ABORTED');
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) {
          continue;
        }
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          return;
        }
        onData(payload);
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        onData(payload);
      }
    }
  } finally {
    reader.releaseLock();
  }
};

/**
 * 从错误响应体中提取可读报错说明
 */
const readErrorDetail = async (response: Response): Promise<string> => {
  try {
    const raw = await response.text();
    if (!raw.trim()) {
      return `HTTP ${response.status}`;
    }
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string' && parsed.error) {
        return parsed.error;
      }
      if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
        return parsed.error.message;
      }
      if (typeof parsed.message === 'string' && parsed.message) {
        return parsed.message;
      }
    } catch {
      // 非 JSON 错误体直接截断展示。
    }
    return raw.trim().slice(0, 200);
  } catch {
    return `HTTP ${response.status}`;
  }
};

/**
 * 通过原生 Node 24 fetch 调用 OpenAI 兼容或 Anthropic 接口执行 SSE 流式对话
 *
 * 全程运行在独立 `UtilityProcess` 内存中，不引入重型第三方 SDK，天然支持 DeepSeek / 通义千问 / OpenAI / Anthropic / Ollama。
 *
 * @param credentials 主进程按需解密下发的模型凭据
 * @param messages 完整对话消息数组
 * @param callbacks 流式分片回调
 * @param signal 用于即时中止生成的中断信号
 */
export const streamLlmCompletion = async (
  credentials: ResolvedModelCredentials,
  messages: readonly LlmChatMessage[],
  callbacks: LlmStreamCallbacks,
  signal: AbortSignal
): Promise<string> => {
  const baseUrl = credentials.baseUrl.replace(/\/+$/, '');
  const isAnthropic = credentials.provider === 'anthropic';
  const endpoint = isAnthropic
    ? baseUrl.endsWith('/messages')
      ? baseUrl
      : `${baseUrl}/messages`
    : baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };

  if (isAnthropic) {
    headers['x-api-key'] = credentials.apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (credentials.apiKey) {
    headers.Authorization = `Bearer ${credentials.apiKey}`;
  }

  let requestBody: Record<string, unknown>;
  if (isAnthropic) {
    const systemText = messages
      .filter((item) => item.role === 'system')
      .map((item) => item.content)
      .join('\n\n');
    const chatMessages = messages
      .filter((item) => item.role !== 'system')
      .map((item) => ({ role: item.role, content: item.content }));
    requestBody = {
      model: credentials.modelId,
      max_tokens: 4096,
      stream: true,
      ...(systemText ? { system: systemText } : {}),
      messages: chatMessages,
    };
  } else {
    requestBody = {
      model: credentials.modelId,
      stream: true,
      temperature: 0.7,
      messages: messages.map((item) => ({ role: item.role, content: item.content })),
    };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal,
    });
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new LlmStreamError('已停止本次生成。', 'ABORTED');
    }
    const detail = error instanceof Error ? error.message : '网络连接失败';
    throw new LlmStreamError(`无法连接到模型服务（${detail}），请检查接口地址与网络状态。`, 'NETWORK_ERROR');
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    if (response.status === 401 || response.status === 403) {
      throw new LlmStreamError(`模型鉴权失败（${detail}），请在设置中检查 API Key 是否有效。`, 'AUTH_ERROR');
    }
    throw new LlmStreamError(`模型接口返回异常（${response.status}：${detail}）。`, 'NETWORK_ERROR');
  }

  if (!response.body) {
    throw new LlmStreamError('模型响应体为空，无法读取流式输出。', 'NETWORK_ERROR');
  }

  let fullText = '';
  const contentType = response.headers.get('content-type') ?? '';

  // 兼容少数未返回 SSE 而直接返回单包 JSON 的本地兼容网关
  if (contentType.includes('application/json')) {
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      content?: Array<{ type?: string; text?: string }>;
    };
    const reasoning = data.choices?.[0]?.message?.reasoning_content ?? '';
    if (reasoning && callbacks.onReasoningDelta) {
      callbacks.onReasoningDelta(reasoning);
    }
    const text =
      data.choices?.[0]?.message?.content ??
      data.content?.map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join('') ??
      '';
    if (text) {
      fullText = text;
      callbacks.onTextDelta(text);
    }
    return fullText;
  }

  await consumeSseStream(
    response.body,
    (payload) => {
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{
            delta?: { content?: string | null; reasoning_content?: string | null };
          }>;
          type?: string;
          delta?: { type?: string; text?: string; thinking?: string };
        };

        if (isAnthropic) {
          if (parsed.type === 'content_block_delta') {
            if (parsed.delta?.type === 'text_delta' && parsed.delta.text) {
              fullText += parsed.delta.text;
              callbacks.onTextDelta(parsed.delta.text);
            } else if (parsed.delta?.type === 'thinking_delta' && parsed.delta.thinking && callbacks.onReasoningDelta) {
              callbacks.onReasoningDelta(parsed.delta.thinking);
            }
          }
          return;
        }

        const delta = parsed.choices?.[0]?.delta;
        if (!delta) {
          return;
        }
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content && callbacks.onReasoningDelta) {
          callbacks.onReasoningDelta(delta.reasoning_content);
        }
        if (typeof delta.content === 'string' && delta.content) {
          fullText += delta.content;
          callbacks.onTextDelta(delta.content);
        }
      } catch {
        // 忽略偶发非 JSON 心跳分片。
      }
    },
    signal
  );

  return fullText;
};
