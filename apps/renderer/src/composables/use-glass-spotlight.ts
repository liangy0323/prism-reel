import { onBeforeUnmount, onMounted, watch } from 'vue';
import type { Ref } from 'vue';

/**
 * 边界折光有效感知半径（像素），超出范围的卡片不触发样式写入，减少不必要的重绘
 */
const SPOTLIGHT_PROXIMITY_PX = 280;

/**
 * 清除单张玻璃卡片上的随动光斑坐标，使边界微光平滑退场
 */
const resetCardSpotlight = (card: HTMLElement): void => {
  card.style.removeProperty('--glass-mx');
  card.style.removeProperty('--glass-my');
};

/**
 * 为工作区内的 `.glass-card` 提供克制的 1px 倒角边界随动折光
 *
 * 严格遵循性能铁律：
 * - 纯原生 `pointermove` + `requestAnimationFrame` 直接写 CSS 变量，不进入 Vue 响应式；
 * - 尊重系统 `prefers-reduced-motion: reduce`，减弱动效偏好下自动静默；
 * - 沉浸制作页开启时（`enabled = false`）立即解绑监听并清理坐标，避免与 60fps WebGL 舞台争抢。
 *
 * @param containerRef 承载玻璃卡片的工作区容器引用
 * @param enabled 当前是否允许启用随动折光
 */
export const useGlassSpotlight = (containerRef: Ref<HTMLElement | null>, enabled: Ref<boolean>): void => {
  let rafId = 0;
  let pointerX = 0;
  let pointerY = 0;
  let hasActivePointer = false;
  let boundElement: HTMLElement | null = null;
  const activeCards = new Set<HTMLElement>();

  const prefersReducedMotion = (): boolean => {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  };

  const cancelFrame = (): void => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const clearAllCards = (): void => {
    cancelFrame();
    hasActivePointer = false;
    for (const card of activeCards) {
      resetCardSpotlight(card);
    }
    activeCards.clear();
  };

  const flushSpotlight = (): void => {
    rafId = 0;
    const container = boundElement;
    if (!container || !hasActivePointer || !enabled.value || prefersReducedMotion()) {
      return;
    }

    const cards = container.querySelectorAll<HTMLElement>('.glass-card');
    const nextActive = new Set<HTMLElement>();

    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const nearX = pointerX >= rect.left - SPOTLIGHT_PROXIMITY_PX && pointerX <= rect.right + SPOTLIGHT_PROXIMITY_PX;
      const nearY = pointerY >= rect.top - SPOTLIGHT_PROXIMITY_PX && pointerY <= rect.bottom + SPOTLIGHT_PROXIMITY_PX;

      if (nearX && nearY) {
        card.style.setProperty('--glass-mx', `${(pointerX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--glass-my', `${(pointerY - rect.top).toFixed(1)}px`);
        nextActive.add(card);
      } else if (activeCards.has(card)) {
        resetCardSpotlight(card);
      }
    }

    for (const prevCard of activeCards) {
      if (!nextActive.has(prevCard)) {
        resetCardSpotlight(prevCard);
      }
    }
    activeCards.clear();
    for (const card of nextActive) {
      activeCards.add(card);
    }
  };

  const handlePointerMove = (event: PointerEvent): void => {
    if (!enabled.value || prefersReducedMotion()) {
      return;
    }
    pointerX = event.clientX;
    pointerY = event.clientY;
    hasActivePointer = true;
    if (rafId === 0) {
      rafId = requestAnimationFrame(flushSpotlight);
    }
  };

  const handlePointerLeave = (): void => {
    clearAllCards();
  };

  const detach = (): void => {
    clearAllCards();
    if (boundElement) {
      boundElement.removeEventListener('pointermove', handlePointerMove);
      boundElement.removeEventListener('pointerleave', handlePointerLeave);
      boundElement = null;
    }
  };

  const attach = (): void => {
    const el = containerRef.value;
    if (!el || !enabled.value || prefersReducedMotion()) {
      detach();
      return;
    }
    if (boundElement === el) {
      return;
    }
    detach();
    boundElement = el;
    el.addEventListener('pointermove', handlePointerMove, { passive: true });
    el.addEventListener('pointerleave', handlePointerLeave, { passive: true });
  };

  watch([containerRef, enabled], () => {
    attach();
  });

  onMounted(() => {
    attach();
  });

  onBeforeUnmount(() => {
    detach();
  });
};
