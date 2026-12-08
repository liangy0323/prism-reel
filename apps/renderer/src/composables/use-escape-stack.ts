import { onScopeDispose, toValue, watch } from 'vue';
import type { MaybeRefOrGetter } from 'vue';

import type { EscapeStackEntry } from '@/types';

const escapeStack: EscapeStackEntry[] = [];
let isKeydownBound = false;

/**
 * 全局 Escape 按键分发器，仅触发栈顶弹层的关闭回调
 *
 * @param event 键盘按下事件
 */
const handleGlobalKeydown = (event: KeyboardEvent): void => {
  if (event.key !== 'Escape' || escapeStack.length === 0) {
    return;
  }

  const topEntry = escapeStack[escapeStack.length - 1];
  if (!topEntry) {
    return;
  }

  event.stopPropagation();
  topEntry.handler();
};

/**
 * 在存在激活弹层时按需绑定全局键盘监听
 */
const ensureListenerBound = (): void => {
  if (isKeydownBound || typeof window === 'undefined') {
    return;
  }

  window.addEventListener('keydown', handleGlobalKeydown);
  isKeydownBound = true;
};

/**
 * 弹层栈清空后卸载全局键盘监听，避免常驻空监听
 */
const cleanupListenerIfEmpty = (): void => {
  if (!isKeydownBound || escapeStack.length > 0 || typeof window === 'undefined') {
    return;
  }

  window.removeEventListener('keydown', handleGlobalKeydown);
  isKeydownBound = false;
};

/**
 * 弹层 Escape 关闭栈
 *
 * 确保弹窗内展开下拉菜单或叠加多层弹层时，按 Escape 仅关闭最顶层激活浮层。
 *
 * @param active 当前弹层是否处于激活状态
 * @param onEscape 处于栈顶且按下 Escape 时的关闭回调
 */
export const useEscapeStack = (active: MaybeRefOrGetter<boolean>, onEscape: () => void): void => {
  const entryId = Symbol('escape-entry');

  /**
   * 从栈中移除当前弹层节点并按需解绑监听
   */
  const removeEntry = (): void => {
    const index = escapeStack.findIndex((item) => item.id === entryId);
    if (index !== -1) {
      escapeStack.splice(index, 1);
    }
    cleanupListenerIfEmpty();
  };

  /**
   * 将当前弹层压入栈顶
   */
  const pushEntry = (): void => {
    removeEntry();
    escapeStack.push({ id: entryId, handler: onEscape });
    ensureListenerBound();
  };

  watch(
    () => toValue(active),
    (isActive) => {
      if (isActive) {
        pushEntry();
      } else {
        removeEntry();
      }
    },
    { immediate: true }
  );

  onScopeDispose(() => {
    removeEntry();
  });
};
