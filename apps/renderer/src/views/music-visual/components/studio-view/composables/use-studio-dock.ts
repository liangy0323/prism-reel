import type { ActiveDockPopover } from '@/types';

/**
 * 管理制作页工具栏弹层以及导演栏、增强抽屉与舞台预览之间的展开关系。
 *
 * @returns 底部控件和增强抽屉使用的状态及切换操作。
 */
export const useStudioDock = () => {
  const activePopover = ref<ActiveDockPopover>(null);

  const DOCK_POPOVER_META = {
    trim: { title: '波形区间裁剪', subtitle: '拖拽左右手柄或平移选区，预览与导出实时联动循环', width: 640 },
    lyrics: { title: '歌词与文案', subtitle: '逐字流光扫色 · 真实景深离焦 · 杂志潮流排版', width: 460 },
    'safe-area': { title: '平台安全区参考线', subtitle: '仅用于预览校对排版，导出 MP4 时自动隐藏', width: 392 },
    tune: { title: '前景与光影微调', subtitle: '实时驱动 WebGL2 着色器与 HiDPI 前景层', width: 412 },
  };
  const dockPopoverMeta = computed(() => (activePopover.value ? DOCK_POPOVER_META[activePopover.value] : null));
  const isAiEnhanceDrawerOpen = ref(false);
  const isDirectorCollapsed = ref(false);
  const autoCollapsedDirectorForDrawer = ref(false);
  const isPeekingFromDrawer = ref(false);
  /**
   * 关闭当前展开的底部 Dock 轻弹层
   */
  const closePopover = (): void => {
    activePopover.value = null;
  };

  /**
   * 展开指定工具栏弹层，再次触发时关闭。
   *
   * @param target 触发的工具栏面板。
   */
  const togglePopover = (target: Exclude<ActiveDockPopover, null>): void => {
    activePopover.value = activePopover.value === target ? null : target;
  };

  /**
   * 切换右侧「AI 增强」无遮罩抽屉展开态（展开时自动收起底部小弹层，中窄屏下自动临时收起左侧导演栏以释放大舞台）
   */
  const handleToggleAiEnhanceDrawer = (): void => {
    if (!isAiEnhanceDrawerOpen.value) {
      activePopover.value = null;
      isPeekingFromDrawer.value = false;
    }
    isAiEnhanceDrawerOpen.value = !isAiEnhanceDrawerOpen.value;
  };

  /**
   * 手动折叠左侧 AI 视觉导演栏，给舞台预览腾出更大宽度
   */
  const handleManualCollapseDirector = (): void => {
    isDirectorCollapsed.value = true;
    autoCollapsedDirectorForDrawer.value = false;
  };

  /**
   * 手动展开左侧 AI 视觉导演栏
   */
  const handleManualExpandDirector = (): void => {
    isDirectorCollapsed.value = false;
    autoCollapsedDirectorForDrawer.value = false;
  };

  /**
   * 从右侧「AI 增强」抽屉顶栏一键暂隐看大图（保留抽屉滚动位置与当前播放状态，点击右侧悬浮胶囊即可无缝返回）
   */
  const handlePeekStageFromDrawer = (): void => {
    isPeekingFromDrawer.value = true;
    isAiEnhanceDrawerOpen.value = false;
  };

  /**
   * 从全幅看图暂隐态一键回到「AI 增强」控制抽屉原调节处
   */
  const handleReturnFromPeekDrawer = (): void => {
    isPeekingFromDrawer.value = false;
    activePopover.value = null;
    isAiEnhanceDrawerOpen.value = true;
  };

  watch(isAiEnhanceDrawerOpen, (open) => {
    if (open) {
      isPeekingFromDrawer.value = false;
      const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1920;
      if (viewportWidth < 1620 && !isDirectorCollapsed.value) {
        isDirectorCollapsed.value = true;
        autoCollapsedDirectorForDrawer.value = true;
      }
      return;
    }

    // 正常关闭抽屉时自动恢复因抽屉而临时收起的左侧导演栏；若处于「暂隐看图」模式则保持全幅大舞台。
    if (!isPeekingFromDrawer.value && autoCollapsedDirectorForDrawer.value) {
      isDirectorCollapsed.value = false;
      autoCollapsedDirectorForDrawer.value = false;
    }
  });

  return {
    activePopover,
    dockPopoverMeta,
    isAiEnhanceDrawerOpen,
    isDirectorCollapsed,
    isPeekingFromDrawer,
    closePopover,
    togglePopover,
    handleToggleAiEnhanceDrawer,
    handleManualCollapseDirector,
    handleManualExpandDirector,
    handlePeekStageFromDrawer,
    handleReturnFromPeekDrawer,
  };
};
