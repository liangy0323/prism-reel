import { describe, expect, it } from '@rstest/core';

import {
  APP_DARK_BG,
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  DEFAULT_SCENE_SPEC,
  DEFAULT_THEME_MODE,
  IPC_CHANNELS,
  MODEL_PROVIDER_PRESETS,
  MUSIC_COMPOSER_ACCEPT_RULES,
  MUSIC_VISUAL_INSPIRATIONS,
  MUSIC_VISUAL_SHADER_IDS,
  THEME_BACKGROUND_COLORS,
  UPDATE_DEFAULT_PREFERENCES,
  UPDATE_GITHUB_LATEST_MANIFEST_URL,
  UPDATE_MANIFEST_SCHEMA_VERSION,
} from '../src';

describe('@prism-reel/shared barrel exports', () => {
  it('exports default theme and scene constants cleanly', () => {
    expect(DEFAULT_THEME_MODE).toBe('dark');
    expect(THEME_BACKGROUND_COLORS.dark).toBe(APP_DARK_BG);
    expect(DEFAULT_SCENE_SPEC.aspectRatio).toBe('16:9');
    expect(DEFAULT_SCENE_SPEC.fps).toBe(60);
  });

  it('exports window, theme, export, agent, and model IPC channels', () => {
    expect(IPC_CHANNELS.WINDOW_GET_STATE).toBe('window:get-state');
    expect(IPC_CHANNELS.THEME_SET_MODE).toBe('theme:set-mode');
    expect(IPC_CHANNELS.AGENT_CONNECT).toBe('agent:connect');
    expect(IPC_CHANNELS.EXPORT_PORT).toBe('export:port');
    expect(IPC_CHANNELS.EXPORT_GET_DIR).toBe('export:get-dir');
    expect(IPC_CHANNELS.EXPORT_PICK_DIR).toBe('export:pick-dir');
    expect(IPC_CHANNELS.EXPORT_RESET_DIR).toBe('export:reset-dir');
    expect(IPC_CHANNELS.EXPORT_OPEN_DIR).toBe('export:open-dir');
    expect(IPC_CHANNELS.MODELS_LIST).toBe('models:list');
    expect(IPC_CHANNELS.MODELS_SAVE).toBe('models:save');
    expect(IPC_CHANNELS.MUSIC_PROJECTS_CREATE).toBe('music:projects:create');
    expect(IPC_CHANNELS.MUSIC_TEMPLATES_SAVE).toBe('music:templates:save');
    expect(IPC_CHANNELS.MUSIC_DIRECTOR_LIST_MESSAGES).toBe('music:director:list-messages');
    expect(IPC_CHANNELS.MUSIC_DIRECTOR_APPEND_MESSAGE).toBe('music:director:append-message');
    expect(IPC_CHANNELS.MUSIC_DIRECTOR_CLEAR_MESSAGES).toBe('music:director:clear-messages');
    expect(IPC_CHANNELS.MUSIC_ASSET_IMPORT_IMAGE).toBe('music:asset:import-image');
    expect(IPC_CHANNELS.MUSIC_ASSET_READ_IMAGE).toBe('music:asset:read-image');
    expect(IPC_CHANNELS.MUSIC_ASSET_LIST_IMAGES).toBe('music:asset:list-images');
    expect(MUSIC_VISUAL_SHADER_IDS).toContain('image-backdrop');
    expect(MUSIC_COMPOSER_ACCEPT_RULES).toContain('.png');
    expect(MUSIC_COMPOSER_ACCEPT_RULES).toContain('.mp3');
    expect(DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.fitMode).toBe('cover');
    expect(MODEL_PROVIDER_PRESETS.some((preset) => preset.id === 'deepseek')).toBe(true);
    expect(MODEL_PROVIDER_PRESETS.some((preset) => preset.id === 'qwen')).toBe(true);
    expect(MUSIC_VISUAL_INSPIRATIONS.length).toBe(8);
    expect(IPC_CHANNELS.UPDATE_GET_STATE).toBe('update:get-state');
    expect(IPC_CHANNELS.UPDATE_STATE_CHANGED).toBe('update:state-changed');
    expect(IPC_CHANNELS.UPDATE_CHECK).toBe('update:check');
    expect(IPC_CHANNELS.UPDATE_DOWNLOAD).toBe('update:download');
    expect(IPC_CHANNELS.UPDATE_INSTALL).toBe('update:install');
    expect(IPC_CHANNELS.UPDATE_VERIFY_LOCAL_FILE).toBe('update:verify-local-file');
    expect(UPDATE_MANIFEST_SCHEMA_VERSION).toBe(1);
    expect(UPDATE_GITHUB_LATEST_MANIFEST_URL.endsWith('/latest.json')).toBe(true);
    expect(UPDATE_DEFAULT_PREFERENCES.autoCheck).toBe(true);
    expect(UPDATE_DEFAULT_PREFERENCES.includePrerelease).toBe(false);
  });
});
