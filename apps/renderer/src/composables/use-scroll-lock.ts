import { onScopeDispose, toValue, watch } from 'vue';
import type { MaybeRefOrGetter } from 'vue';

/**
 * 锁定文档滚动时附加到 body 的全局样式类
 */
const LOCK_CLASS_NAME = 'prism-scroll-locked';

let lockCount = 0;
let savedPaddingRight = '';

/**
 * 计算当前视口垂直滚动条宽度，避免锁定滚动时页面横向抖动
 */
const getScrollbarWidth = (): number => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 0;
  }

  return Math.max(0, window.innerWidth - document.documentElement.clientWidth);
};

/**
 * 递增滚动锁引用计数，仅首次上锁时写入样式
 */
const acquireLock = (): void => {
  if (typeof document === 'undefined') {
    return;
  }

  if (lockCount === 0) {
    const scrollbarWidth = getScrollbarWidth();
    savedPaddingRight = document.body.style.paddingRight;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.body.classList.add(LOCK_CLASS_NAME);
  }

  lockCount += 1;
};

/**
 * 递减滚动锁引用计数，待全部弹层关闭后恢复文档滚动
 */
const releaseLock = (): void => {
  if (typeof document === 'undefined' || lockCount <= 0) {
    return;
  }

  lockCount -= 1;
  if (lockCount === 0) {
    document.body.classList.remove(LOCK_CLASS_NAME);
    document.body.style.paddingRight = savedPaddingRight;
    savedPaddingRight = '';
  }
};

/**
 * 引用计数式页面滚动锁
 *
 * 参考 Element Plus useLockscreen，支持多层弹窗叠加而不互相覆盖解锁状态。
 *
 * @param locked 当前弹层是否请求锁定页面滚动
 */
export const useScrollLock = (locked: MaybeRefOrGetter<boolean>) => {
  let isHoldingLock = false;

  /**
   * 释放当前实例持有的滚动锁
   */
  const unlock = (): void => {
    if (!isHoldingLock) {
      return;
    }

    isHoldingLock = false;
    releaseLock();
  };

  /**
   * 为当前实例申请滚动锁
   */
  const lock = (): void => {
    if (isHoldingLock) {
      return;
    }

    isHoldingLock = true;
    acquireLock();
  };

  watch(
    () => toValue(locked),
    (shouldLock) => {
      if (shouldLock) {
        lock();
      } else {
        unlock();
      }
    },
    { immediate: true }
  );

  onScopeDispose(() => {
    unlock();
  });

  return {
    lock,
    unlock,
  };
};
