import { nextTick } from 'vue';
import { storeToRefs } from 'pinia';

import { useThemeStore } from '@/stores';
import { DEFAULT_THEME_MODE } from '@prism-reel/shared';
import type { ThemeMode } from '@prism-reel/shared';

/**
 * 主题圆形扩散动画时长（毫秒）
 */
const THEME_TRANSITION_DURATION = 500;

/**
 * 将主题模式同步写入根节点属性与 Pinia Store
 *
 * @param themeStore 当前应用的主题 Store。
 * @param value 目标主题模式。
 */
const applyThemeMode = (themeStore: ReturnType<typeof useThemeStore>, value: ThemeMode): void => {
  document.documentElement.dataset.theme = value;
  themeStore.setMode(value);
};

/**
 * 在异步流程开始前解析扩散圆心与覆盖全视口所需的最小半径
 * 指针点击取真实落点，键盘触发取控件中心，缺失事件源时回退视口中心。
 *
 * @param event 触发主题切换的交互事件。
 */
const resolveTransitionOrigin = (event?: Event): { x: number; y: number; radius: number } => {
  const bounds = event?.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : undefined;
  const isPointerTrigger = event instanceof MouseEvent && event.detail > 0;
  const x = isPointerTrigger ? event.clientX : bounds ? bounds.left + bounds.width / 2 : window.innerWidth / 2;
  const y = isPointerTrigger ? event.clientY : bounds ? bounds.top + bounds.height / 2 : window.innerHeight / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  return { x, y, radius };
};

/**
 * 在 Vue 挂载前，将 HTML 首帧已经应用的主题同步到界面状态。
 *
 * @param themeStore 当前应用的主题 Store。
 */
export const setupTheme = (themeStore: ReturnType<typeof useThemeStore>): void => {
  const mode = document.documentElement.dataset.theme;
  themeStore.setMode(mode === 'light' || mode === 'dark' ? mode : DEFAULT_THEME_MODE);
};

/**
 * 统一工作台的主题切换入口。
 * 桌面端先等待主进程保存偏好并更新原生窗口主题，再在支持 View Transition 且未开启减少动效时
 * 从触发点圆形扩散展开新主题；全过程由全局 isPending 锁防止并发触发。
 */
export const useTheme = () => {
  const themeStore = useThemeStore();
  const { mode, isPending } = storeToRefs(themeStore);

  /**
   * 切换到指定主题。主进程写入失败时直接抛出并保留原外观，避免界面与偏好脱节。
   *
   * @param next 目标主题模式。
   * @param event 可选触发事件，用于确定圆形扩散动画的起始坐标。
   */
  const setTheme = async (next: ThemeMode, event?: Event): Promise<void> => {
    if (isPending.value || mode.value === next) return;
    const origin = resolveTransitionOrigin(event);
    const root = document.documentElement;

    themeStore.setPending(true);
    try {
      await window.electronAPI?.theme.setMode(next);

      if (
        typeof document.startViewTransition !== 'function' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        applyThemeMode(themeStore, next);
        return;
      }

      let transition: ViewTransition | undefined;
      root.dataset.themeTransition = 'active';
      try {
        transition = document.startViewTransition(async () => {
          applyThemeMode(themeStore, next);
          await nextTick();
        });
        await transition.ready;
        const animation = root.animate(
          {
            clipPath: [
              `circle(0px at ${origin.x}px ${origin.y}px)`,
              `circle(${origin.radius}px at ${origin.x}px ${origin.y}px)`,
            ],
          },
          {
            duration: THEME_TRANSITION_DURATION,
            easing: 'ease-in-out',
            pseudoElement: '::view-transition-new(root)',
          }
        );
        await animation.finished;
        await transition.finished;
      } catch {
        // 切到后台或浏览器跳过截图时仍需确保主题切换完成，并释放快照与入口锁。
        transition?.skipTransition();
        await transition?.updateCallbackDone.catch(() => undefined);
        if (mode.value !== next) {
          applyThemeMode(themeStore, next);
        }
      }
    } finally {
      delete root.dataset.themeTransition;
      themeStore.setPending(false);
    }
  };

  /**
   * 在深色与浅色主题之间切换。
   *
   * @param event 可选触发事件，用于确定圆形扩散动画的起始坐标。
   */
  const toggleTheme = async (event?: Event): Promise<void> => {
    const next: ThemeMode = mode.value === 'dark' ? 'light' : 'dark';
    await setTheme(next, event);
  };

  return { mode, isPending, setTheme, toggleTheme };
};
