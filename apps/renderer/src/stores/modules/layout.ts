/**
 * 保存应用壳层的沉浸状态。工坊在进出制作页时更新，侧栏据此显示或隐藏。
 *
 * @returns 只读沉浸状态以及进入、退出操作。
 */
export const useLayoutStore = defineStore('layout', () => {
  const isImmersive = ref(false);

  const enterImmersive = (): void => {
    isImmersive.value = true;
  };
  const exitImmersive = (): void => {
    isImmersive.value = false;
  };

  return { isImmersive: readonly(isImmersive), enterImmersive, exitImmersive };
});
