import type { DirectorFenceCallbacks } from '@/types';

/**
 * 按 Markdown 行边界区分对话正文、普通代码与导演控制块。
 * 只缓冲可能是围栏的行首和当前协议正文，普通文本可在一个 SSE 分片内立即显示。
 *
 * @param callbacks 分别接收可展示正文、控制块开始和结束事件。
 * @returns 接收分片及结束输入的方法，未闭合控制块只报告诊断。
 */
export const createDirectorFenceReader = (callbacks: DirectorFenceCallbacks) => {
  let lineStart = true;
  let prefix = '';
  let fence = '';
  let fenceName = '';
  let hidden = false;
  let body = '';

  const emit = (value: string): void => {
    if (hidden) body += value;
    else if (value) callbacks.prose(value);
  };

  const finishLine = (value: string): void => {
    const marker = /^ {0,3}(`{3,}|~{3,})([^`\r\n]*)\r?\n?$/.exec(value);
    if (marker && !fence) {
      fence = marker[1];
      fenceName = marker[2].trim().toLowerCase();
      hidden = ['director-actions', 'scene-json', 'scene-3d', 'image-search', 'glsl'].includes(fenceName);
      if (hidden) callbacks.start?.(fenceName);
      else emit(value);
    } else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) {
      if (hidden) callbacks.block?.(fenceName, body, true);
      else emit(value);
      fence = '';
      fenceName = '';
      hidden = false;
      body = '';
    } else {
      emit(value);
    }
  };

  return {
    push(chunk: string): void {
      let offset = 0;
      while (offset < chunk.length) {
        const newline = chunk.indexOf('\n', offset);
        const end = newline === -1 ? chunk.length : newline + 1;
        const part = chunk.slice(offset, end);
        offset = end;
        if (lineStart) {
          prefix += part;
          if (newline !== -1) {
            finishLine(prefix);
            prefix = '';
          } else if (!/^ {0,3}(?:`{1,2}$|~{1,2}$|(?:`{3,}|~{3,})[^`\n]*$|$)/.test(prefix)) {
            emit(prefix);
            prefix = '';
            lineStart = false;
          }
        } else {
          emit(part);
          lineStart = newline !== -1;
        }
      }
    },
    finish(): void {
      if (prefix) finishLine(prefix);
      prefix = '';
      if (hidden) callbacks.block?.(fenceName, body, false);
    },
  };
};
