import type {
  Custom3DCameraPatch,
  Custom3DGeometryKind,
  Custom3DLight,
  Custom3DNode,
  Custom3DSceneSpec,
  Custom3DSceneValidation,
} from '../../types/modules/scene';

import type { SceneSpec, ThemePalette } from '../../types/modules/scene';

/**
 * 舞台默认极光配色色板
 */
export const DEFAULT_SCENE_PALETTE: ThemePalette = {
  c1: '#7c5cff',
  c2: '#00d4ff',
  c3: '#ff4d94',
  bg: '#070711',
  accent: '#a78bfa',
};

/**
 * 新建工程或初始化舞台时的默认场景配置
 */
export const DEFAULT_SCENE_SPEC: SceneSpec = {
  id: 'default-scene',
  title: 'PrismReel Studio',
  subtitle: 'Rsbuild + Vue 3 + Electron · Skeleton Ready',
  aspectRatio: '16:9',
  fps: 60,
  durationSec: 10,
  shaderId: 'aurora',
  palette: DEFAULT_SCENE_PALETTE,
};

/**
 * 允许生成的节点类型。所有类型均由本地渲染器实现。
 */
const geometryKinds = [
  'group',
  'box',
  'cylinder',
  'sphere',
  'torus',
  'cone',
  'plane',
  'ring',
  'icosahedron',
  'octahedron',
  'tube',
  'particles',
  'audio-bars',
] as const satisfies readonly Custom3DGeometryKind[];

/**
 * 将模型常用的 Three.js 类型名归并到宿主允许的节点类型。未知类型仍由场景校验拒绝。
 */
const readNodeKind = (raw: unknown): Custom3DGeometryKind | undefined => {
  if (typeof raw !== 'string') return undefined;
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/geometry$/, '');
  if (name === 'object3d' || name === 'scene') return 'group';
  if (name === 'audiobars') return 'audio-bars';
  return geometryKinds.find((kind) => kind === name);
};

/**
 * 将原始几何尺寸归一到渲染器的参数。保留其余字段供白名单和范围校验。
 */
const normalizeNodeGeometry = (kind: Custom3DGeometryKind, source: Record<string, unknown>, isMesh: boolean) => {
  const parameters = { ...source };
  if (isMesh) {
    delete parameters.type;
    delete parameters.kind;
  }
  if ((kind === 'box' || kind === 'plane') && parameters.width !== undefined && parameters.height !== undefined) {
    const { width, height, depth, ...rest } = parameters;
    return { ...rest, size: rest.size ?? [width, height, depth ?? 1] };
  }
  if (kind === 'cylinder' && parameters.radius !== undefined) {
    const { radius, ...rest } = parameters;
    return { ...rest, radiusTop: rest.radiusTop ?? radius, radiusBottom: rest.radiusBottom ?? radius };
  }
  return parameters;
};

/**
 * 按几何类型收敛参数，避免派生实现接受未声明的资源或几何体。
 */
const geometryKeys: Record<Custom3DGeometryKind, readonly string[]> = {
  group: [],
  box: ['size', 'bevel'],
  cylinder: ['radiusTop', 'radiusBottom', 'height', 'radialSegments'],
  sphere: ['radius', 'radialSegments'],
  torus: ['radius', 'tube', 'radialSegments', 'tubularSegments'],
  cone: ['radius', 'height', 'radialSegments'],
  plane: ['size'],
  ring: ['innerRadius', 'outerRadius', 'radialSegments'],
  icosahedron: ['radius'],
  octahedron: ['radius'],
  tube: ['points', 'radius', 'radialSegments', 'tubularSegments'],
  particles: ['count', 'spread', 'size', 'color', 'drift', 'beatBurst'],
  'audio-bars': ['count', 'layout', 'radius', 'spacing', 'barWidth', 'maxHeight'],
};

/**
 * 校验器的通用输入来自 JSON 或 IPC。只读取有限长度数组和自有字段，收集带路径的诊断。
 */
const makeSceneValidator = () => {
  const diagnostics: string[] = [];
  const report = (path: string, reason: string): undefined => {
    if (diagnostics.length < 24) diagnostics.push(path + '：' + reason);
    return undefined;
  };
  const number =
    (min: number, max: number, integer = false) =>
    (raw: unknown, path: string): number | undefined => {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return report(path, '需要有限数值');
      if (raw < min || raw > max) report(path, '已限制在 ' + min + ' 至 ' + max);
      const clamped = Math.min(max, Math.max(min, raw));
      return integer ? Math.round(clamped) : clamped;
    };
  const choice =
    <T extends string>(values: readonly T[]) =>
    (raw: unknown, path: string): T | undefined =>
      values.find((item) => item === raw) ?? report(path, '允许值为 ' + values.join('、'));
  const boolean = (raw: unknown, path: string): boolean | undefined =>
    typeof raw === 'boolean' ? raw : report(path, '需要布尔值');
  const color = (raw: unknown, path: string): string | undefined =>
    typeof raw === 'string' && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(raw) ? raw : report(path, '需要十六进制颜色');
  const vector =
    (count: number, min: number, max: number) =>
    (raw: unknown, path: string): number[] | undefined => {
      if (!Array.isArray(raw) || raw.length !== count) return report(path, '坐标维数不正确');
      const values = raw.map((entry, index) => number(min, max)(entry, path + '[' + index + ']'));
      return values.every((entry) => entry !== undefined) ? values : undefined;
    };
  const object = <T>(
    raw: unknown,
    path: string,
    fields: Record<string, (value: unknown, name: string) => unknown>
  ): T | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return report(path, '需要 JSON 对象');
    const source = raw as Record<string, unknown>;
    for (const field of Object.keys(source)) {
      if (!Object.hasOwn(fields, field)) report(path + '.' + field, '不支持此字段');
    }
    const result: Record<string, unknown> = {};
    for (const [field, validate] of Object.entries(fields)) {
      if (!Object.hasOwn(source, field) || source[field] === undefined) continue;
      const value = validate(source[field], path + '.' + field);
      if (value !== undefined) result[field] = value;
    }
    return result as T;
  };
  const array =
    <T>(limit: number, validate: (value: unknown, path: string) => T | undefined) =>
    (raw: unknown, path: string): T[] | undefined => {
      if (!Array.isArray(raw)) return report(path, '需要数组');
      if (raw.length > limit) report(path, '最多保留 ' + limit + ' 项');
      return raw.slice(0, limit).flatMap((entry, index) => {
        const value = validate(entry, path + '[' + index + ']');
        return value === undefined ? [] : [value];
      });
    };
  const position = vector(3, -100, 100);
  return { diagnostics, report, number, choice, boolean, color, vector, object, array, position };
};

/**
 * 过滤分镜相机字段。分镜只覆盖镜头与灯光倍率，场景模型和素材持续复用。
 */
const checkCamera = (
  validator: ReturnType<typeof makeSceneValidator>,
  value: unknown,
  path: string
): Custom3DCameraPatch | undefined => {
  const { object, number, position } = validator;
  return object<Custom3DCameraPatch>(value, path, {
    fov: number(24, 75),
    position,
    lookAt: position,
    lightIntensity: number(0, 3),
    motion: (motion, key) =>
      object(motion, key, {
        orbitSpeed: number(-5, 5),
        orbitRadius: number(0, 25),
        swayAmp: number(0, 8),
        swayFreq: number(0, 8),
        beatZoom: number(0, 0.5),
        panOffset: number(-8, 8),
      }),
  });
};

/**
 * 为段落相机保留有效 JSON 参数，非法或缺省输入留给基础相机。
 */
export const sanitizeCustom3DCameraPatch = (raw: unknown): Custom3DCameraPatch | undefined =>
  raw === undefined ? undefined : checkCamera(makeSceneValidator(), raw, 'camera3dPatch');

/**
 * 在 Worker、存储与渲染器之间共享场景约束。拒绝未知内容并限制网格、嵌套、灯光和实例预算。
 *
 * @param raw 不受信任的场景描述。
 * @returns 可以渲染和持久化的纯 JSON 场景及用于反思的诊断。
 */
export const sanitizeCustom3DScene = (raw: unknown): Custom3DSceneValidation => {
  const validator = makeSceneValidator();
  const { diagnostics, report, number, choice, boolean, color, vector, object, array, position } = validator;
  const axis = choice(['x', 'y', 'z'] as const);
  const signal = choice(['bass', 'mid', 'high', 'beat', 'pan'] as const);
  const small = number(0.005, 60);
  let nodeCount = 0;
  let shadows = 0;

  const readNode = (rawNode: unknown, path: string, depth: number): Custom3DNode | undefined => {
    if (depth > 6 || nodeCount >= 120) return report(path, '超过场景树深度或节点上限');
    nodeCount += 1;
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) return report(path, '需要 JSON 对象');
    const { type, name, ...source } = rawNode as Record<string, unknown>;
    const rawKind = source.kind ?? type;
    const isMesh = typeof rawKind === 'string' && rawKind.trim().toLowerCase() === 'mesh';
    const geometry =
      source.geometry && typeof source.geometry === 'object' && !Array.isArray(source.geometry)
        ? (source.geometry as Record<string, unknown>)
        : undefined;
    const geometryType = geometry?.type ?? geometry?.kind;
    const declaredKind = readNodeKind(isMesh ? geometryType : rawKind);
    const namedGroup =
      !isMesh &&
      (rawKind === undefined || typeof rawKind === 'string') &&
      Array.isArray(source.children) &&
      source.children.length > 0 &&
      !['geometry', 'material', 'castShadow', 'receiveShadow'].some((key) => Object.hasOwn(source, key));
    const kind = declaredKind ?? (namedGroup ? 'group' : undefined);
    if (!kind || (isMesh && kind === 'group')) {
      const received = isMesh ? geometryType : rawKind;
      const detail = typeof received === 'string' ? '收到「' + received.slice(0, 64) + '」，' : '';
      return report(isMesh ? path + '.geometry.type' : path + '.kind', detail + '允许值为 ' + geometryKinds.join('、'));
    }
    if (geometry) source.geometry = normalizeNodeGeometry(kind, geometry, isMesh);
    if (source.id === undefined && (name !== undefined || (!declaredKind && rawKind !== undefined))) {
      source.id = name ?? rawKind;
    }
    const node = object<Custom3DNode>({ ...source, kind }, path, {
      kind: () => kind,
      id: (id, name) => (typeof id === 'string' ? id.slice(0, 64) : report(name, '需要节点名称')),
      position,
      rotation: vector(3, -100, 100),
      scale: vector(3, 0.005, 40),
      castShadow: boolean,
      receiveShadow: boolean,
      geometry: (geo, key) => {
        const rules = {
          size: kind === 'particles' ? number(0.005, 5) : vector(3, 0.005, 60),
          bevel: number(0, 3),
          radius: small,
          radiusTop: number(0, 60),
          radiusBottom: number(0, 60),
          innerRadius: number(0, 59),
          outerRadius: small,
          height: small,
          tube: small,
          radialSegments: number(3, 64, true),
          tubularSegments: number(3, 96, true),
          points: array(24, position),
          count: kind === 'particles' ? number(1, 800, true) : number(8, 32, true),
          spread: small,
          color,
          drift: number(0, 8),
          beatBurst: number(0, 8),
          layout: choice(['line', 'arc', 'circle'] as const),
          spacing: small,
          barWidth: small,
          maxHeight: small,
        };
        return object(
          geo,
          key,
          Object.fromEntries(Object.entries(rules).filter(([field]) => geometryKeys[kind].includes(field)))
        );
      },
      material: (mat, key) =>
        object(mat, key, {
          color,
          emissive: color,
          metalness: number(0, 1),
          roughness: number(0.04, 1),
          emissiveIntensity: number(0, 4),
          clearcoat: number(0, 1),
          clearcoatRoughness: number(0, 1),
          opacity: number(0.05, 1),
          transparent: boolean,
          wireframe: boolean,
          textureRepeat: vector(2, 0.1, 16),
          texture: choice([
            'none',
            'vinyl-grooves',
            'walnut-wood',
            'brushed-metal',
            'carbon-grid',
            'frosted-glass',
            'neon-stripes',
            'album-label',
          ] as const),
        }),
      animate: (motion, key) =>
        object(motion, key, {
          rotateSpeed: vector(3, -20, 20),
          bob: (part, name) => {
            const value = object<{ axis?: 'x' | 'y' | 'z'; amp?: number; freq?: number; phase?: number }>(part, name, {
              axis,
              amp: number(0, 12),
              freq: number(0, 12),
              phase: number(-20, 20),
            });
            return value
              ? { axis: value.axis ?? 'y', amp: value.amp ?? 0, freq: value.freq ?? 1, phase: value.phase }
              : undefined;
          },
          orbit: (part, name) => {
            const value = object<{ radius?: number; speed?: number; phase?: number }>(part, name, {
              radius: number(0, 20),
              speed: number(-12, 12),
              phase: number(-20, 20),
            });
            return value ? { radius: value.radius ?? 0, speed: value.speed ?? 1, phase: value.phase } : undefined;
          },
          ...Object.fromEntries(
            ['audioScale', 'audioRotate', 'audioOffset', 'audioEmissive'].map((name) => [
              name,
              (part: unknown, keyPath: string) => {
                const value = object<Record<string, unknown>>(part, keyPath, {
                  ...(name === 'audioEmissive'
                    ? {}
                    : {
                        axis: name === 'audioScale' ? choice(['all', 'x', 'y', 'z'] as const) : axis,
                      }),
                  source: signal,
                  amount: number(-8, 8),
                });
                return value
                  ? { ...(name === 'audioEmissive' ? {} : { axis: 'y' }), source: 'beat', amount: 0, ...value }
                  : undefined;
              },
            ])
          ),
        }),
      children: array(120, (child, name) => readNode(child, name, depth + 1)),
    });
    if (!node) return undefined;
    if (kind === 'tube' && (!node.geometry?.points || node.geometry.points.length < 2)) {
      return report(path + '.geometry.points', '曲线至少需要两个有效点');
    }
    return node;
  };

  const scene = object<Custom3DSceneSpec>(raw, 'scene-3d', {
    environment: (environment, path) =>
      object(environment, path, {
        bgColor: color,
        ambientIntensity: number(0, 4),
        envPreset: choice(['warm-vinyl', 'cool-neon', 'obsidian-gold', 'soft-dusk'] as const),
        fog: (fog, key) => {
          const value = object<{ color?: string; near?: number; far?: number }>(fog, key, {
            color,
            near: number(0.1, 90),
            far: number(0.2, 150),
          });
          if (!value) return undefined;
          const near = value.near ?? 5;
          return { color: value.color ?? '#13121a', near, far: Math.max(near + 0.1, value.far ?? 30) };
        },
        hemisphere: (hemisphere, key) => {
          const value = object<{ skyColor?: string; groundColor?: string; intensity?: number }>(hemisphere, key, {
            skyColor: color,
            groundColor: color,
            intensity: number(0, 6),
          });
          return value ? { skyColor: '#f7e5d1', groundColor: '#201917', intensity: 0.5, ...value } : undefined;
        },
      }),
    camera: (camera, key) => checkCamera(validator, camera, key),
    lights: array(6, (light, path) => {
      const item = object<Custom3DLight>(light, path, {
        type: choice(['directional', 'point', 'spot'] as const),
        color,
        position,
        target: position,
        intensity: number(0, 150),
        angle: number(0.05, 1.56),
        penumbra: number(0, 1),
        distance: number(0, 100),
        castShadow: boolean,
        beatPulse: number(0, 4),
        orbitSpeed: number(-8, 8),
      });
      if (!item?.type) return report(path + '.type', '需要合法灯光类型');
      if (item.castShadow) {
        shadows += 1;
        if (shadows > 2) {
          report(path + '.castShadow', '最多允许两盏投射阴影的灯');
          item.castShadow = false;
        }
      }
      return item;
    }),
    nodes: array(120, (node, path) => readNode(node, path, 1)),
  });
  const hasDrawable = (nodes: readonly Custom3DNode[]): boolean =>
    nodes.some((node) => node.kind !== 'group' || hasDrawable(node.children ?? []));
  if (!scene?.nodes || !hasDrawable(scene.nodes)) {
    report('scene-3d.nodes', '至少需要一个可绘制的节点');
    return { scene: null, diagnostics };
  }
  return { scene, diagnostics };
};
