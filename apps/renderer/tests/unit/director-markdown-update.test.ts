import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { createRenderer, h, markRaw, nextTick, ref } from 'vue';

import DirectorMessageMarkdown from '@/components/business/director-message-markdown/index.vue';

/**
 * Node 测试环境只替代 DOM 写入，组件由 Vue 挂载，属性更新、模板引用与帧调度均走真实生命周期。
 */
rs.mock('morphdom', () => ({
  default: (target: { innerHTML: string }, next: { innerHTML: string }) => {
    target.innerHTML = next.innerHTML;
  },
}));

const makeElement = () => markRaw({ innerHTML: '' });

afterEach(() => {
  rs.unstubAllGlobals();
});

describe('导演消息挂载后的正文更新', () => {
  it('已落盘的短消息追加事实结论或替换正文时，在本次 Vue 更新内完成排版', async () => {
    const target = makeElement();
    const root = makeElement();
    const renderHost = createRenderer({
      createElement: () => target,
      createText: makeElement,
      createComment: makeElement,
      parentNode: () => null,
      nextSibling: () => null,
      insert() {},
      remove() {},
      patchProp() {},
      setText() {},
      setElementText() {},
    });
    const requestFrame = rs.fn();
    rs.stubGlobal('document', { createElement: makeElement });
    rs.stubGlobal('requestAnimationFrame', requestFrame);
    rs.stubGlobal('cancelAnimationFrame', rs.fn());
    const content = ref('**计划**');
    const app = renderHost.createApp({ setup: () => () => h(DirectorMessageMarkdown, { content: content.value }) });
    app.mount(root);
    try {
      expect(target.innerHTML).toContain('<strong>计划</strong>');
      content.value += '\n\n已保留你的设置。';
      await nextTick();
      expect(target.innerHTML).toContain('已保留你的设置。');
      content.value = '已保存。';
      await nextTick();
      expect(target.innerHTML).toContain('已保存。');
      expect(target.innerHTML).not.toContain('计划');
      expect(requestFrame).not.toHaveBeenCalled();
    } finally {
      app.unmount();
    }
  });
});
