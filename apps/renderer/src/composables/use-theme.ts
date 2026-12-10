import { getCurrentScope, nextTick, onScopeDispose } from 'vue';
import { storeToRefs } from 'pinia';
import { DEFAULT_THEME_ACCENT, DEFAULT_THEME_MODE, isThemeAccent, resolveThemePrimaryColor } from '@prism-reel/shared';
import type { ThemeAccent, ThemeChangeSnapshot, ThemeMode } from '@prism-reel/shared';

import { useThemeStore } from '@/stores';

/**
 * 主题圆形扩散动画时长（毫秒）
 */
const THEME_TRANSITION_DURATION = 500;

/**
 * 首帧同步防闪色使用的非敏感本地缓存键（真实真相源仍以主进程 electron-store 为准）
 */
const ACCENT_CACHE_KEY = 'prismreel:theme-accent';

/**
 * 统一主题变更监听器集合，面向 Canvas / WebGL / 图表等需要感知明暗与强调色的消费者
 */
type ThemeChangeListener = (snapshot: ThemeChangeSnapshot) => void;
const themeChangeListeners = new Set<ThemeChangeListener>();

/**
 * 向全部订阅者广播最新主题快照（隔离单个监听异常，防止阻塞其他消费者）
 */
const emitThemeChange = (snapshot: ThemeChangeSnapshot): void => {
  for (const listener of themeChangeListeners) {
    try {
      listener(snapshot);
    } catch {
      // 忽略单个下游渲染回调异常，保证其余订阅者正常接收更新。
    }
  }
};

/**
 * 将当前强调色写入非敏感首帧缓存，消除冷启动时的瞬间闪色
 */
const writeAccentCache = (value: ThemeAccent): void => {
  try {
    window.localStorage.setItem(ACCENT_CACHE_KEY, value);
  } catch {
    // 忽略无痕或受限存储环境错误。
  }
};

/**
 * 将主题模式同步写入根节点属性、Pinia Store 并下发统一变更事件
 *
 * @param themeStore 当前应用的主题 Store。
 * @param value 目标主题模式。
 */
const applyThemeMode = (themeStore: ReturnType<typeof useThemeStore>, value: ThemeMode): void => {
  document.documentElement.dataset.theme = value;
  themeStore.setMode(value);
  emitThemeChange({
    mode: value,
    accent: themeStore.accent,
    primaryColor: resolveThemePrimaryColor(value, themeStore.accent),
  });
};

/**
 * 将品牌强调色同步写入根节点属性、Pinia Store、首帧缓存并下发统一变更事件
 *
 * @param themeStore 当前应用的主题 Store。
 * @param value 目标品牌强调色标识。
 */
const applyThemeAccent = (themeStore: ReturnType<typeof useThemeStore>, value: ThemeAccent): void => {
  document.documentElement.dataset.accent = value;
  themeStore.setAccent(value);
  writeAccentCache(value);
  emitThemeChange({
    mode: themeStore.mode,
    accent: value,
    primaryColor: resolveThemePrimaryColor(themeStore.mode, value),
  });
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
 * 在 Vue 挂载前，将 HTML 首帧已经应用的主题与强调色同步到界面状态，并异步向主进程核对持久化强调色。
 *
 * @param themeStore 当前应用的主题 Store。
 */
export const setupTheme = (themeStore: ReturnType<typeof useThemeStore>): void => {
  const rawMode = document.documentElement.dataset.theme;
  const resolvedMode: ThemeMode = rawMode === 'light' || rawMode === 'dark' ? rawMode : DEFAULT_THEME_MODE;
  const rawAccent = document.documentElement.dataset.accent;
  const resolvedAccent: ThemeAccent = isThemeAccent(rawAccent) ? rawAccent : DEFAULT_THEME_ACCENT;

  document.documentElement.dataset.theme = resolvedMode;
  document.documentElement.dataset.accent = resolvedAccent;
  themeStore.setMode(resolvedMode);
  themeStore.setAccent(resolvedAccent);

  // 桌面端启动后向主进程读取权威持久化的强调色；若与首帧缓存不一致则立刻同步并通知全部 Canvas/WebGL 消费者。
  const getAccent = window.electronAPI?.theme?.getAccent;
  if (typeof getAccent === 'function') {
    void getAccent()
      .then((persisted) => {
        if (isThemeAccent(persisted) && persisted !== themeStore.accent) {
          applyThemeAccent(themeStore, persisted);
        } else if (isThemeAccent(persisted)) {
          writeAccentCache(persisted);
        }
      })
      .catch(() => undefined);
  }
};

/**
 * 统一工作台的主题与品牌强调色入口。
 * - 提供 `setTheme`（支持 View Transition 圆形扩散与主进程同步）、`setAccent`（即时生效并持久化）；
 * - 提供 `onThemeChange` 统一订阅方法，供 Canvas / WebGL / 图表组件一行响应明暗与强调色变更。
 */
export const useTheme = () => {
  const themeStore = useThemeStore();
  const { mode, accent, primaryColor, isPending } = storeToRefs(themeStore);

  /**
   * 切换到指定深浅主题。主进程写入失败时直接抛出并保留原外观，避免界面与偏好脱节。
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
   * 切换并持久化工作台品牌强调色；桌面端落盘失败时回滚原强调色并抛出错误。
   *
   * @param next 目标强调色预设标识。
   */
  const setAccent = async (next: ThemeAccent): Promise<void> => {
    if (accent.value === next) return;
    const previous = accent.value;
    applyThemeAccent(themeStore, next);
    try {
      await window.electronAPI?.theme.setAccent(next);
    } catch (error) {
      applyThemeAccent(themeStore, previous);
      throw error;
    }
  };

  /**
   * 订阅全局主题（深浅模式或品牌强调色）变更事件。
   * 在 Vue 组件 `setup` 作用域内调用时会自动随组件卸载清理，避免监听泄漏。
   *
   * @param listener 接收最新 `{ mode, accent, primaryColor }` 的回调。
   * @param options 可选配置，`immediate: true` 时立即用当前快照触发一次。
   */
  const onThemeChange = (listener: ThemeChangeListener, options?: { immediate?: boolean }): (() => void) => {
    themeChangeListeners.add(listener);
    if (options?.immediate) {
      listener(themeStore.snapshot);
    }
    const stop = (): void => {
      themeChangeListeners.delete(listener);
    };
    if (getCurrentScope()) {
      onScopeDispose(stop);
    }
    return stop;
  };

  return { mode, accent, primaryColor, isPending, setTheme, setAccent, onThemeChange };
};
