import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { createPinia, setActivePinia } from 'pinia';
import { effectScope } from 'vue';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import type { MusicVisualProject } from '@prism-reel/shared';

import { confirmDialog, useConfirmHost } from '@/composables/use-confirm';
import { useHotkeys } from '@/composables/use-hotkeys';
import { useTheme } from '@/composables/use-theme';
import { toast, useToast } from '@/composables/use-toast';
import { useMusicVisualStore } from '@/stores';
import { useStudioPersistence } from '@/views/music-visual/components/studio-view/composables/use-studio-persistence';

afterEach(() => {
  rs.useRealTimers();
  rs.unstubAllGlobals();
});

describe('全局二次确认', () => {
  it('异步失败时保留当前确认，再试成功后才显示下一条', async () => {
    const host = useConfirmHost();
    const beforeConfirm = rs.fn().mockRejectedValueOnce(new Error('保存失败')).mockResolvedValueOnce(undefined);
    const first = confirmDialog({ title: '删除项目', message: '确认删除项目', beforeConfirm });
    const second = confirmDialog({ title: '删除模板', message: '确认删除模板' });
    await host.handleConfirm();
    expect(host.activeRequest.value?.title).toBe('删除项目');
    expect(host.confirmError.value).toBe('保存失败');

    await host.handleConfirm();
    await expect(first).resolves.toBe(true);
    expect(host.activeRequest.value?.title).toBe('删除模板');
    host.handleCancel();
    await expect(second).resolves.toBe(false);
  });
});

describe('全局操作提示', () => {
  it('自动到期且手动关闭会清理对应的计时器', () => {
    rs.useFakeTimers();
    const { items, dismissToast } = useToast();
    const done = toast.success('导出完成');
    const error = toast.error('保存失败');
    expect(items.value.map((item) => item.id)).toEqual([done, error]);
    rs.advanceTimersByTime(3200);
    expect(items.value.map((item) => item.id)).toEqual([error]);
    dismissToast(error);
    expect(items.value).toHaveLength(0);
    expect(rs.getTimerCount()).toBe(0);
  });
});

describe('主题订阅', () => {
  it('订阅者收到即时快照，并随所属作用域停止订阅', async () => {
    setActivePinia(createPinia());
    rs.stubGlobal('window', {});
    rs.stubGlobal('document', { documentElement: { dataset: {} } });
    const scope = effectScope();
    const listener = rs.fn();
    const theme = useTheme();
    scope.run(() => theme.onThemeChange(listener, { immediate: true }));
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'dark', accent: 'emerald' }));
    await theme.setAccent('cobalt');
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ accent: 'cobalt' }));
    scope.stop();
    await theme.setAccent('emerald');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('工作台快捷键', () => {
  /**
   * 用真实事件分发器和最小的焦点元素模型验证快捷键避让，无需启动渲染进程。
   */
  const createKeyboard = () => {
    class FocusedElement {
      constructor(readonly selector: string) {}

      closest(selectors: string) {
        return selectors.split(', ').includes(this.selector) ? this : null;
      }
    }

    const target = new EventTarget();
    rs.stubGlobal('window', target);
    rs.stubGlobal('Element', FocusedElement);

    const press = (code: string, selector = 'div') => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { code });
      Object.defineProperty(event, 'target', { value: new FocusedElement(selector) });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };

    return { target, press };
  };

  it('保留输入框、按钮和 ARIA 控件的原生按键行为', () => {
    const { press } = createKeyboard();
    const scope = effectScope();
    const play = rs.fn();
    const seek = rs.fn();
    scope.run(() => useHotkeys({ Space: play, ArrowLeft: seek }));
    try {
      expect(press('Space', 'input')).toBe(false);
      expect(press('Space', 'button')).toBe(false);
      expect(press('Space', '[role="switch"]')).toBe(false);
      expect(press('ArrowLeft', '[role="slider"]')).toBe(false);
      expect(press('ArrowLeft', '[role="listbox"]')).toBe(false);
      expect(play).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
      expect(press('Space')).toBe(true);
      expect(press('ArrowLeft')).toBe(true);
      expect(play).toHaveBeenCalledOnce();
      expect(seek).toHaveBeenCalledOnce();
    } finally {
      scope.stop();
    }
  });

  it('由最后注册的活跃作用域接管，最后一个作用域销毁时解绑', () => {
    const { target, press } = createKeyboard();
    const add = rs.spyOn(target, 'addEventListener');
    const remove = rs.spyOn(target, 'removeEventListener');
    const workbench = effectScope();
    const dialog = effectScope();
    const onWorkbench = rs.fn();
    const onDialog = rs.fn();
    let enabled = false;
    workbench.run(() => useHotkeys({ Space: onWorkbench }));
    dialog.run(() => useHotkeys({ Space: onDialog }, () => enabled));
    try {
      expect(add).toHaveBeenCalledOnce();
      expect(press('Space')).toBe(true);
      expect(onWorkbench).toHaveBeenCalledOnce();
      enabled = true;
      expect(press('Space')).toBe(true);
      expect(onDialog).toHaveBeenCalledOnce();
      dialog.stop();
      expect(remove).not.toHaveBeenCalled();
      expect(press('Space')).toBe(true);
      expect(onWorkbench).toHaveBeenCalledTimes(2);
      workbench.stop();
      expect(remove).toHaveBeenCalledOnce();
      expect(press('Space')).toBe(false);
    } finally {
      dialog.stop();
      workbench.stop();
    }
  });
});

describe('制作页项目保存', () => {
  it('切项目后丢弃旧的防抖补丁且保留新项目的待保存字段', async () => {
    setActivePinia(createPinia());
    rs.stubGlobal('window', {});
    const store = useMusicVisualStore();
    const scope = effectScope();
    const persistence = scope.run(useStudioPersistence)!;
    const project = (id: string): MusicVisualProject => ({
      id,
      name: id,
      scene: DEFAULT_MUSIC_VISUAL_SCENE,
      audio: null,
      lyrics: [],
      coverDataUrl: '',
      lastModelId: null,
      createdAt: 0,
      updatedAt: 0,
    });

    try {
      store.activeProject = project('旧项目');
      persistence.scheduleDebouncedSave({ name: '旧草稿' });
      store.activeProject = project('新项目');
      await persistence.flushPendingSave();
      expect(store.activeProject.name).toBe('新项目');

      persistence.scheduleDebouncedSave({ name: '新草稿' });
      await persistence.commitProjectPatchNow({ name: '过期结果' }, '旧项目');
      expect(store.activeProject.name).toBe('新项目');
      await persistence.commitProjectPatchNow({ lastModelId: '当前模型' }, '新项目');
      expect(store.activeProject).toMatchObject({ name: '新草稿', lastModelId: '当前模型' });
    } finally {
      scope.stop();
    }
  });
});
