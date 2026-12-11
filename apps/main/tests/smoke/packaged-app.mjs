import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { access, copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { inspectDirectorTurn } from './director-turn.mjs';
import { inspectDirectorThree } from './director-three.mjs';

/**
 * 故意包含整型与浮点混算错误的 GLSL 300 es 片段源码，用于实机验证编译自检与静默自动修复闭环。
 */
const BROKEN_CUSTOM_GLSL = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
out vec4 outColor;
void main() {
  float illegalSum = 1 + 0.5;
  outColor = vec4(illegalSum, 0.2, 0.4, 1.0);
}`;

/**
 * 合法的暗夜樱花星尘自定义 WebGL2 GLSL 300 es 源码，用于修复回包与实机渲染验证。
 */
const VALID_CUSTOM_GLSL = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uPan;
uniform float uBright;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  uv.x -= uPan * 0.08;
  float r = length(uv);
  float angle = atan(uv.y, uv.x);

  vec3 col = mix(uC0, uC1 * 0.44, exp(-r * 2.0));

  float ringRadius = 0.42 + uBass * 0.14 + sin(angle * 5.0 + uTime * 0.9) * 0.035;
  float ring = exp(-abs(r - ringRadius) * 16.0) * (0.55 + uBeat * 0.85);
  col += mix(uC1, uC2, 0.65) * ring * 0.95;

  float petals = 0.0;
  for (float layer = 1.0; layer <= 3.0; layer += 1.0) {
    vec2 gridUv = uv * (4.0 + layer * 2.4);
    gridUv.y += uTime * (0.28 + layer * 0.11);
    gridUv.x += sin(uTime * 0.5 + layer + gridUv.y * 0.7) * 0.22;
    vec2 id = floor(gridUv);
    vec2 gv = fract(gridUv) - 0.5;
    float rnd = hash21(id + layer * 17.0);
    if (rnd > 0.68) {
      vec2 offs = vec2(fract(rnd * 31.7) - 0.5, fract(rnd * 73.1) - 0.5) * 0.55;
      float d = length(gv - offs);
      float glow = smoothstep(0.16, 0.015, d) * (0.45 + 0.55 * sin(uTime * 2.2 + rnd * 12.0));
      petals += glow / layer;
    }
  }
  col += uC2 * petals * (0.85 + uHigh * 0.9);

  float vignette = smoothstep(1.38, 0.25, r);
  col *= (0.48 + 0.52 * vignette) * uBright;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

/**
 * 本机冒烟使用的原创三维场景，覆盖木纹、铜质唱臂、黑胶槽纹、强拍灯光和摄影棚反射。
 */
const THREE_TURNTABLE_SCENE = {
  environment: { bgColor: '#17131d', envPreset: 'warm-vinyl', ambientIntensity: 0.72 },
  camera: { position: [5.0, 4.3, 6.2], lookAt: [0, 0.38, 0], fov: 38, motion: { orbitSpeed: 0.15, beatZoom: 0.14 } },
  lights: [
    {
      type: 'spot',
      position: [2, 5, 3],
      color: '#ffe4ad',
      intensity: 110,
      angle: 0.8,
      penumbra: 0.8,
      castShadow: true,
      beatPulse: 0.36,
    },
    { type: 'point', position: [-3, 2, -2], color: '#8db8ff', intensity: 35 },
  ],
  nodes: [
    {
      kind: 'plane',
      id: '地面',
      geometry: { size: [30, 24, 1] },
      rotation: [-1.5708, 0, 0],
      receiveShadow: true,
      material: { color: '#27212a', roughness: 0.78 },
    },
    {
      kind: 'box',
      id: '胡桃木机身',
      position: [0, 0.3, 0],
      geometry: { size: [4.2, 0.48, 3.2], bevel: 0.1 },
      material: { color: '#bd8b64', texture: 'walnut-wood', clearcoat: 0.62, roughness: 0.33 },
      castShadow: true,
      receiveShadow: true,
    },
    {
      kind: 'cylinder',
      id: '拉丝铝托盘',
      position: [-0.48, 0.61, 0],
      geometry: { radiusTop: 1.26, radiusBottom: 1.26, height: 0.12, radialSegments: 64 },
      material: { color: '#cfd2db', texture: 'brushed-metal', roughness: 0.28, metalness: 0.85 },
      castShadow: true,
    },
    {
      kind: 'group',
      id: '唱片转轴',
      position: [-0.48, 0.71, 0],
      animate: { rotateSpeed: [0, 1.7, 0] },
      children: [
        {
          kind: 'cylinder',
          id: '旋转黑胶',
          geometry: { radiusTop: 1.19, radiusBottom: 1.19, height: 0.045, radialSegments: 64 },
          material: { color: '#656478', texture: 'vinyl-grooves', roughness: 0.36, metalness: 0.35, clearcoat: 0.72 },
        },
        {
          kind: 'cylinder',
          id: '曲名贴纸',
          position: [0, 0.03, 0],
          geometry: { radiusTop: 0.35, radiusBottom: 0.35, height: 0.02 },
          material: { texture: 'album-label', roughness: 0.54 },
        },
      ],
    },
    {
      kind: 'cylinder',
      id: '唱臂底座',
      position: [1.47, 0.7, -0.82],
      geometry: { radiusBottom: 0.18, radiusTop: 0.18, height: 0.3 },
      material: { color: '#d8ba94', metalness: 0.85, roughness: 0.28 },
      castShadow: true,
    },
    {
      kind: 'tube',
      id: 'S 型金属唱臂',
      geometry: {
        points: [
          [1.47, 0.87, -0.82],
          [1.54, 0.85, -0.28],
          [1.35, 0.82, 0.43],
          [0.97, 0.79, 0.56],
          [0.69, 0.75, 0.32],
        ],
        radius: 0.05,
      },
      material: { color: '#e2c49c', metalness: 0.86, roughness: 0.2, texture: 'brushed-metal' },
      castShadow: true,
    },
    {
      kind: 'box',
      id: '唱头',
      position: [0.7, 0.72, 0.33],
      geometry: { size: [0.29, 0.12, 0.18], bevel: 0.025 },
      material: { color: '#d2bb99', metalness: 0.62, roughness: 0.25 },
      castShadow: true,
    },
    {
      kind: 'sphere',
      id: '强拍指示灯',
      position: [1.46, 0.59, 1.18],
      geometry: { radius: 0.064 },
      material: { color: '#fd9660', emissive: '#ff6a2a', emissiveIntensity: 1.2 },
      animate: { audioEmissive: { source: 'beat', amount: 2 } },
    },
    {
      kind: 'particles',
      id: '空气浮尘',
      position: [0, 2, 0],
      geometry: { count: 40, spread: 7, drift: 0.16, size: 0.025, color: '#ffe6b5' },
    },
  ],
};

/**
 * 启动本机 Mock OpenAI 兼容 SSE 服务：
 * 第 1 次请求流式返回含思考链 + 故意语法报错的自定义 GLSL；
 * 第 2 次修复请求校验收到了真实 WebGL2 报错日志，再流式返回合法自定义 GLSL。
 */
async function startMockLlmServer() {
  const recordedRequests = [];

  const sendSseChunks = async (res, frames) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    for (const delta of frames) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      await delay(15);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  };

  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const latestInput = JSON.parse(rawBody).messages.at(-1)?.content ?? '';
      const reqIndex = recordedRequests.length;
      recordedRequests.push({
        url: req.url ?? '',
        authorization: req.headers.authorization ?? '',
        body: rawBody,
      });

      if (latestInput.includes('Windows 原创冒烟')) {
        const correcting = latestInput.includes('宿主拒绝原因');
        const actions = [
          correcting
            ? { repairIndex: 1, tool: 'update_scene', args: { shaderId: 'custom' } }
            : { tool: 'update_scene', args: { shaderId: 'velvet-bokeh' } },
        ];
        const summary = correcting ? '低频星尘与夜色涟漪' : '午夜迷醉柔光';
        void sendSseChunks(res, [
          { content: correcting ? '让散开的暗红星尘回应低频。\n\n' : '使用午夜迷醉柔光。\n\n' },
          { content: '```director-actions\n' + JSON.stringify({ actions, summary }) + '\n```' },
          ...(correcting ? [{ content: '\n```glsl\n' + VALID_CUSTOM_GLSL + '\n```' }] : []),
        ]);
        return;
      }

      if (latestInput.includes('能不能3D建模一个唱片机')) {
        const correcting = latestInput.includes('宿主拒绝原因');
        const root = correcting
          ? { kind: 'Turntable', name: '唱片机' }
          : { kind: 'Turntable', id: '唱片机', geometry: {} };
        const scene = { ...THREE_TURNTABLE_SCENE, nodes: [{ ...root, children: THREE_TURNTABLE_SCENE.nodes }] };
        void sendSseChunks(res, [
          { content: '我会搭建暖光下的胡桃木唱片机。\n\n' },
          { content: '```scene-3d\n' + JSON.stringify(scene) + '\n```' },
        ]);
        return;
      }

      if (latestInput.includes('Windows 3D 冒烟分镜')) {
        if (latestInput.includes('离线切分出的情绪段落')) {
          const ids = [...latestInput.matchAll(/id=([a-z0-9-]+) \| kind=/gi)].map((match) => match[1]);
          const sections = ids.map((id, index) => ({
            id,
            label: index % 2 ? '唱片全景' : '唱针近景',
            transition: 'crossfade',
            transitionSec: 0.65,
            camera3dPatch: {
              fov: index % 2 ? 48 : 29,
              position: index % 2 ? [3, 4, 6] : [4, 3, 4],
              motion: { orbitSpeed: 0.15 },
              lightIntensity: index % 2 ? 1.2 : 0.85,
            },
          }));
          void sendSseChunks(res, [
            { content: JSON.stringify({ sections, summary: '同一舞台的唱针特写与唱片机全景' }) },
          ]);
        } else {
          const actions = [{ tool: 'plan_storyboard', args: { action: 'generate', mode: 'song-custom-3d' } }];
          void sendSseChunks(res, [
            { content: '我会沿用唱片机，通过镜头切换编排整曲。\n\n' },
            { content: '```director-actions\n' + JSON.stringify({ actions }) + '\n```' },
          ]);
        }
        return;
      }

      if (latestInput.includes('Windows 冒烟复合音频动作') && !rawBody.includes('离线切分出的情绪段落')) {
        const actions = [
          {
            tool: 'update_scene',
            args: {
              channelWatermark: 'T&M电台',
              lyricScale: 0.82,
              lyricOffsetSec: -1.2,
              postFx: { preset: 'cinema', grain: 0.72 },
            },
          },
          { tool: 'update_audio_fx', args: { preset: 'slowed-reverb', playbackRate: 0.88 } },
          { tool: 'trim_audio', args: { mode: 'custom', startSec: 2, endSec: 14, enableFade: false } },
          { tool: 'plan_storyboard', args: { action: 'generate', transitionStyle: 'zoom-cut' } },
        ];
        void sendSseChunks(res, [
          { content: '我会先应用声场、裁剪和画面设置，再编排分镜。\n\n' },
          { content: '```director-actions\n' + JSON.stringify({ summary: '慢放电影剪辑', actions }) + '\n```' },
        ]);
        return;
      }

      if (latestInput.includes('保留这张原图，改 9:16，再帮我找几张雨夜图')) {
        const isReflection = rawBody.includes('宿主拒绝原因');
        const required = /必须使用的背景编号：(img-[a-z0-9-]+)/i.exec(rawBody)?.[1];
        const actions = isReflection
          ? [
              {
                repairIndex: 2,
                tool: 'update_scene',
                args: {
                  shaderId: 'image-backdrop',
                  aspectRatio: '9:16',
                  backgroundImage: { assetId: required, focalY: 0.37, dim: 0.5 },
                },
              },
            ]
          : [
              { tool: 'update_scene', args: { shaderId: 'ink-landscape', aspectRatio: '9:16' } },
              { tool: 'update_scene', args: { shaderId: 'neon-stage' } },
              { tool: 'search_images', args: { query: 'rainy neon city night' } },
            ];
        void sendSseChunks(res, [
          { content: '我会保留**原图**，将画幅调整为竖屏。\n\n' },
          { content: '```director-actions\n' + JSON.stringify({ summary: '原图竖屏', actions }) + '\n```' },
        ]);
        return;
      }

      if (latestInput.includes('Windows 冒烟起始页音频等待')) {
        const hasAudio = latestInput.includes('【当前曲目上下文】曲名：') && !latestInput.includes('尚未导入本地音频');
        void sendSseChunks(res, [
          { content: hasAudio ? '音频已就绪，我会处理声场和裁剪。\n\n' : '未读到真实音轨。\n\n' },
          {
            content:
              '```director-actions\n' +
              JSON.stringify({
                actions: [
                  { tool: 'update_audio_fx', args: { preset: '8d-orbit' } },
                  { tool: 'trim_audio', args: { mode: 'custom', startSec: 1, endSec: 10, enableFade: false } },
                ],
              }) +
              '\n```',
          },
        ]);
        return;
      }

      if (latestInput.includes('Windows 冒烟保留原图分镜') && !rawBody.includes('离线切分出的情绪段落')) {
        void sendSseChunks(res, [
          { content: '我会继续以原图编排镜头。\n\n' },
          {
            content:
              '```director-actions\n' +
              JSON.stringify({
                actions: [
                  {
                    tool: 'plan_storyboard',
                    args: { action: 'generate', mode: 'image-cinema', transitionStyle: 'beat-flash' },
                  },
                ],
              }) +
              '\n```',
          },
        ]);
        return;
      }

      if (latestInput.includes('Windows 冒烟当前分镜背景')) {
        const knowsBackground = rawBody.includes('整曲分镜正在接管画面') && rawBody.includes('画面正显示');
        void sendSseChunks(res, [
          { content: knowsBackground ? '我看到了当前段落正在显示原图。' : '缺少当前分镜画面。' },
        ]);
        return;
      }

      if (rawBody.includes('离线切分出的情绪段落')) {
        const idMatches = [...rawBody.matchAll(/id=([a-z0-9-]+) \| kind=/gi)].map((m) => m[1]);
        const custom = rawBody.includes('【分镜模式】song-custom');
        const image = rawBody.includes('【分镜模式】image-cinema');
        const secIds = idMatches.length >= 2 ? idMatches : ['section-1', 'section-2', 'section-3'];
        const templates = [
          {
            label: '深海静谧起势',
            shaderId: 'ocean-glow',
            palette: { bg: '#081a24', c1: '#175761', c2: '#52d6a3', c3: '#0e353d', accent: '#6ee7b7' },
            foregroundMode: 'minimal-cinema',
            lyricStyle: 'cinema-line',
            intensity: 0.85,
            speed: 0.82,
            postFxPreset: 'cinema',
            transition: 'crossfade',
            transitionSec: 0.65,
          },
          {
            label: '副歌 Drop 声浪引爆',
            shaderId: 'sonic-terrain',
            palette: { bg: '#03060d', c1: '#2563eb', c2: '#38bdf8', c3: '#0b1830', accent: '#7dd3fc' },
            foregroundMode: 'sound-rail',
            lyricStyle: 'editorial-kinetic',
            intensity: 1.45,
            speed: 1.25,
            postFxPreset: 'live-punch',
            transition: 'beat-flash',
            transitionSec: 0.6,
          },
          {
            label: '尾奏余韵渐暗',
            shaderId: 'prism-aurora',
            palette: { bg: '#0a0f24', c1: '#24387a', c2: '#52d1b8', c3: '#14224a', accent: '#7dd3fc' },
            foregroundMode: 'minimal-cinema',
            lyricStyle: 'focus-depth',
            intensity: 0.9,
            speed: 0.88,
            postFxPreset: 'cinema',
            transition: 'zoom-cut',
            transitionSec: 0.7,
          },
        ];
        void sendSseChunks(res, [
          {
            content:
              JSON.stringify({
                summary: '暗夜深海前奏 → 全息声浪副歌强拍闪切 → 流体极光余韵收束',
                sections: secIds.map((id, idx) => ({
                  id,
                  ...templates[idx % templates.length],
                  ...(custom ? { customShaderKey: idx % 2 ? 'chorus' : 'main' } : {}),
                  ...(image
                    ? {
                        shaderId: 'cosmic-nebula',
                        backgroundImagePatch: { assetId: 'invalid-model-asset', zoom: idx % 2 ? 1.3 : 1.07 },
                      }
                    : {}),
                })),
              }) +
              (custom
                ? '\n```glsl:main\n' + VALID_CUSTOM_GLSL + '\n```\n```glsl:chorus\n' + BROKEN_CUSTOM_GLSL + '\n```'
                : ''),
          },
        ]);
        return;
      }

      if (rawBody.includes('九宫格实测亮度')) {
        // 第 3 次请求：V2-3 AI 封面构图智能择位（校验携带真实 Canvas/WebGL2 九宫格亮度分布）
        void sendSseChunks(res, [
          {
            content: JSON.stringify({
              style: 'floating-card',
              anchor: 'top-left',
              xRatio: 0.16,
              yRatio: 0.25,
              scale: 0.96,
              moodQuery: 'midnight sakura stardust minimal',
              reason: '已感知画布九宫格暗区与樱花星尘主体，落位于左上留白',
            }),
          },
        ]);
        return;
      }

      if (reqIndex === 0) {
        const sceneJson = JSON.stringify({
          summary: '夜樱星尘 · 自定义GLSL',
          shaderId: 'custom',
          palette: {
            bg: '#060812',
            c1: '#581c87',
            c2: '#f472b6',
            c3: '#1e1b4b',
            accent: '#f9a8d4',
          },
          intensity: 1.25,
          speed: 1.05,
          foregroundMode: 'minimal-cinema',
          lyricStyle: 'focus-depth',
        });
        void sendSseChunks(res, [
          { reasoning_content: '分析曲目低音鼓点与樱花夜色构图，准备编写自定义 WebGL2 GLSL 300 es 着色器…' },
          { content: '已为你编写暗夜霓虹樱花星尘着色器，' },
          { content: '配合低频鼓点脉冲与 8D 左右声像缓缓漂移。\n\n' },
          { content: '```scene-json\n' + sceneJson + '\n```\n\n```glsl\n' + BROKEN_CUSTOM_GLSL + '\n```' },
        ]);
        return;
      }

      const fixedShader = latestInput.includes('暗夜深海前奏')
        ? VALID_CUSTOM_GLSL.replace('0.85 + uHigh * 0.9', '1.15 + uHigh * 0.9')
        : VALID_CUSTOM_GLSL;
      void sendSseChunks(res, [
        { content: '已修正整型与浮点类型混算问题并重构星尘光照衰减。\n\n' },
        { content: '```glsl\n' + fixedShader + '\n```' },
      ]);
    });
  });

  // 定向用例的公网 HTTPS 请求走本机拒绝代理，模型流仍可直接走回环地址。
  server.on('connect', (_request, socket) => socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    recordedRequests,
  };
}

/**
 * 构造一份带有明显高潮能量段的 18 秒单声道 16-bit PCM WAV 字节流，供实机测试 Web Worker 解码与波形裁剪。
 */
function createTestWavBuffer(durationSec = 18, sampleRate = 22_050) {
  const numSamples = durationSec * sampleRate;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const amp = t >= 6 && t < 15 ? 0.72 : 0.16;
    const beat = Math.exp(-((t * 2) % 1) * 14);
    const val =
      (Math.sin(2 * Math.PI * 110 * t) * 0.65 + Math.sin(2 * Math.PI * 440 * t) * 0.35) * amp * (0.45 + beat * 0.55);
    buffer.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(val * 32767))), 44 + i * 2);
  }
  return buffer;
}

/**
 * 在打包后的工作台里操作真实控件，验证 Vue 路由、Preload、主进程与 UtilityProcess AI 导演完整链路。
 */
async function inspectWorkspace(testAudioPath, mockBaseUrl, studioTheme) {
  /**
   * 等待界面或 IPC 观测结果，避免将尚未完成的异步检查当成通过。
   *
   * @param {() => unknown | Promise<unknown>} check 返回真值时表示可继续。
   * @param {string} description 超时时的错误说明。
   * @param {number} timeoutMs 允许等待的毫秒数。
   */
  const waitUntil = async (check, description, timeoutMs = 5_000) => {
    const deadline = Date.now() + timeoutMs;
    while (!(await check())) {
      if (Date.now() >= deadline) throw new Error(description);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  const root = document.documentElement;
  const primary = () => getComputedStyle(root).getPropertyValue('--color-primary').trim().toLowerCase();
  await waitUntil(() => document.querySelector('.dashboard-page'), '工作台路由未渲染。');

  const cards = [...document.querySelectorAll('.dashboard-page__card')];
  if (cards.length !== 5 || cards.some((card) => card.getBoundingClientRect().height <= 0)) {
    throw new Error('工作台主视觉与状态卡片未正确渲染。');
  }

  const logo = document.querySelector('.layout-header__logo');
  const faviconLink = document.querySelector('link[rel="icon"]');
  if (!logo || !faviconLink) throw new Error('工作台缺少标志或页签图标。');
  const favicon = new Image();
  favicon.src = faviconLink.href;
  await Promise.all([logo.decode(), favicon.decode()]);

  const api = window.electronAPI;
  const info = await api.app.getInfo();
  const initialState = await api.window.getState();
  if (root.dataset.theme !== 'dark' || primary() !== '#42b883') {
    throw new Error('干净配置的深色主题不正确。');
  }

  if (document.querySelectorAll('.layout-header__actions button').length !== 4) {
    throw new Error('标题栏右侧应保留四个窗口控制按钮。');
  }
  if (!document.querySelector('.layout-side.glass-card')) throw new Error('侧栏缺少通用卡片样式。');

  const pin = document.querySelector('.layout-header__action[aria-pressed]');
  let receivedState;
  let isAlwaysOnTop;
  const unsubscribe = api.window.onStateChanged((state) => {
    receivedState = state;
  });
  try {
    pin.click();
    await waitUntil(
      () => pin.getAttribute('aria-pressed') === 'true' && receivedState?.isAlwaysOnTop === true,
      '置顶状态未回传给标题栏和独立订阅。'
    );
    ({ isAlwaysOnTop } = await api.window.getState());
  } finally {
    unsubscribe();
  }

  // 取消置顶仍会刷新标题栏，用同一次推送检查已注销的回调是否被移除。
  pin.click();
  await waitUntil(() => pin.getAttribute('aria-pressed') === 'false', '注销独立订阅后，标题栏未收到窗口状态。');
  if (receivedState?.isAlwaysOnTop !== true) throw new Error('已注销的订阅仍收到了窗口状态。');

  // 打开侧边栏底部设置弹窗并校验左右分栏、主题区与模型区切换。
  const settingsBtn = document.querySelector('.layout-side__footer button');
  if (!settingsBtn) throw new Error('侧边栏缺少设置按钮。');
  settingsBtn.click();
  await waitUntil(() => document.querySelector('.settings-dialog'), '点击设置按钮未打开设置弹窗。');

  const lightThemeBtn = [...document.querySelectorAll('.appearance-panel__modes [role="radio"]')].find(
    (el) => el.textContent?.trim() === '浅色'
  );
  if (!lightThemeBtn) throw new Error('主题设置缺少浅色模式。');
  lightThemeBtn.click();
  await waitUntil(
    () =>
      root.dataset.theme === 'light' &&
      lightThemeBtn.getAttribute('aria-checked') === 'true' &&
      !lightThemeBtn.disabled,
    '通过设置切换浅色主题失败。'
  );
  if (primary() !== '#17843a') throw new Error('浅色主题强调色不正确。');

  // 实测外观设置中 6 套品牌强调色点选切换、CSS 实时联动与主进程持久化。
  const cobaltDot = [...document.querySelectorAll('.appearance-panel__accent-dot')].find(
    (el) => el.getAttribute('aria-label') === '钴海蓝'
  );
  const emeraldDot = [...document.querySelectorAll('.appearance-panel__accent-dot')].find(
    (el) => el.getAttribute('aria-label') === '翡翠绿'
  );
  if (!cobaltDot || !emeraldDot) throw new Error('外观设置缺少品牌强调色选择圆点。');
  cobaltDot.click();
  await waitUntil(
    () => root.dataset.accent === 'cobalt' && primary().toLowerCase() === '#1d63c6',
    '切换到钴海蓝强调色失败。'
  );
  if ((await api.theme.getAccent()) !== 'cobalt') {
    throw new Error('品牌强调色未成功持久化到主进程。');
  }
  emeraldDot.click();
  await waitUntil(
    () => root.dataset.accent === 'emerald' && primary().toLowerCase() === '#17843a',
    '切回默认翡翠绿强调色失败。'
  );

  if (studioTheme === 'dark') {
    const darkThemeBtn = [...document.querySelectorAll('.appearance-panel__modes [role="radio"]')].find(
      (el) => el.textContent?.trim() === '深色'
    );
    if (!darkThemeBtn) throw new Error('主题设置缺少深色模式。');
    darkThemeBtn.click();
    await waitUntil(
      () => root.dataset.theme === 'dark' && darkThemeBtn.getAttribute('aria-checked') === 'true',
      '通过设置切换深色主题失败。'
    );
  }

  const aboutNavBtn = [...document.querySelectorAll('.settings-dialog__nav-item')].find((el) =>
    el.textContent?.includes('关于与更新')
  );
  if (!aboutNavBtn) throw new Error('设置弹窗缺少「关于与更新」导航项。');
  aboutNavBtn.click();
  const updateSwitches = [
    ['启动时自动检查更新', 'autoCheck'],
    ['接收预发布测试版', 'includePrerelease'],
  ];
  for (const [label, field] of updateSwitches) {
    const selector = `.about-panel input.base-switch[role="switch"][aria-label="${label}"]`;
    await waitUntil(() => document.querySelector(selector), `关于与更新缺少「${label}」开关。`);
    const toggle = document.querySelector(selector);
    const original = (await api.update.getPreferences()).preferences[field];
    toggle.click();
    await waitUntil(
      async () =>
        !toggle.disabled &&
        toggle.checked === !original &&
        (await api.update.getPreferences()).preferences[field] === !original,
      `切换「${label}」后界面与已保存状态不一致。`
    );
    toggle.click();
    await waitUntil(
      async () =>
        !toggle.disabled &&
        toggle.checked === original &&
        (await api.update.getPreferences()).preferences[field] === original,
      `恢复「${label}」失败。`
    );
  }

  const modelsNavBtn = [...document.querySelectorAll('.settings-dialog__nav-item')].find((el) =>
    el.textContent?.includes('模型')
  );
  if (!modelsNavBtn) throw new Error('设置弹窗缺少模型导航项。');
  modelsNavBtn.click();
  await waitUntil(() => document.querySelector('.models-panel'), '切换到模型设置页失败。');

  // 验证本地 node:sqlite + safeStorage 模型配置的完整增查改删链路，并确认绝不回传明文密钥。
  const initialModels = await api.models.list();
  if (!Array.isArray(initialModels) || initialModels.length !== 0) {
    throw new Error('干净配置下本地模型列表应为空。');
  }

  const fakeApiKey = 'sk-prismreel-smoke-secret-9876';
  const savedModel = await api.models.save({
    provider: 'deepseek',
    name: 'DeepSeek 测试',
    baseUrl: 'https://api.deepseek.com/v1/',
    modelId: 'deepseek-chat',
    apiKey: fakeApiKey,
    isDefault: true,
  });
  if (!savedModel.hasApiKey || !savedModel.isDefault || savedModel.baseUrl !== 'https://api.deepseek.com/v1') {
    throw new Error('保存本地模型后的脱敏返回结果不正确。');
  }
  if (JSON.stringify(savedModel).includes(fakeApiKey)) {
    throw new Error('安全红线告警：模型接口回传了明文 API Key。');
  }

  const listedModels = await api.models.list();
  if (listedModels.length !== 1 || listedModels[0].id !== savedModel.id) {
    throw new Error('读取刚保存的本地模型记录失败。');
  }

  await api.models.delete(savedModel.id);
  const afterDeleteModels = await api.models.list();
  if (afterDeleteModels.length !== 0) {
    throw new Error('删除本地模型记录失败。');
  }

  // 验证「导出与存储」设置分栏与跨平台默认导出目录初始化（Windows 存在 D 盘时应指向 D:\prism-reel-download）。
  const exportNavBtn = [...document.querySelectorAll('.settings-dialog__nav-item')].find((el) =>
    el.textContent?.includes('导出与存储')
  );
  if (!exportNavBtn) throw new Error('设置弹窗缺少「导出与存储」导航项。');
  exportNavBtn.click();
  await waitUntil(() => document.querySelector('.export-panel'), '切换到「导出与存储」设置页失败。');
  const exportDirInfo = await api.export.getDirectory();
  if (!exportDirInfo?.directory || !exportDirInfo.directory.includes('prism-reel-download')) {
    throw new Error(`默认导出目录初始化异常：${JSON.stringify(exportDirInfo)}`);
  }

  document.querySelector('.settings-dialog')?.closest('.base-dialog')?.querySelector('.base-dialog__close')?.click();
  await waitUntil(() => !document.querySelector('.settings-dialog'), '关闭设置弹窗失败。');

  // 切换到「音乐视效」页面，验证零阻塞秒开 4×2 预烘焙画廊、SQLite 项目创建、沉浸态侧栏收起与返回大厅恢复。
  const musicNavLink = [...document.querySelectorAll('.layout-side__nav a')].find((el) =>
    el.textContent?.includes('音乐视效')
  );
  if (!musicNavLink) throw new Error('侧边栏缺少音乐视效入口。');
  const startClickAt = Date.now();
  musicNavLink.click();
  await waitUntil(() => document.querySelector('.music-start'), '音乐视效起始页未渲染。');

  const firstInspiration = document.querySelector('.music-start__gallery-card');
  if (!firstInspiration) throw new Error('音乐视效起始页缺少 4×2 场景灵感画廊卡片。');
  await waitUntil(() => {
    const imgs = [...document.querySelectorAll('.music-start__grid--inspirations .music-start__preview-img')];
    return imgs.length === 8 && imgs.every((img) => img.complete && img.naturalWidth >= 600);
  }, '起始页 8 套首发预烘焙实景缩略图未成功加载。');
  const startOpenMs = Date.now() - startClickAt;

  firstInspiration.click();
  await waitUntil(() => document.querySelector('.inspiration-preview__canvas'), '点击灵感卡片未打开实时预览弹框。');
  const previewCanvas = document.querySelector('.inspiration-preview__canvas');
  if (!previewCanvas || previewCanvas.width <= 0 || previewCanvas.height <= 0) {
    throw new Error('场景灵感预览弹框 WebGL2 背景画布未完成初始化。');
  }
  if ((await api.musicVisual.listProjects()).length !== 0) {
    throw new Error('仅预览场景灵感不应直接创建本地项目。');
  }

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', cancelable: true }));
  await waitUntil(
    () => document.querySelector('.inspiration-preview__counter')?.textContent?.trim().startsWith('2 /'),
    '场景灵感预览弹框切换下一套灵感失败。'
  );
  document.querySelector('.inspiration-preview__nav-btn--prev')?.click();
  await waitUntil(
    () => document.querySelector('.inspiration-preview__counter')?.textContent?.trim().startsWith('1 /'),
    '场景灵感预览弹框切回第一套灵感失败。'
  );

  const previewCreateBtn = document.querySelector('.inspiration-preview__create-btn');
  if (!previewCreateBtn) throw new Error('场景灵感预览弹框缺少「立即去创作」按钮。');
  previewCreateBtn.click();
  await waitUntil(() => document.querySelector('.music-studio'), '点击「立即去创作」未进入音乐视效制作页。');
  if (document.querySelector('.app-layout__sidebar')) {
    throw new Error('进入音乐视效制作页后左侧主菜单未自动收起。');
  }
  const bgCanvas = document.querySelector('.music-studio__stage-canvas--bg');
  const fgCanvas = document.querySelector('.music-studio__stage-canvas--fg');
  if (!bgCanvas || bgCanvas.width <= 0 || bgCanvas.height <= 0) {
    throw new Error('音乐视效制作页真 WebGL2 背景画布未完成初始化渲染。');
  }
  if (!fgCanvas || fgCanvas.width <= 0 || fgCanvas.height <= 0) {
    throw new Error('音乐视效制作页 HiDPI Canvas 2D 前景画布未完成初始化渲染。');
  }

  // 把真实顶栏触发器移到裁切容器的视口边缘，验证键盘提示可以翻转并关闭。
  const backButton = document.querySelector('.music-studio__back-btn');
  const tooltipTrigger = backButton?.closest('.base-tooltip');
  const tooltip = document.getElementById(backButton?.getAttribute('aria-describedby') ?? '');
  if (!backButton || !tooltipTrigger || !tooltip || tooltip.parentElement !== document.body) {
    throw new Error('顶栏返回提示缺少无障碍关联或未挂载到 body。');
  }
  const originalParent = tooltipTrigger.parentNode;
  const originalSibling = tooltipTrigger.nextSibling;
  const clippingContainer = document.createElement('div');
  Object.assign(clippingContainer.style, { position: 'fixed', right: '0', bottom: '0', overflow: 'hidden' });
  document.body.append(clippingContainer);
  try {
    clippingContainer.append(tooltipTrigger);
    backButton.focus({ preventScroll: true });
    await waitUntil(() => {
      const bounds = tooltip.getBoundingClientRect();
      const anchor = tooltipTrigger.getBoundingClientRect();
      return (
        bounds.width > 0 &&
        getComputedStyle(tooltip).visibility === 'visible' &&
        bounds.left >= 0 &&
        bounds.right <= root.clientWidth + 1 &&
        bounds.top >= 0 &&
        bounds.bottom < anchor.top
      );
    }, '顶栏提示在视口右下角未翻转或仍被裁切。');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitUntil(() => getComputedStyle(tooltip).display === 'none', '按 Escape 后顶栏提示未关闭。');
  } finally {
    backButton.blur();
    originalParent.insertBefore(tooltipTrigger, originalSibling);
    clippingContainer.remove();
  }

  // 实测界面内切换画幅、切换着色器、开启安全区、切换前景主体与载入示例歌词，确保全部无 DataCloneError 且落盘。
  const portraitBtn = [...document.querySelectorAll('.music-studio__ratio-switch [role="radio"]')].find((el) =>
    el.textContent?.includes('9:16')
  );
  if (!portraitBtn) throw new Error('制作页缺少 9:16 画幅切换按钮。');
  portraitBtn.click();
  await waitUntil(() => portraitBtn.getAttribute('aria-checked') === 'true', '制作页点击切换 9:16 画幅失败。');

  const presetButtons = [...document.querySelectorAll('.director-panel__preset-btn')];
  if (presetButtons.length < 8) throw new Error('制作页缺少 8 套着色器快捷切换按钮。');
  presetButtons[3].click();
  await waitUntil(
    () => presetButtons[3].classList.contains('director-panel__preset-btn--active'),
    '制作页点击切换着色器预设失败。'
  );

  // 打开「微调」弹层并切换前景主体为「拟物黑胶」。
  const tuneBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('微调')
  );
  if (!tuneBtn) throw new Error('制作页底部缺少微调按钮。');
  tuneBtn.click();
  await waitUntil(() => document.querySelector('.tune-popover'), '点击微调按钮未打开画面微调弹层。');
  const vinylModeBtn = [...document.querySelectorAll('.tune-popover [role="radio"]')].find((el) =>
    el.textContent?.includes('拟物黑胶')
  );
  if (!vinylModeBtn) throw new Error('微调弹层缺少拟物黑胶选项。');
  vinylModeBtn.click();
  await waitUntil(() => vinylModeBtn.getAttribute('aria-checked') === 'true', '切换拟物黑胶前景主体失败。');

  // 打开「歌词与文案」弹层，填入示例歌词并切换为「电影单行」。
  const lyricsBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('歌词与文案')
  );
  if (!lyricsBtn) throw new Error('制作页底部缺少歌词与文案按钮。');
  lyricsBtn.click();
  await waitUntil(() => document.querySelector('.lyrics-popover'), '点击歌词与文案按钮未打开弹层。');
  const fillDemoBtn = [...document.querySelectorAll('.lyrics-popover__link-btn')].find((el) =>
    el.textContent?.includes('填入示例')
  );
  if (!fillDemoBtn) throw new Error('歌词弹层缺少填入示例按钮。');
  fillDemoBtn.click();
  const cinemaLineBtn = [...document.querySelectorAll('.lyrics-popover [role="radio"]')].find((el) =>
    el.textContent?.includes('电影单行')
  );
  if (!cinemaLineBtn) throw new Error('歌词弹层缺少电影单行选项。');
  cinemaLineBtn.click();
  await waitUntil(() => cinemaLineBtn.getAttribute('aria-checked') === 'true', '切换电影单行歌词模式失败。');
  const lyricScaleInput = document.querySelector('#studio-lyric-scale');
  if (!lyricScaleInput) throw new Error('歌词弹层缺少「歌词大小」滑块控件。');
  lyricScaleInput.value = '1.35';
  lyricScaleInput.dispatchEvent(new Event('input', { bubbles: true }));
  await waitUntil(
    () => document.querySelector('#studio-lyric-scale')?.getAttribute('aria-valuetext') === '135%',
    '拖动歌词大小滑块后百分比读数未更新为 135%。'
  );

  // 打开「安全区」弹层并启用「抖音信息流」参考线。
  const safeAreaBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('安全区')
  );
  if (!safeAreaBtn) throw new Error('制作页底部缺少安全区按钮。');
  safeAreaBtn.click();
  await waitUntil(() => document.querySelector('.safe-area-popover'), '点击安全区按钮未打开弹层。');
  const douyinBtn = [...document.querySelectorAll('.safe-area-popover [role="radio"]')].find((el) =>
    el.textContent?.includes('抖音信息流')
  );
  if (!douyinBtn) throw new Error('安全区弹层缺少抖音信息流选项。');
  douyinBtn.click();
  await waitUntil(() => document.querySelector('.safe-area-overlay--douyin'), '开启抖音安全区参考线未生效。');

  const saveTplBtn = [...document.querySelectorAll('.music-studio__topbar-right button')].find((el) =>
    el.textContent?.includes('存为模板')
  );
  if (!saveTplBtn) throw new Error('制作页缺少存为模板按钮。');
  saveTplBtn.click();
  const templateDialog = () =>
    [...document.querySelectorAll('.base-dialog')].find(
      (dialog) => dialog.querySelector('.base-dialog__title')?.textContent?.trim() === '存为个人模板'
    );
  await waitUntil(() => templateDialog()?.querySelector('#music-tpl-name'), '点击存为模板未打开保存弹窗。');
  const templateInput = templateDialog().querySelector('#music-tpl-name');
  if (!templateInput.matches('input.base-input__native') || !templateInput.value.trim()) {
    throw new Error('模板名称基础输入框未接收预填项目名称。');
  }
  const confirmTplBtn = [...templateDialog().querySelectorAll('.base-dialog__footer button')].find((el) =>
    el.textContent?.includes('保存模板')
  );
  if (!confirmTplBtn) throw new Error('存为模板弹窗缺少确认按钮。');
  confirmTplBtn.click();
  // 软件渲染首次读取模板封面时可能需要编译着色器，给真实 SQLite 写入和弹窗退出留出时间。
  await waitUntil(
    () => {
      const templateError = templateDialog()?.querySelector('.music-studio__tpl-error')?.textContent;
      if (templateError) throw new Error(`保存个人模板失败：${templateError}`);
      return !templateDialog();
    },
    '保存个人模板后弹窗未关闭。',
    15_000
  );

  // 校验界面内微调、歌词与安全区均已通过防抖/立即写入落盘至本地 SQLite。
  let createdProjects = [];
  for (let attempt = 0; attempt < 30; attempt += 1) {
    createdProjects = await api.musicVisual.listProjects();
    const first = createdProjects[0];
    if (
      first &&
      first.scene.aspectRatio === '9:16' &&
      first.scene.foregroundMode === 'vinyl-disc' &&
      first.scene.lyricStyle === 'cinema-line' &&
      first.scene.lyricScale === 1.35 &&
      first.scene.safeAreaPreset === 'douyin' &&
      first.lyrics.length > 0
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  const verifiedProject = createdProjects[0];
  if (
    !verifiedProject ||
    verifiedProject.scene.aspectRatio !== '9:16' ||
    verifiedProject.scene.foregroundMode !== 'vinyl-disc' ||
    verifiedProject.scene.lyricStyle !== 'cinema-line' ||
    verifiedProject.scene.lyricScale !== 1.35 ||
    verifiedProject.scene.safeAreaPreset !== 'douyin' ||
    verifiedProject.lyrics.length === 0
  ) {
    throw new Error('制作页 T2 画面微调、示例歌词与安全区未完整写入本地 SQLite。');
  }

  const listedTemplates = await api.musicVisual.listTemplates();
  if (listedTemplates.length !== 1) {
    throw new Error('通过界面保存的个人模板未写入本地 SQLite。');
  }

  document.querySelector('.music-studio__back-btn')?.click();
  await waitUntil(
    () => document.querySelector('.music-start') && document.querySelector('.app-layout__sidebar'),
    '返回音乐视效起始页或恢复侧边栏失败。'
  );
  if (document.querySelector('.music-start__error')) {
    throw new Error(`返回起始页后出现意外错误提示：${document.querySelector('.music-start__error').textContent}`);
  }

  // 验证通过统一 BaseConfirm 确认弹框删除最近项目与个人模板。
  const projectsTabBtn = [...document.querySelectorAll('.music-start__tab')].find((el) =>
    el.textContent?.includes('最近项目')
  );
  projectsTabBtn?.click();
  await waitUntil(
    () => document.querySelector('.music-start__grid--projects .music-start__icon-btn'),
    '最近项目列表未展示。'
  );
  document.querySelector('.music-start__grid--projects .music-start__icon-btn')?.click();
  await waitUntil(() => document.querySelector('.base-confirm__confirm-btn'), '点击删除项目未弹出统一确认弹框。');
  document.querySelector('.base-confirm__confirm-btn')?.click();
  await waitUntil(async () => (await api.musicVisual.listProjects()).length === 0, '确认弹框删除本地项目未生效。');
  await waitUntil(() => !document.querySelector('.base-dialog[aria-label="删除本地项目"]'), '删除项目确认弹框未退出。');

  const templatesTabBtn = [...document.querySelectorAll('.music-start__tab')].find((el) =>
    el.textContent?.includes('我的模板')
  );
  templatesTabBtn?.click();
  await waitUntil(
    () => document.querySelector('.music-start__grid--projects .music-start__icon-btn'),
    '个人模板列表未展示。'
  );
  document.querySelector('.music-start__grid--projects .music-start__icon-btn')?.click();
  await waitUntil(() => document.querySelector('.base-confirm__confirm-btn'), '点击删除模板未弹出统一确认弹框。');
  document.querySelector('.base-confirm__confirm-btn')?.click();
  await waitUntil(async () => (await api.musicVisual.listTemplates()).length === 0, '确认弹框删除个人模板未生效。');
  await waitUntil(() => !document.querySelector('.base-dialog[aria-label="删除个人模板"]'), '删除模板确认弹框未退出。');

  // T3 实机验证：本地音频白名单读取、同名 .lrc 单语去重解析、Web Worker PCM 分析与波形裁剪弹层持久化。
  const audioPayload = await api.musicVisual.readAudioFile(testAudioPath);
  if (!audioPayload || audioPayload.byteLength <= 44 || !(audioPayload.data instanceof Uint8Array)) {
    throw new Error('主进程读取本地白名单 WAV 音频失败。');
  }
  let blockedInvalidExt = false;
  try {
    await api.musicVisual.readAudioFile(`${testAudioPath}.txt`);
  } catch {
    blockedInvalidExt = true;
  }
  if (!blockedInvalidExt) {
    throw new Error('安全红线告警：readAudioFile 未拦截非音频后缀文件。');
  }

  const resolvedLyrics = await api.musicVisual.resolveLyrics({
    localPath: testAudioPath,
    trackTitle: '海浪回声',
    artist: 'PrismReel',
    durationSec: 18,
    allowOnline: false,
  });
  if (
    resolvedLyrics.source !== 'sibling-lrc' ||
    resolvedLyrics.lyrics.length !== 3 ||
    resolvedLyrics.lyrics[1]?.text !== '低音鼓点在深夜海面回荡' ||
    (resolvedLyrics.lyrics[1]?.words?.length ?? 0) !== 3
  ) {
    throw new Error(`同名 .lrc 单语与增强逐字解析结果异常：${JSON.stringify(resolvedLyrics)}`);
  }

  // 创建携带真实本地 WAV 路径的项目并直接进入制作页，验证自动重载音频 + Web Worker 波形 + 裁剪预设落盘。
  const audioProject = await api.musicVisual.createProject({
    name: '海浪回声 · T3 实测',
    audio: {
      fileName: 'ocean-echo.wav',
      localPath: testAudioPath,
      durationSec: 0,
      trackTitle: '海浪回声',
      artist: 'PrismReel',
      trim: { startSec: 0, endSec: 0, fadeInSec: 2, fadeOutSec: 2 },
      enable8D: true,
      panSpeedHz: 0.16,
      reverbMix: 0.28,
    },
  });

  const dashboardNav = [...document.querySelectorAll('.layout-side__nav a')].find((el) =>
    el.textContent?.includes('工作台')
  );
  dashboardNav?.click();
  await waitUntil(() => document.querySelector('.dashboard-page'), '切回工作台失败。');
  musicNavLink.click();
  await waitUntil(() => document.querySelector('.music-start'), '切回音乐视效起始页失败。');
  // 即使已存在历史作品，每次进入音乐视效起始页仍固定停留在「场景灵感」4×2 画廊。
  await waitUntil(
    () => Boolean(document.querySelector('.music-start__grid--inspirations')),
    '存在历史作品时重新进入起始页未固定停留在「场景灵感」标签。'
  );
  const openAudioProjectBtn = await (async () => {
    const tabBtn = [...document.querySelectorAll('.music-start__tab')].find((el) =>
      el.textContent?.includes('最近项目')
    );
    tabBtn?.click();
    await waitUntil(
      () => document.querySelector('.music-start__grid--projects .music-start__tile-trigger'),
      '最近项目列表中未出现新建的真实音频项目。'
    );
    return document.querySelector('.music-start__grid--projects .music-start__tile-trigger');
  })();
  openAudioProjectBtn.click();
  await waitUntil(() => document.querySelector('.music-studio'), '打开真实音频项目进入制作页失败。');

  const trimDockBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('裁剪区间')
  );
  if (!trimDockBtn) throw new Error('制作页底部缺少裁剪区间按钮。');
  trimDockBtn.click();
  await waitUntil(
    () => document.querySelector('.trim-popover__wave-box'),
    'Web Worker 未完成真实 WAV 波形提取或波形裁剪区未渲染。'
  );

  const preset15Btn = [...document.querySelectorAll('.trim-popover__preset-btn')].find((el) =>
    el.textContent?.includes('副歌 15s')
  );
  if (!preset15Btn) throw new Error('波形裁剪弹层缺少副歌 15s 智能高潮按钮。');
  preset15Btn.click();

  let syncedAudioProject = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    syncedAudioProject = await api.musicVisual.getProject(audioProject.id);
    if (
      syncedAudioProject?.audio &&
      syncedAudioProject.audio.durationSec >= 17 &&
      syncedAudioProject.audio.trim.endSec - syncedAudioProject.audio.trim.startSec <= 15.5 &&
      syncedAudioProject.lyrics.length === 3
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (
    !syncedAudioProject?.audio ||
    syncedAudioProject.audio.durationSec < 17 ||
    syncedAudioProject.audio.trim.endSec - syncedAudioProject.audio.trim.startSec > 15.5 ||
    syncedAudioProject.lyrics.length !== 3
  ) {
    throw new Error('真实 WAV 时长、15s 波形裁剪或同名 .lrc 自动歌词未正确持久化。');
  }

  // T4 实机验证：本机模拟模型自动续发，真实编译修复后在 SQLite 中保存场景并恢复版本。
  document.querySelector('.director-panel__head')?.click();
  const composerTextarea = document.querySelector('.director-panel__composer .prompt-composer__textarea');
  const composerSubmitBtn = document.querySelector('.director-panel__composer .prompt-composer__action--submit');
  if (!composerTextarea || !composerSubmitBtn) {
    throw new Error('左侧 AI 视觉导演缺少自然语言输入框或发送按钮。');
  }
  composerTextarea.value = '请编写一套暗夜赛博樱花星尘自定义 WebGL2 着色器，随低频鼓点律动';
  composerTextarea.dispatchEvent(new Event('input', { bubbles: true }));
  await waitUntil(() => !composerSubmitBtn.disabled, '填写导演提示词后发送按钮仍处于禁用态。');
  composerSubmitBtn.click();

  await waitUntil(
    () =>
      Boolean(document.querySelector('.prompt-composer__model-guard')) &&
      Boolean(document.querySelector('.prompt-composer__model-guard-confirm')),
    '未配置模型时发送导演指令未弹出未配置模型提示框。'
  );
  document.querySelector('.prompt-composer__model-guard-confirm')?.click();

  await waitUntil(
    () => document.querySelector('.settings-dialog') && document.querySelector('.models-panel'),
    '点击「立即去配置」后未打开设置页模型面板。'
  );

  const mockDirectorModel = await api.models.save({
    provider: 'deepseek',
    name: 'Mock DeepSeek 导演',
    baseUrl: mockBaseUrl,
    modelId: 'deepseek-chat',
    apiKey: 'sk-prismreel-mock-t4-key',
    isDefault: true,
  });

  document.querySelector('.settings-dialog')?.closest('.base-dialog')?.querySelector('.base-dialog__close')?.click();
  await waitUntil(() => !document.querySelector('.settings-dialog'), '关闭模型设置弹窗失败。');

  // 关闭设置弹窗后应自动续发刚才指令，经 UtilityProcess 流式生成 + 编译报错自愈，产出 V1 版本卡。
  await waitUntil(
    () =>
      Boolean(document.querySelector('.director-panel__version-card')) &&
      !document.querySelector('.director-panel__ai-turn--streaming'),
    '关闭模型配置弹窗后未自动续发或未完成自定义 GLSL 自愈生成。',
    15_000
  );

  const directorErrEl = document.querySelector('.director-panel__error');
  if (directorErrEl) {
    throw new Error(`AI 视觉导演执行后出现意外错误提示：${directorErrEl.textContent}`);
  }

  const versionCardText = document.querySelector('.director-panel__version-card')?.textContent ?? '';
  if (
    !versionCardText.includes('V1') ||
    !versionCardText.includes('夜樱星尘') ||
    !versionCardText.includes('自愈通过')
  ) {
    throw new Error(`导演版本卡片内容异常：${versionCardText}`);
  }
  if (!document.querySelector('.director-panel__reasoning-summary')) {
    throw new Error('未展示 DeepSeek 导演思考过程折叠块。');
  }

  const persistedDirectorMessages = await api.musicVisual.listDirectorMessages(audioProject.id);
  if (
    persistedDirectorMessages.length !== 2 ||
    persistedDirectorMessages[0].role !== 'user' ||
    persistedDirectorMessages[1].role !== 'assistant' ||
    persistedDirectorMessages[1].shaderStatus !== 'custom-repaired' ||
    persistedDirectorMessages[1].versionLabel !== 'V1' ||
    persistedDirectorMessages[1].sceneSnapshot?.shaderId !== 'custom' ||
    !persistedDirectorMessages[1].sceneSnapshot?.customFragmentShader?.startsWith('#version 300 es')
  ) {
    throw new Error(`SQLite 导演对话或自定义 GLSL 快照持久化异常：${JSON.stringify(persistedDirectorMessages)}`);
  }

  const projectAfterDirector = await api.musicVisual.getProject(audioProject.id);
  if (
    !projectAfterDirector ||
    projectAfterDirector.scene.shaderId !== 'custom' ||
    !projectAfterDirector.scene.customFragmentShader?.startsWith('#version 300 es')
  ) {
    throw new Error('AI 导演自定义 GLSL 未写入当前项目场景配置。');
  }

  // 验证一键恢复历史版本：先手动切回内置着色器预设，再点击「恢复此版本」回到自定义 GLSL。
  if (!document.querySelector('.director-panel__preset-btn')) {
    document.querySelector('.director-panel__ghost-btn')?.click();
    await waitUntil(() => document.querySelector('.director-panel__preset-btn'), '展开快捷预设栏失败。');
  }
  document.querySelector('.director-panel__preset-btn')?.click();
  await waitUntil(() => {
    const btn = document.querySelector('.director-panel__restore-btn');
    return Boolean(btn && !btn.disabled && btn.textContent?.includes('恢复此版本'));
  }, '手动切换内置预设后版本卡未切换为可恢复态。');

  document.querySelector('.director-panel__restore-btn')?.click();
  await waitUntil(() => {
    const btn = document.querySelector('.director-panel__restore-btn');
    return Boolean(btn && btn.textContent?.includes('当前版本'));
  }, '点击恢复此版本后未切回当前版本态。');

  const restoredProject = await api.musicVisual.getProject(audioProject.id);
  if (restoredProject?.scene.shaderId !== 'custom') {
    throw new Error('一键恢复版本后未恢复 custom 着色器场景。');
  }

  // V2-1 实机验证：底部已移除独立 8D 键并收口为右侧无遮罩「AI 增强」抽屉，切换 Slowed + Reverb 持久化落盘并与导出时长联动。
  const dockButtons = [...document.querySelectorAll('.music-studio__dock-btn')];
  if (dockButtons.some((el) => el.textContent?.trim().startsWith('8D'))) {
    throw new Error('底部悬浮栏仍残留独立的 8D 按钮，未收口到「AI 增强」控制抽屉。');
  }
  const aiEnhanceDockBtn = dockButtons.find((el) => el.textContent?.includes('AI 增强'));
  if (!aiEnhanceDockBtn) {
    throw new Error('制作页底部缺少「AI 增强」控制抽屉入口按钮。');
  }
  aiEnhanceDockBtn.click();
  await waitUntil(
    () =>
      Boolean(document.querySelector('.base-drawer--rtl')) &&
      Boolean(document.querySelector('.base-drawer__overlay--modeless')) &&
      Boolean(document.querySelector('.ai-enhance-drawer__body')),
    '点击「AI 增强」未打开右侧无遮罩抽屉。'
  );

  // 验证中窄屏下打开「AI 增强」抽屉会自动折叠左侧导演栏释放大舞台，且「暂隐看图 → 返回调节」全链路连贯。
  await waitUntil(
    () => Boolean(document.querySelector('.director-panel--collapsed')),
    '默认窗口打开「AI 增强」抽屉后未自动收起左侧导演栏以扩大舞台预览。'
  );
  const peekBtn = document.querySelector('.ai-enhance-drawer__peek-btn');
  if (!peekBtn) throw new Error('「AI 增强」抽屉顶栏缺少「暂隐看图」按钮。');
  peekBtn.click();
  await waitUntil(
    () =>
      Boolean(document.querySelector('.music-studio__peek-return-btn')) && !document.querySelector('.base-drawer--rtl'),
    '点击「暂隐看图」后未收起抽屉或未展示「返回 AI 增强调节」悬浮胶囊。'
  );
  document.querySelector('.music-studio__peek-return-btn')?.click();
  await waitUntil(
    () =>
      Boolean(document.querySelector('.base-drawer--rtl')) && !document.querySelector('.music-studio__peek-return-btn'),
    '点击「返回 AI 增强调节」后未恢复打开抽屉。'
  );

  const fxCards = [...document.querySelectorAll('.ai-enhance-drawer__fx-card')];
  if (fxCards.length !== 7) {
    throw new Error(`「AI 增强」声场预设数量异常：期望 7 个，实际 ${fxCards.length} 个。`);
  }
  const slowedCard = fxCards.find((el) => el.textContent?.includes('Slowed + Reverb'));
  if (!slowedCard) throw new Error('「AI 增强」控制抽屉缺少 Slowed + Reverb 预设。');
  slowedCard.click();
  await waitUntil(
    () =>
      slowedCard.classList.contains('ai-enhance-drawer__fx-card--active') &&
      Boolean(document.querySelector('.ai-enhance-drawer__sync-note')),
    '切换 Slowed + Reverb 后未激活并显示慢放时长同步提示。'
  );

  let syncedFxProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    syncedFxProject = await api.musicVisual.getProject(audioProject.id);
    if (
      syncedFxProject?.audio?.fxPreset === 'slowed-reverb' &&
      Math.abs((syncedFxProject.audio.playbackRate ?? 1) - 0.86) < 0.02
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (syncedFxProject?.audio?.fxPreset !== 'slowed-reverb') {
    throw new Error(`Slowed + Reverb 声场设置未持久化到 SQLite：${JSON.stringify(syncedFxProject?.audio)}`);
  }

  // V2-2 实机验证：「AI 增强」控制抽屉点亮电影后期与虚拟镜头 3 档预设，切换「高能现场」并验证落盘后进入真实 2-Pass FBO MP4 导出。
  const postFxCards = [...document.querySelectorAll('.ai-enhance-drawer__postfx-card')];
  if (postFxCards.length !== 3) {
    throw new Error(`电影后期预设数量异常：期望 3 个，实际 ${postFxCards.length} 个。`);
  }
  const livePunchCard = postFxCards.find((el) => el.textContent?.includes('高能现场'));
  if (!livePunchCard) throw new Error('「AI 增强」控制抽屉缺少「高能现场」电影后期档位。');
  livePunchCard.click();
  await waitUntil(
    () =>
      livePunchCard.classList.contains('ai-enhance-drawer__postfx-card--active') &&
      Boolean(document.querySelector('.ai-enhance-drawer__postfx-sliders')),
    '切换「高能现场」电影后期后未激活或未展示四维光学滑块。'
  );

  let syncedPostFxProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    syncedPostFxProject = await api.musicVisual.getProject(audioProject.id);
    if (syncedPostFxProject?.scene?.postFx?.preset === 'live-punch') {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (syncedPostFxProject?.scene?.postFx?.preset !== 'live-punch') {
    throw new Error(`电影后期「高能现场」配置未持久化到 SQLite：${JSON.stringify(syncedPostFxProject?.scene?.postFx)}`);
  }

  // V2-3 实机验证：智能封面严格默认关闭；在首帧渲染 + 选歌就绪后按需点击开启，触发真实九宫格亮度感知 + AI 择位 + 第 1 级同目录封面萃取 + 3 种不破坏原背景前景形态切换落盘。
  if (syncedPostFxProject?.scene?.cover?.enabled) {
    throw new Error('产品红线违背：未点击开启按钮前智能封面不应默认开启。');
  }
  const enableCoverBtn = document.querySelector('.ai-enhance-drawer__cover-enable-btn');
  if (!enableCoverBtn || enableCoverBtn.disabled) {
    throw new Error('首帧渲染与音频就绪后，「开启智能封面 · AI 择位」按钮缺失或仍被禁用。');
  }
  enableCoverBtn.click();
  await waitUntil(
    () =>
      Boolean(document.querySelector('.ai-enhance-drawer__cover-panel')) &&
      Boolean(document.querySelector('.ai-enhance-drawer__cover-reason')?.textContent?.includes('九宫格')),
    '点击开启智能封面后未完成找图与 AI 构图择位。',
    12_000
  );

  const coverStyleCards = [...document.querySelectorAll('.ai-enhance-drawer__cover-style-card')];
  if (coverStyleCards.length !== 3) {
    throw new Error(`智能封面前景融合形态数量异常：期望 3 种，实际 ${coverStyleCards.length} 种。`);
  }
  const vinylSleeveCard = coverStyleCards.find((el) => el.textContent?.includes('黑胶封套'));
  if (!vinylSleeveCard) throw new Error('智能封面面板缺少「黑胶封套」形态卡片。');
  vinylSleeveCard.click();

  let syncedCoverProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    syncedCoverProject = await api.musicVisual.getProject(audioProject.id);
    if (
      syncedCoverProject?.scene?.cover?.enabled === true &&
      syncedCoverProject.scene.cover.source === 'sibling' &&
      syncedCoverProject.scene.cover.style === 'vinyl-sleeve' &&
      syncedCoverProject.scene.cover.dataUrl.startsWith('data:image/jpeg;base64,')
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (
    syncedCoverProject?.scene?.cover?.enabled !== true ||
    syncedCoverProject.scene.cover.source !== 'sibling' ||
    syncedCoverProject.scene.cover.style !== 'vinyl-sleeve'
  ) {
    throw new Error(`智能封面与 AI 择位未正确持久化到 SQLite：${JSON.stringify(syncedCoverProject?.scene?.cover)}`);
  }

  // V2-5 实机验证：在「AI 增强」右侧抽屉一键生成 AI 整曲情绪分镜剧本，验证底部极简分镜条、段落直达跳转与 SQLite 落盘。
  if (syncedCoverProject?.scene?.storyboard?.enabled) {
    throw new Error('整曲分镜默认应为关闭态，需由用户按需触发编排。');
  }
  const genStoryboardBtn = document.querySelector('.ai-enhance-drawer__storyboard-btn');
  if (!genStoryboardBtn || genStoryboardBtn.disabled) {
    throw new Error('音频就绪后「一键生成整曲分镜剧本」按钮缺失或仍被禁用。');
  }
  genStoryboardBtn.click();
  await waitUntil(
    () =>
      Boolean(document.querySelector('.storyboard-ribbon')) &&
      document.querySelectorAll('.ai-enhance-drawer__storyboard-row').length >= 2,
    '点击一键生成整曲分镜后未完成 AI 分镜编排或底部极简分镜条未渲染。',
    15_000
  );

  const sectionLabels = [...document.querySelectorAll('.ai-enhance-drawer__storyboard-row')].map(
    (row) => row.textContent
  );
  if (
    !sectionLabels.some((label) => label.includes('主场景专属画面')) ||
    !sectionLabels.some((label) => label.includes('副歌专属画面'))
  ) {
    throw new Error('抽屉分镜列表未区分主场景和副歌的专属画面。');
  }

  const ribbonSegs = [...document.querySelectorAll('.storyboard-ribbon__seg')];
  if (ribbonSegs.length < 2) {
    throw new Error(`底部极简分镜条段落数异常：${ribbonSegs.length}`);
  }
  ribbonSegs[1].click();

  // 验证恢复旧版本会暂停现有分镜，段落可在面板继续播放。
  await waitUntil(() => {
    const pill = document.querySelector('.music-studio__stage-layer-pill');
    return Boolean(pill && pill.textContent?.includes('当前分镜'));
  }, '开启分镜后舞台左上角未展示「当前分镜」层级状态胶囊。');

  // 手动调整封面和分镜后，已保存的 V1 与当前状态不同，应允许重新设为基准。
  document.querySelector('.music-studio__director-expand-btn')?.click();
  await waitUntil(
    () =>
      !document.querySelector('.director-panel--collapsed') &&
      Boolean(document.querySelector('.director-panel__layer-banner')),
    '展开导演栏后未展示「分镜接管中」层级说明条。'
  );
  const baseVersionBtn = document.querySelector('.director-panel__restore-btn');
  if (!baseVersionBtn || baseVersionBtn.disabled || !baseVersionBtn.textContent?.includes('恢复此版本')) {
    throw new Error(`手动编辑后的历史版本应允许「恢复此版本」，实际：${baseVersionBtn?.textContent}`);
  }
  if (!document.querySelector('.director-panel__preset-btn')) {
    document.querySelector('.director-panel__ghost-btn')?.click();
    await waitUntil(() => document.querySelector('.director-panel__preset-btn'), '展开快捷预设栏失败。');
  }
  document.querySelector('.director-panel__preset-btn')?.click();
  await waitUntil(
    () => Boolean(document.querySelector('.director-panel__restore-btn')?.textContent?.includes('恢复此版本')),
    '分镜开启状态下切预设后，历史版本卡未变为「恢复此版本」。'
  );
  document.querySelector('.director-panel__restore-btn')?.click();
  await waitUntil(async () => {
    const project = await api.musicVisual.getProject(audioProject.id);
    const desc = document.querySelector('.director-panel__layer-desc')?.textContent ?? '';
    return (
      desc.includes('原有分镜已暂停') &&
      project.scene.storyboard?.enabled === false &&
      project.scene.storyboard.sections.length >= 2
    );
  }, '恢复旧版本后未暂停分镜并保留原有段落。');
  const restoredAudio = (await api.musicVisual.getProject(audioProject.id)).audio;
  const savedAudio = persistedDirectorMessages[1].audioSnapshot;
  if (
    !savedAudio ||
    restoredAudio.fxPreset !== savedAudio.audioFx.fxPreset ||
    restoredAudio.playbackRate !== savedAudio.audioFx.playbackRate ||
    JSON.stringify(restoredAudio.trim) !== JSON.stringify(savedAudio.trim)
  ) {
    throw new Error('同一音源恢复旧版本时未恢复已保存的声场和裁剪。');
  }
  aiEnhanceDockBtn.click();
  await waitUntil(
    () => document.querySelector('.ai-enhance-drawer__storyboard-resume'),
    '分镜面板缺少继续原分镜入口。'
  );
  document.querySelector('.ai-enhance-drawer__storyboard-resume').click();
  await waitUntil(() => document.querySelector('.music-studio__stage-layer-pill'), '暂停的原分镜无法重新开启。');

  let syncedStoryboardProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    syncedStoryboardProject = await api.musicVisual.getProject(audioProject.id);
    if (
      syncedStoryboardProject?.scene?.storyboard?.enabled === true &&
      syncedStoryboardProject.scene.storyboard.advisor === 'ai-director' &&
      syncedStoryboardProject.scene.storyboard.sections.length >= 2
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (
    syncedStoryboardProject?.scene?.storyboard?.enabled !== true ||
    syncedStoryboardProject.scene.storyboard.advisor !== 'ai-director' ||
    syncedStoryboardProject.scene.storyboard.mode !== 'song-custom' ||
    !syncedStoryboardProject.scene.storyboard.customShaders?.main ||
    !syncedStoryboardProject.scene.storyboard.customShaders?.chorus ||
    syncedStoryboardProject.scene.storyboard.customShaders.main ===
      syncedStoryboardProject.scene.storyboard.customShaders.chorus ||
    syncedStoryboardProject.scene.storyboard.sections.length < 2
  ) {
    throw new Error(
      `AI 整曲情绪分镜未正确持久化到 SQLite：${JSON.stringify(syncedStoryboardProject?.scene?.storyboard)}`
    );
  }

  // 版本恢复已验证旧版音频设置，重新启用导出用的慢放和后期预设。
  const exportFxCard = [...document.querySelectorAll('.ai-enhance-drawer__fx-card')].find((el) =>
    el.textContent?.includes('Slowed + Reverb')
  );
  const exportPostFxCard = [...document.querySelectorAll('.ai-enhance-drawer__postfx-card')].find((el) =>
    el.textContent?.includes('高能现场')
  );
  if (!exportFxCard || !exportPostFxCard) throw new Error('缺少导出用的声场或后期预设。');
  exportFxCard.click();
  await waitUntil(
    async () => (await api.musicVisual.getProject(audioProject.id)).audio.fxPreset === 'slowed-reverb',
    '重新启用 Slowed + Reverb 未落盘。'
  );
  exportPostFxCard.click();
  await waitUntil(
    async () => (await api.musicVisual.getProject(audioProject.id)).scene.postFx.preset === 'live-punch',
    '重新启用高能现场后期未落盘。'
  );

  // V2-4 实机验证：打开「歌词与文案」弹层，确认 4 种动态歌词模式齐全并切换至「杂志爆发（editorial-kinetic）」持久化后参与真实 MP4 导出。
  const studioLyricsBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('歌词与文案')
  );
  if (!studioLyricsBtn) throw new Error('制作页底部缺少歌词与文案按钮。');
  studioLyricsBtn.click();
  await waitUntil(() => document.querySelector('.lyrics-popover'), 'V2-4 打开歌词弹层失败。');
  const lyricSegBtns = [...document.querySelectorAll('.lyrics-popover [role="radio"]')];
  if (lyricSegBtns.length !== 4) {
    throw new Error(`歌词排版模式数量异常：期望 4 种，实际 ${lyricSegBtns.length} 种。`);
  }
  const editorialBtn = lyricSegBtns.find((el) => el.textContent?.includes('杂志爆发'));
  if (!editorialBtn) throw new Error('歌词弹层缺少「杂志爆发」排版选项。');
  editorialBtn.click();
  await waitUntil(() => editorialBtn.getAttribute('aria-checked') === 'true', '切换「杂志爆发」动态歌词模式失败。');

  let syncedKineticProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    syncedKineticProject = await api.musicVisual.getProject(audioProject.id);
    if (syncedKineticProject?.scene?.lyricStyle === 'editorial-kinetic') {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (syncedKineticProject?.scene?.lyricStyle !== 'editorial-kinetic') {
    throw new Error(`杂志爆发歌词模式未持久化到 SQLite：${syncedKineticProject?.scene?.lyricStyle}`);
  }

  // 导出前通过真实波形手柄拖拽裁剪出横跨第 1→2 分镜切景边界与逐字歌词（06.0s）的 3.6s 精华片段，
  // 既补充验证了波形双柄拖拽落盘，也让无硬件 GPU 的 CI 软渲染环境稳定完成真实多段切景 MP4 编码。
  trimDockBtn.click();
  await waitUntil(
    () => (document.querySelector('.trim-popover__wave-box')?.getBoundingClientRect().width ?? 0) > 80,
    '重新打开波形裁剪弹层失败。'
  );
  const fullAudioDurationSec = syncedStoryboardProject.audio.durationSec;
  const currentTrim = syncedStoryboardProject.audio.trim;
  const storyboardBoundarySec = syncedStoryboardProject.scene.storyboard.sections[1]?.startSec ?? 6.0;
  const exportTargetStartSec = Math.max(
    0,
    Math.min(fullAudioDurationSec - 3.6, Math.round((storyboardBoundarySec - 1.8) * 10) / 10)
  );
  const exportTargetEndSec = Math.min(fullAudioDurationSec, Math.round((exportTargetStartSec + 3.6) * 10) / 10);

  const dragTrimHandle = async (handleSelector, fromSec, toSec) => {
    const waveBox = document.querySelector('.trim-popover__wave-box');
    const handleEl = document.querySelector(handleSelector);
    if (!waveBox || !handleEl) {
      throw new Error(`波形裁剪区缺少拖拽手柄：${handleSelector}`);
    }
    const rect = waveBox.getBoundingClientRect();
    const startX = rect.left + (fromSec / fullAudioDurationSec) * rect.width;
    const endX = rect.left + (toSec / fullAudioDurationSec) * rect.width;
    handleEl.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: startX, pointerId: 1 })
    );
    waveBox.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: endX, pointerId: 1 })
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    waveBox.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: endX, pointerId: 1 })
    );
    await new Promise((resolve) => setTimeout(resolve, 80));
  };

  await dragTrimHandle('.trim-popover__handle--start', currentTrim.startSec, exportTargetStartSec);
  await dragTrimHandle('.trim-popover__handle--end', currentTrim.endSec, exportTargetEndSec);

  let trimmedExportProject = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    trimmedExportProject = await api.musicVisual.getProject(audioProject.id);
    const span = (trimmedExportProject?.audio?.trim?.endSec ?? 0) - (trimmedExportProject?.audio?.trim?.startSec ?? 0);
    if (span >= 3.1 && span <= 4.3) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const exportedTrimStart = trimmedExportProject?.audio?.trim?.startSec ?? 0;
  const exportedTrimEnd = trimmedExportProject?.audio?.trim?.endSec ?? 0;
  const exportedClipSpanSec = Number((exportedTrimEnd - exportedTrimStart).toFixed(2));
  if (
    exportedClipSpanSec < 3.1 ||
    exportedClipSpanSec > 4.3 ||
    exportedTrimStart >= storyboardBoundarySec ||
    exportedTrimEnd <= storyboardBoundarySec
  ) {
    throw new Error(
      `波形手柄拖拽裁剪未按预期横跨分镜边界（边界 ${storyboardBoundarySec}s，实测 [${exportedTrimStart}s, ${exportedTrimEnd}s]）。`
    );
  }
  document.querySelector('.base-popover-card__close')?.click();
  await waitUntil(() => !document.querySelector('.trim-popover'), '关闭波形裁剪弹层失败。');

  // T5 + V2-1 实机验证：打开「导出 MP4」弹窗 → 校验 Slowed 慢放时长联动 → 720p 30fps 标准编码 → 本地 FFmpeg 生成真实 MP4。
  const exportTopBtn = [...document.querySelectorAll('.music-studio__topbar-right button')].find((el) =>
    el.textContent?.includes('导出 MP4')
  );
  if (!exportTopBtn || exportTopBtn.disabled) {
    throw new Error('制作页顶栏「导出 MP4」按钮缺失或仍被禁用。');
  }
  const exportCapabilities = await api.export.getCapabilities();
  if (!exportCapabilities?.preferredEncoder?.encoder) {
    throw new Error(`主进程导出能力探测返回异常：${JSON.stringify(exportCapabilities)}`);
  }

  exportTopBtn.click();
  await waitUntil(() => document.querySelector('.export-dialog'), '点击导出 MP4 未打开导出弹窗。');
  const outputPath = document.querySelector('#export-output-path');
  if (
    !outputPath?.matches('input.base-input__native[readonly]') ||
    !outputPath.placeholder.includes('prism-reel-download')
  ) {
    throw new Error('导出弹窗缺少只读基础输入框或默认保存路径。');
  }
  const exportSegBtns = [...document.querySelectorAll('.export-dialog [role="radio"]')];
  if (
    !exportSegBtns.some((el) => el.textContent?.includes('30 fps')) ||
    !exportSegBtns.some((el) => el.textContent?.includes('60 fps'))
  ) {
    throw new Error('导出弹窗必须同时保留 30 fps 与 60 fps 两个帧率档位。');
  }
  const exportSummaryText = document.querySelector('.export-dialog__summary')?.textContent ?? '';
  if (!exportSummaryText.includes('Slowed + Reverb') || !exportSummaryText.includes('慢放')) {
    throw new Error(`导出弹窗摘要未同步展示 Slowed + Reverb 与慢放时长：${exportSummaryText}`);
  }

  const pickExportSeg = (label) => {
    const btn = [...document.querySelectorAll('.export-dialog [role="radio"]')].find((el) =>
      el.textContent?.includes(label)
    );
    if (!btn) throw new Error(`导出弹窗缺少参数选项：${label}`);
    btn.click();
  };
  pickExportSeg('720p');
  pickExportSeg('30 fps');
  pickExportSeg('标准');

  const startExportBtn = [...document.querySelectorAll('.export-dialog__btn--primary')].find((el) =>
    el.textContent?.includes('开始导出 MP4')
  );
  if (!startExportBtn) throw new Error('导出弹窗缺少开始导出 MP4 按钮。');
  startExportBtn.click();

  const exportDeadline = Date.now() + 270_000;
  while (Date.now() < exportDeadline) {
    if (document.querySelector('.export-dialog__done-title') || document.querySelector('.export-dialog__error')) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  if (!document.querySelector('.export-dialog__done-title') && !document.querySelector('.export-dialog__error')) {
    const phase = document.querySelector('.export-dialog__phase')?.textContent?.trim() ?? 'unknown';
    const pct = document.querySelector('.export-dialog__percent')?.textContent?.trim() ?? 'unknown';
    const metrics = [...document.querySelectorAll('.export-dialog__metric-value')]
      .map((el) => el.textContent?.trim())
      .join(' | ');
    throw new Error(`本地 FFmpeg 导出超时未完成（阶段: ${phase}, 进度: ${pct}, 指标: ${metrics}）。`);
  }

  const exportErrEl = document.querySelector('.export-dialog__error');
  if (exportErrEl) {
    throw new Error(`本地 FFmpeg 导出失败：${exportErrEl.textContent}`);
  }
  const exportedMp4Path = document.querySelector('.export-dialog__result-path')?.getAttribute('title') ?? '';
  if (!exportedMp4Path || !exportedMp4Path.toLowerCase().endsWith('.mp4')) {
    throw new Error(`导出完成后未返回合法 MP4 路径：${exportedMp4Path}`);
  }

  // 安全红线校验：revealFile 必须拒绝非本次导出白名单的任意系统路径。
  const revealedArbitrary = await api.export.revealFile('C:\\Windows\\System32\\notepad.exe');
  if (revealedArbitrary !== false) {
    throw new Error('安全红线告警：export.revealFile 未拦截非导出白名单路径。');
  }

  const finishExportDialogBtn = [...document.querySelectorAll('.export-dialog__btn--ghost')].find(
    (el) => el.textContent?.trim() === '完成'
  );
  finishExportDialogBtn?.click();
  await waitUntil(() => !document.querySelector('.export-dialog'), '关闭导出完成弹窗失败。');

  document.querySelector('.music-studio__back-btn')?.click();
  await waitUntil(
    () => document.querySelector('.music-start') && document.querySelector('.app-layout__sidebar'),
    '真实音频项目返回起始页失败。'
  );
  if (document.querySelector('.music-start__error')) {
    throw new Error(
      `真实音频项目返回起始页后出现意外错误：${document.querySelector('.music-start__error').textContent}`
    );
  }
  await api.musicVisual.deleteProject(audioProject.id);
  const cascadeAfterDelete = await api.musicVisual.listDirectorMessages(audioProject.id);
  if (cascadeAfterDelete.length !== 0) {
    throw new Error('删除音乐项目后 SQLite 未级联清理导演对话记录。');
  }
  await api.models.delete(mockDirectorModel.id);

  return {
    info,
    initialState,
    isAlwaysOnTop,
    hasUnrestrictedBridge: 'store' in api || 'openExternal' in api.window,
    modelHint: savedModel.apiKeyHint,
    t4ShaderStatus: persistedDirectorMessages[1].shaderStatus,
    exportedMp4Path,
    exportedClipSpanSec,
    exportDirInfo,
    startOpenMs,
  };
}

/**
 * 通过本次应用启动时创建的本机调试连接运行冒烟检查，超时后关闭连接。
 *
 * @param {string} url 本机 Chromium 页面调试地址。
 */
async function inspectPackagedPage(url, fixturePath, mockBaseUrl, inspect = inspectWorkspace, audioPath = '') {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(360_000);
  try {
    await once(socket, 'open', { signal });
    const reply = once(socket, 'message', { signal });
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `(${inspect})(${JSON.stringify(fixturePath)}, ${JSON.stringify(mockBaseUrl)}, ${JSON.stringify(process.env.PRISM_REEL_SMOKE_STUDIO_THEME ?? 'light')}, ${JSON.stringify(audioPath)})`,
          awaitPromise: true,
          returnByValue: true,
        },
      })
    );
    const [event] = await reply;
    const message = JSON.parse(event.data);
    assert.equal(message.id, 1);
    if (message.error) throw new Error(message.error.message);
    const { result, exceptionDetails } = message.result;
    if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
    return result.value;
  } finally {
    socket.close();
  }
}

const executable =
  process.env.PRISM_REEL_SMOKE_APP ??
  fileURLToPath(new URL('../../../../release/win-unpacked/PrismReel.exe', import.meta.url));
await access(executable);
const brandPngPath = join(dirname(executable), 'resources', 'prism-reel.png');
await access(brandPngPath);
const unpackedFfmpeg = join(
  dirname(executable),
  'resources',
  'app.asar.unpacked',
  'node_modules',
  'ffmpeg-static',
  'ffmpeg.exe'
);
await access(unpackedFfmpeg);
const mockLlm = await startMockLlmServer();
const profile = await mkdtemp(join(tmpdir(), 'prismreel-smoke-'));
const testWavPath = join(profile, 'ocean-echo.wav');
const testLrcPath = join(profile, 'ocean-echo.lrc');
const testCoverPngPath = join(profile, 'ocean-echo.png');
await writeFile(testWavPath, createTestWavBuffer(18, 22_050));
await copyFile(brandPngPath, testCoverPngPath);
await writeFile(
  testLrcPath,
  [
    '[00:00.50]潮汐轻轻漫过海岸线',
    '[00:00.50]Tides wash gently across the shore',
    '[00:06.00]<00:06.00>低音<00:06.60>鼓点<00:07.30>在深夜海面回荡',
    '[00:12.00]耳机里浮现 8D 环绕星光',
  ].join('\n'),
  'utf8'
);
const smokeEnv = { ...process.env, PRISM_REEL_EXPORT_DIR: profile };
delete smokeEnv.ELECTRON_RUN_AS_NODE;

const childArgs = ['--remote-debugging-port=0', '--enable-logging=stderr', `--user-data-dir=${profile}`];
const directorOnly = process.argv.includes('--director-turn');
const threeOnly = process.argv.includes('--director-3d');
if (directorOnly) {
  const proxy = new URL(mockLlm.baseUrl).origin;
  childArgs.push(`--proxy-server=${proxy}`);
  Object.assign(smokeEnv, {
    NODE_USE_ENV_PROXY: '1',
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    NO_PROXY: 'localhost,127.0.0.1',
  });
}
if (process.env.PRISM_REEL_SMOKE_FORCE_CPU === '1') {
  childArgs.push('--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
} else if (process.env.CI === 'true') {
  childArgs.push('--enable-unsafe-swiftshader');
}

const child = spawn(executable, childArgs, {
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
  env: smokeEnv,
});

let logs = '';
let startupError;
child.on('error', (error) => {
  startupError = error;
});
for (const pipe of [child.stdout, child.stderr]) {
  pipe.on('data', (chunk) => {
    logs = (logs + chunk).slice(-8_192);
  });
}

/**
 * 在本次独立配置的桌面进程就绪后执行指定场景，返回时由调用方统一释放应用与临时资源。
 */
async function runPackagedSmoke() {
  const deadline = Date.now() + 25_000;
  let workspace;
  while (!workspace && Date.now() < deadline) {
    if (startupError) throw startupError;
    assert.equal(child.exitCode, null, '应用在工作台加载前退出。');
    const [, port] = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(logs) ?? [];
    if (port) {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) });
      const pages = await response.json();
      // 等 Vue Router 进入工作台，避免在首个文档切换时向即将销毁的页面上下文发送命令。
      workspace = pages.find(
        ({ type, url }) => type === 'page' && url.startsWith('file:') && url.endsWith('#/dashboard')
      );
    }
    if (!workspace) await delay(150);
  }
  assert.ok(workspace, '免安装应用未加载打包后的工作台。');
  if (threeOnly) {
    const outcome = await inspectPackagedPage(
      workspace.webSocketDebuggerUrl,
      testCoverPngPath,
      mockLlm.baseUrl,
      inspectDirectorThree,
      testWavPath
    );
    const decoded = spawnSync(unpackedFfmpeg, ['-v', 'info', '-i', outcome.exportedPath, '-f', 'framemd5', '-'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(decoded.status, 0, decoded.stderr);
    assert.match(decoded.stderr, /h264.*1280x720.*60 fps/i);
    assert.match(decoded.stderr, /Audio: aac/i);
    const frameHashes = decoded.stdout
      .split('\n')
      .filter((line) => /^0,/.test(line))
      .map((line) => line.split(',').at(-1).trim());
    assert.ok(frameHashes.length >= 100 && new Set(frameHashes).size >= 40, '跨段 3D MP4 帧数或画面变化不足。');
    assert.equal(mockLlm.recordedRequests.length, 6, '应完成原创着色器反思、3D 节点反思、分镜动作与镜头编排。');
    const repair = JSON.parse(mockLlm.recordedRequests[3].body).messages.at(-1).content;
    assert.match(repair, /scene-3d\.nodes\[0\]\.kind.*Turntable/);
    assert.match(repair, /直接提交一个完整闭合的 scene-3d 围栏/);
    const previousScene = JSON.parse(JSON.parse(repair.split('\n').at(-1)).previousScene3d);
    assert.deepEqual(previousScene.nodes[0].children, THREE_TURNTABLE_SCENE.nodes);
    console.log('Windows 3D 导演冒烟通过：' + JSON.stringify({ ...outcome, frames: frameHashes.length }));
    return;
  }
  if (directorOnly) {
    const outcome = await inspectPackagedPage(
      workspace.webSocketDebuggerUrl,
      testCoverPngPath,
      mockLlm.baseUrl,
      inspectDirectorTurn,
      testWavPath
    );
    assert.equal(mockLlm.recordedRequests.length, 8, '应收到五轮主调用、一次动作反思和两次分镜调用。');
    const first = JSON.parse(mockLlm.recordedRequests[0].body).messages.at(-1).content;
    const luma = Number(/歌词区亮度 ([0-9.]+)/.exec(first)?.[1]);
    assert.match(first, /视觉观测（9:16 实际裁切/);
    assert.ok(luma >= 0.7, `歌词区取样未识别中心亮区：${luma}`);
    const focus = /建议构图焦点约 \(([0-9.]+), ([0-9.]+)\)/.exec(first);
    const focusX = Number(focus?.[1]);
    const focusY = Number(focus?.[2]);
    assert.ok(focusX < 0.33 && focusY < 0.5, `未检测到竖屏裁切框外的左上主体：${focusX}, ${focusY}`);
    const reflection = JSON.parse(mockLlm.recordedRequests[1].body).messages.at(-1).content;
    assert.match(reflection, /1\. update_scene.*ink-landscape/);
    assert.match(reflection, /2\. update_scene.*neon-stage/);
    assert.match(mockLlm.recordedRequests[1].body, /宿主拒绝原因.*替代程序化场景/);
    assert.match(mockLlm.recordedRequests[3].body, /离线切分出的情绪段落/);
    console.log(`导演回合免安装冒烟通过：${JSON.stringify(outcome)}`);
    return;
  }
  const {
    info,
    initialState,
    isAlwaysOnTop,
    hasUnrestrictedBridge,
    modelHint,
    t4ShaderStatus,
    exportedMp4Path,
    exportedClipSpanSec,
    exportDirInfo,
    startOpenMs,
  } = await inspectPackagedPage(workspace.webSocketDebuggerUrl, testWavPath, mockLlm.baseUrl);
  assert.equal(info.platform, 'win32');
  assert.ok(info.electronVersion);
  assert.ok(exportDirInfo.directory.includes('prism-reel-download'), '默认导出目录未指向 prism-reel-download。');
  assert.equal(initialState.isAlwaysOnTop, false);
  assert.equal(isAlwaysOnTop, true);
  assert.equal(hasUnrestrictedBridge, false);
  assert.equal(modelHint, 'sk-••••9876');
  assert.equal(t4ShaderStatus, 'custom-repaired');
  assert.equal(
    mockLlm.recordedRequests.length,
    5,
    '应依次收到初始生成、初始着色器修复、智能封面、整曲分镜与副歌着色器修复。'
  );
  assert.equal(
    mockLlm.recordedRequests[0].authorization,
    'Bearer sk-prismreel-mock-t4-key',
    'UtilityProcess 应从主进程安全解密后携带真实 Bearer 鉴权头。'
  );
  assert.ok(
    mockLlm.recordedRequests[1].body.includes('WebGL2 编译错误日志'),
    '第 2 次自愈修复请求必须附带真实的 WebGL2 编译器诊断日志。'
  );
  assert.ok(
    mockLlm.recordedRequests[2].body.includes('九宫格实测亮度'),
    '第 3 次 AI 智能封面择位请求必须携带从实时 WebGL2/Canvas 舞台采样的九宫格亮度分布。'
  );
  assert.ok(
    mockLlm.recordedRequests[3].body.includes('离线切分出的情绪段落'),
    '第 4 次 AI 整曲分镜编排请求必须携带离线能量切分出的情绪段落清单。'
  );

  // 实机核验导出的 MP4 文件：体积（防 CQP 失控飙升）、ftyp/faststart(moov 在 mdat 之前)、解包 FFmpeg 全帧解码校验与 H.264/AAC 流参数。
  const mp4Info = await stat(exportedMp4Path);
  assert.ok(mp4Info.size > 30_000, `导出的 MP4 体积异常过小：${mp4Info.size} bytes`);
  assert.ok(
    mp4Info.size < 12 * 1024 * 1024,
    `VBR 控码异常：720p 精华片段标准导出体积超出 12 MB（实测 ${(mp4Info.size / 1024 / 1024).toFixed(2)} MB）`
  );
  const mp4Bytes = await readFile(exportedMp4Path);
  assert.equal(mp4Bytes.subarray(4, 8).toString('ascii'), 'ftyp', '导出文件缺少合法 MP4 ftyp 容器头。');
  const moovOffset = mp4Bytes.indexOf(Buffer.from('moov'));
  const mdatOffset = mp4Bytes.indexOf(Buffer.from('mdat'));
  assert.ok(moovOffset > 0 && mdatOffset > moovOffset, '导出 MP4 未正确写入 faststart（moov 应位于 mdat 之前）。');

  const ffmpegProbe = spawnSync(unpackedFfmpeg, ['-v', 'info', '-i', exportedMp4Path, '-f', 'null', '-'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(ffmpegProbe.status, 0, `导出 MP4 解码失败：${ffmpegProbe.stderr}`);
  assert.match(ffmpegProbe.stderr, /h264/i, '导出 MP4 缺少 H.264 视频轨。');
  assert.match(ffmpegProbe.stderr, /yuv420p/i, '导出 MP4 视频像素格式不是全平台兼容的 yuv420p。');
  assert.match(ffmpegProbe.stderr, /1280x720/, '导出 MP4 分辨率与所选 720p 16:9 不一致。');
  assert.match(ffmpegProbe.stderr, /30 fps/, '导出 MP4 帧率与所选 30fps 不一致。');
  assert.match(ffmpegProbe.stderr, /aac/i, '导出 MP4 缺少 AAC 音频轨。');
  assert.match(ffmpegProbe.stderr, /44100 Hz/, '导出 MP4 音频采样率应为 44100 Hz。');
  assert.match(ffmpegProbe.stderr, /stereo/i, '导出 MP4 音频应为立体声。');
  // 裁剪片段在 Slowed 0.86x 下成片时长应约 exportedClipSpanSec / 0.86，实证音画与 OfflineAudioContext 全链路同步拉伸。
  const durMatch = /Duration:\s*00:00:(\d+(?:\.\d+)?)/.exec(ffmpegProbe.stderr);
  const actualDurationSec = durMatch ? Number(durMatch[1]) : 0;
  const expectedSlowedSec = exportedClipSpanSec / 0.86;
  assert.ok(
    actualDurationSec > exportedClipSpanSec + 0.35 && Math.abs(actualDurationSec - expectedSlowedSec) <= 0.65,
    `Slowed + Reverb (0.86x) 导出的 MP4 实际时长应约 ${expectedSlowedSec.toFixed(2)}s（原裁剪片段 ${exportedClipSpanSec.toFixed(2)}s），实测：${actualDurationSec}s`
  );

  console.log(
    `PrismReel 启动成功（音乐视效首次打开 ${startOpenMs}ms），工作台、主题、SQLite、T1~T5 与 V2-1~V2-5（7 态声场 + 2-Pass FBO + 智能封面 AI 择位 + AE 动态歌词与字号缩放 + AI 整曲情绪分镜，真实多段切景 MP4 ${actualDurationSec.toFixed(1)}s / ${(mp4Info.size / 1024).toFixed(1)} KB）全部通过。`
  );
}

try {
  await runPackagedSmoke();
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  if (child.pid && child.exitCode === null) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
  }
  await new Promise((resolve) => mockLlm.server.close(() => resolve(undefined)));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
