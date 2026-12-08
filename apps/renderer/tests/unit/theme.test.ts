import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';

import { THEME_BACKGROUND_COLORS } from '@prism-reel/shared';

describe('桌面主题底色', () => {
  const source = readFileSync(new URL('../../src/assets/styles/modules/theme.scss', import.meta.url), 'utf8');

  it.each(['dark', 'light'] as const)('%s 窗口底色与 theme.scss 一致', (mode) => {
    const theme = source.match(new RegExp(`html\\[data-theme=['"]${mode}['"]\\]\\s*\\{([^}]+)\\}`))?.[1];
    const pageBackground = theme?.match(/--body-bg-color:\s*(#[0-9a-f]+)\s*;/i)?.[1];
    expect(pageBackground).toBe(THEME_BACKGROUND_COLORS[mode]);
  });
});
