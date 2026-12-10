import type { HotkeyBindings } from '@/types';

const scopes: Array<{ bindings: HotkeyBindings; isEnabled: () => boolean }> = [];
const arrowKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const editableControls = 'input, textarea, select, [contenteditable], [role="textbox"]';
const spaceControls = 'button, a, [role="button"], [role="switch"], [role="radio"], [role="combobox"]';
const arrowControls = '[role="slider"], [role="radiogroup"], [role="radio"], [role="combobox"], [role="listbox"]';

/**
 * 将快捷键交给最后挂载且处于激活状态的功能区。保留表单输入和按钮的原生键盘行为。
 *
 * @param event 当前窗口捕获的键盘事件。
 */
const handleKeydown = (event: KeyboardEvent): void => {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target;
  if (target instanceof Element) {
    if (target.closest(editableControls)) return;
    if (event.code === 'Space' && target.closest(spaceControls)) return;
    if (arrowKeys.has(event.code) && target.closest(arrowControls)) return;
  }
  if (event.repeat && event.code === 'Space') return;

  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    const action = scope.bindings[event.code];
    if (action && scope.isEnabled()) {
      event.preventDefault();
      action();
      return;
    }
  }
};

/**
 * 按 Vue 作用域注册工作台快捷键，共用一个窗口键盘监听器。
 * Escape 仍由弹层栈按当前顶层弹窗分发。
 *
 * @param bindings 按 KeyboardEvent.code 声明的回调。
 * @param isEnabled 当前操作区是否可接收快捷键。
 */
export const useHotkeys = (bindings: HotkeyBindings, isEnabled = () => true): void => {
  if (!getCurrentScope() || typeof window === 'undefined') return;

  const target = window;
  const scope = { bindings, isEnabled };
  if (scopes.length === 0) target.addEventListener('keydown', handleKeydown);
  scopes.push(scope);

  onScopeDispose(() => {
    const index = scopes.indexOf(scope);
    if (index !== -1) scopes.splice(index, 1);
    if (scopes.length === 0) target.removeEventListener('keydown', handleKeydown);
  });
};
