import { describe, expect, it } from '@rstest/core';

import {
  alignSurrogateBoundary,
  directorMarkdown,
  preprocessMarkdown,
} from '../../src/components/business/director-message-markdown/markdown';

describe('导演消息 Markdown', () => {
  it('使用受控复制链接，并以纯文本显示 HTML', () => {
    const html = directorMarkdown.render(
      '<script>alert(1)</script> [复制](https://example.com) ![封面](https://example.com/a.png)'
    );
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('data-copy-url="https://example.com"');
    expect(html).not.toMatch(/<(?:script|img)\b|\shref=/);
  });

  it.each(['javascript:alert(1)', 'vbscript:test', 'data:text/html,test', 'file:///C:/temp/a', '//example.com'])(
    '不渲染危险或相对链接 %s',
    (url) => {
      expect(directorMarkdown.render(`[链接](${url})`)).not.toContain('data-copy-url');
    }
  );

  it('代码逐字转义并为表格提供横向滚动', () => {
    const html = directorMarkdown.render('```html\n<button>测试</button>\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(html).toContain('&lt;button&gt;测试&lt;/button&gt;');
    expect(html).toContain('aria-label="复制代码"');
    expect(html).toContain('director-markdown__table-wrap');
  });

  it('对流式的正文补全加粗、行内代码、围栏，并忽略代码内标记', () => {
    expect(preprocessMarkdown('开始 **加粗', true)).toBe('开始 **加粗**');
    expect(preprocessMarkdown('含 `a**b', true)).toBe('含 `a**b`');
    expect(preprocessMarkdown('~~~js\n**', true)).toBe('~~~js\n**\n~~~');
    expect(preprocessMarkdown('正文\n### ', true)).toBe('正文\n');
    expect(preprocessMarkdown('开始 **加粗', false)).toBe('开始 **加粗');
  });

  it('打字时切点落在代理对内则完整输出字符', () => {
    expect(alignSurrogateBoundary('A🌙B', 2)).toBe(3);
    expect(alignSurrogateBoundary('A🌙B', 1)).toBe(1);
  });
});
