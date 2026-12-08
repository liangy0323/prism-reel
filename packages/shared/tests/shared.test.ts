import { describe, expect, it } from '@rstest/core';

import { APP_DARK_BG, DEFAULT_SCENE_SPEC, DEFAULT_THEME_MODE, IPC_CHANNELS, THEME_BACKGROUND_COLORS } from '../src';

describe('@prism-reel/shared barrel exports', () => {
  it('exports default theme and scene constants cleanly', () => {
    expect(DEFAULT_THEME_MODE).toBe('dark');
    expect(THEME_BACKGROUND_COLORS.dark).toBe(APP_DARK_BG);
    expect(DEFAULT_SCENE_SPEC.aspectRatio).toBe('16:9');
    expect(DEFAULT_SCENE_SPEC.fps).toBe(60);
  });

  it('exports window, theme, export, and agent IPC channels', () => {
    expect(IPC_CHANNELS.WINDOW_GET_STATE).toBe('window:get-state');
    expect(IPC_CHANNELS.THEME_SET_MODE).toBe('theme:set-mode');
    expect(IPC_CHANNELS.AGENT_CONNECT).toBe('agent:connect');
    expect(IPC_CHANNELS.EXPORT_PORT).toBe('export:port');
  });
});
