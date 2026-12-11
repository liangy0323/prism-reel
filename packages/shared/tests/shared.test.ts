import { describe, expect, it } from '@rstest/core';

import {
  APP_DARK_BG,
  sanitizeCustom3DScene,
  isDirectorThreeSceneRequest,
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  DEFAULT_SCENE_SPEC,
  DEFAULT_THEME_MODE,
  equalDirectorDraftValue,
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
  it('导演草稿比较忽略对象键序和缺省字段，保留段落顺序和嵌套值差异', () => {
    const scene = { palette: { bg: '#111', accent: '#fff' }, segments: [{ id: 'intro' }, { id: 'outro' }] };
    expect(
      equalDirectorDraftValue(scene, {
        segments: scene.segments,
        palette: { accent: '#fff', extra: undefined, bg: '#111' },
      })
    ).toBe(true);
    expect(equalDirectorDraftValue(scene, { ...scene, segments: [...scene.segments].reverse() })).toBe(false);
    expect(equalDirectorDraftValue(scene, { ...scene, palette: { ...scene.palette, accent: '#000' } })).toBe(false);
  });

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

describe('声明式 3D 场景边界', () => {
  it('只在明确要创建 3D 内容时切换创作媒介', () => {
    expect(isDirectorThreeSceneRequest('可以 3D 建模一个唱片机吗？')).toBe(true);
    expect(isDirectorThreeSceneRequest('做一个复古 3D 黑胶唱片机')).toBe(true);
    expect(isDirectorThreeSceneRequest('不要 3D，根据歌曲生成 2D 光影')).toBe(false);
    expect(isDirectorThreeSceneRequest('3D 功能回归：根据歌曲生成 WebGL 画面')).toBe(false);
  });

  it('保留合法木质唱片机层级、音频响应和曲线参数', () => {
    const result = sanitizeCustom3DScene({
      camera: { position: [4, 3, 6], fov: 38 },
      nodes: [
        {
          kind: 'group',
          children: [
            { kind: 'box', geometry: { size: [4, 0.3, 3], bevel: 0.07 }, material: { texture: 'walnut-wood' } },
            {
              kind: 'tube',
              geometry: {
                points: [
                  [1, 0, 1],
                  [2, 1, 0],
                ],
                radius: 0.04,
              },
              material: { metalness: 0.9 },
            },
            { kind: 'cylinder', animate: { rotateSpeed: [0, 1.8, 0], audioEmissive: { source: 'beat', amount: 1 } } },
          ],
        },
      ],
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.scene?.nodes[0]?.children).toHaveLength(3);
    expect(sanitizeCustom3DScene(result.scene)).toEqual(result);
  });

  it('清除非法类型、远程参数和颜色，限制深度、数量与范围', () => {
    const nested = Array.from({ length: 8 }).reduce<unknown>((child) => ({ kind: 'group', children: [child] }), {
      kind: 'sphere',
    });
    const result = sanitizeCustom3DScene({
      camera: { fov: 500 },
      nodes: [
        { kind: 'unsupported' },
        nested,
        { kind: 'particles', geometry: { count: 8_000 }, material: { color: '<invalid>', url: 'outside.png' } },
        ...Array.from({ length: 130 }, () => ({ kind: 'box' })),
      ],
    });
    expect(result.scene?.camera?.fov).toBe(75);
    expect(result.scene?.nodes.find((node) => node.kind === 'particles')?.geometry?.count).toBe(800);
    expect(result.scene?.nodes.length).toBeLessThanOrEqual(120);
    expect(result.diagnostics.join(' ')).toMatch(/深度|节点上限/);
    expect(result.diagnostics.join(' ')).toMatch(/不支持此字段/);
    expect(sanitizeCustom3DScene({ nodes: [{ kind: 'group' }] }).scene).toBeNull();
  });

  it('将常见 Three.js 节点别名转成受控层级，未知类型和资源字段仍产生诊断', () => {
    const plate = { type: 'Mesh', name: '唱片', geometry: { type: 'CylinderGeometry', height: 0.05 } };
    const source = { type: 'Group', name: '唱片机', children: [plate, { kind: 'BoxGeometry' }] };
    expect(sanitizeCustom3DScene({ nodes: [source] })).toEqual({
      diagnostics: [],
      scene: {
        nodes: [
          {
            kind: 'group',
            id: '唱片机',
            children: [{ kind: 'cylinder', id: '唱片', geometry: { height: 0.05 } }, { kind: 'box' }],
          },
        ],
      },
    });
    const namedGroup = sanitizeCustom3DScene({
      nodes: [
        {
          kind: 'Turntable',
          children: [
            { kind: 'box', geometry: { width: 3, height: 0.4, depth: 2 } },
            { type: 'Mesh', geometry: { kind: 'CylinderGeometry', radius: 0.82, height: 0.06 } },
          ],
        },
      ],
    });
    expect(namedGroup).toEqual({
      diagnostics: [],
      scene: {
        nodes: [
          {
            kind: 'group',
            id: 'Turntable',
            children: [
              { kind: 'box', geometry: { size: [3, 0.4, 2] } },
              { kind: 'cylinder', geometry: { radiusTop: 0.82, radiusBottom: 0.82, height: 0.06 } },
            ],
          },
        ],
      },
    });
    expect(sanitizeCustom3DScene(namedGroup.scene)).toEqual(namedGroup);
    expect(sanitizeCustom3DScene({ nodes: [{ ...source, type: 'Turntable', geometry: {} }] }).diagnostics[0]).toContain(
      'Turntable'
    );
    expect(sanitizeCustom3DScene({ nodes: [{ kind: 'tube', children: [{ kind: 'box' }] }] }).scene).toBeNull();
    expect(
      sanitizeCustom3DScene({ nodes: [{ ...plate, geometry: { ...plate.geometry, url: 'external.glb' } }] })
        .diagnostics[0]
    ).toContain('geometry.url');
  });
});
