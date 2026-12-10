import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';

import {
  DEFAULT_THEME_ACCENT,
  resolveThemePrimaryColor,
  THEME_ACCENT_PRESETS,
  THEME_BACKGROUND_COLORS,
} from '@prism-reel/shared';

describe('桌面主题底色与品牌强调色', () => {
  const source = readFileSync(new URL('../../src/assets/styles/modules/theme.scss', import.meta.url), 'utf8');

  it.each(['dark', 'light'] as const)('%s 窗口底色与 theme.scss 一致', (mode) => {
    const theme = source.match(new RegExp(`html\\[data-theme=['"]${mode}['"]\\]\\s*\\{([^}]+)\\}`))?.[1];
    const pageBackground = theme?.match(/--body-bg-color:\s*(#[0-9a-f]+)\s*;/i)?.[1];
    expect(pageBackground).toBe(THEME_BACKGROUND_COLORS[mode]);
  });

  it('全部 6 套品牌强调色预设与 theme.scss 严格一致', () => {
    for (const preset of THEME_ACCENT_PRESETS) {
      for (const mode of ['dark', 'light'] as const) {
        const expectedColor = mode === 'dark' ? preset.dark : preset.light;
        expect(resolveThemePrimaryColor(mode, preset.id)).toBe(expectedColor);

        const selector =
          preset.id === DEFAULT_THEME_ACCENT
            ? `html\\[data-theme=['"]${mode}['"]\\]\\s*\\{([^}]+)\\}`
            : `html\\[data-theme=['"]${mode}['"]\\]\\[data-accent=['"]${preset.id}['"]\\]\\s*\\{([^}]+)\\}`;
        const block = source.match(new RegExp(selector))?.[1];
        const cssPrimary = block?.match(/--color-primary:\s*(#[0-9a-f]+)\s*;/i)?.[1];
        expect(cssPrimary?.toLowerCase()).toBe(expectedColor.toLowerCase());
      }
    }
  });
});
