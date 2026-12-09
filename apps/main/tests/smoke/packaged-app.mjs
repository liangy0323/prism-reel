import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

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
      const reqIndex = recordedRequests.length;
      recordedRequests.push({
        url: req.url ?? '',
        authorization: req.headers.authorization ?? '',
        body: rawBody,
      });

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

      void sendSseChunks(res, [
        { content: '已修正整型与浮点类型混算问题并重构星尘光照衰减。\n\n' },
        { content: '```glsl\n' + VALID_CUSTOM_GLSL + '\n```' },
      ]);
    });
  });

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
async function inspectWorkspace(testAudioPath, mockBaseUrl) {
  const waitUntil = async (check, description, timeoutMs = 5_000) => {
    const deadline = Date.now() + timeoutMs;
    while (!check()) {
      if (Date.now() >= deadline) throw new Error(description);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  const root = document.documentElement;
  const primary = () => getComputedStyle(root).getPropertyValue('--color-primary').trim().toLowerCase();
  await waitUntil(() => document.querySelector('.dashboard-page'), '工作台路由未渲染。');

  const cards = [...document.querySelectorAll('.dashboard-page__card')];
  if (cards.length !== 6 || cards.some((card) => card.getBoundingClientRect().height <= 0)) {
    throw new Error('工作台卡片网格未正确渲染。');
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

  document.querySelector('[aria-label="切换到浅色主题"]').click();
  await waitUntil(() => root.dataset.theme === 'light', '切换浅色主题失败。');
  if (primary() !== '#17843a') throw new Error('浅色主题强调色不正确。');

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

  document.querySelector('.base-dialog__close')?.click();
  await waitUntil(() => !document.querySelector('.settings-dialog'), '关闭设置弹窗失败。');

  // 切换到「音乐视效」页面，验证起始页、SQLite 项目创建、沉浸态侧栏收起与返回大厅恢复。
  const musicNavLink = [...document.querySelectorAll('.layout-side__nav a')].find((el) =>
    el.textContent?.includes('音乐视效')
  );
  if (!musicNavLink) throw new Error('侧边栏缺少音乐视效入口。');
  musicNavLink.click();
  await waitUntil(() => document.querySelector('.music-start'), '音乐视效起始页未渲染。');

  const firstInspiration = document.querySelector('.music-start__tile-trigger');
  if (!firstInspiration) throw new Error('音乐视效起始页缺少首发场景灵感。');
  await waitUntil(() => {
    const imgs = [...document.querySelectorAll('.music-start__grid--inspirations .music-start__preview-img')];
    return (
      imgs.length === 6 && imgs.every((img) => img.src.startsWith('data:image/jpeg;base64,') && img.naturalWidth > 0)
    );
  }, '起始页 6 套首发 WebGL2 真实缩略图未成功渲染。');

  firstInspiration.click();
  await waitUntil(() => document.querySelector('.music-studio'), '点击灵感未进入音乐视效制作页。');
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

  // 实测界面内切换画幅、切换着色器、开启安全区、切换前景主体与载入示例歌词，确保全部无 DataCloneError 且落盘。
  const portraitBtn = [...document.querySelectorAll('.music-studio__ratio-btn')].find((el) =>
    el.textContent?.includes('9:16')
  );
  if (!portraitBtn) throw new Error('制作页缺少 9:16 画幅切换按钮。');
  portraitBtn.click();
  await waitUntil(
    () => portraitBtn.classList.contains('music-studio__ratio-btn--active'),
    '制作页点击切换 9:16 画幅失败。'
  );

  const presetButtons = [...document.querySelectorAll('.director-panel__preset-btn')];
  if (presetButtons.length < 6) throw new Error('制作页缺少 6 套着色器快捷切换按钮。');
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
  const vinylModeBtn = [...document.querySelectorAll('.tune-popover__mode-btn')].find((el) =>
    el.textContent?.includes('拟物黑胶')
  );
  if (!vinylModeBtn) throw new Error('微调弹层缺少拟物黑胶选项。');
  vinylModeBtn.click();
  await waitUntil(
    () => vinylModeBtn.classList.contains('tune-popover__mode-btn--active'),
    '切换拟物黑胶前景主体失败。'
  );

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
  const cinemaLineBtn = [...document.querySelectorAll('.lyrics-popover__seg-btn')].find((el) =>
    el.textContent?.includes('电影单行')
  );
  if (!cinemaLineBtn) throw new Error('歌词弹层缺少电影单行选项。');
  cinemaLineBtn.click();
  await waitUntil(
    () => cinemaLineBtn.classList.contains('lyrics-popover__seg-btn--active'),
    '切换电影单行歌词模式失败。'
  );

  // 打开「安全区」弹层并启用「抖音信息流」参考线。
  const safeAreaBtn = [...document.querySelectorAll('.music-studio__dock-btn')].find((el) =>
    el.textContent?.includes('安全区')
  );
  if (!safeAreaBtn) throw new Error('制作页底部缺少安全区按钮。');
  safeAreaBtn.click();
  await waitUntil(() => document.querySelector('.safe-area-popover'), '点击安全区按钮未打开弹层。');
  const douyinBtn = [...document.querySelectorAll('.safe-area-popover__option')].find((el) =>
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
  await waitUntil(() => document.querySelector('#music-tpl-name'), '点击存为模板未打开保存弹窗。');
  const confirmTplBtn = [...document.querySelectorAll('.base-dialog__footer button')].find((el) =>
    el.textContent?.includes('保存模板')
  );
  if (!confirmTplBtn) throw new Error('存为模板弹窗缺少确认按钮。');
  confirmTplBtn.click();
  await waitUntil(() => !document.querySelector('#music-tpl-name'), '保存个人模板失败或弹窗未关闭。');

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

  await api.musicVisual.deleteProject(createdProjects[0].id);
  await api.musicVisual.deleteTemplate(listedTemplates[0].id);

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
  if (resolvedLyrics.source !== 'sibling-lrc' || resolvedLyrics.lyrics.length !== 3) {
    throw new Error(`同名 .lrc 单语去重解析结果异常：${JSON.stringify(resolvedLyrics)}`);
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

  // T4 实机验证：BYOK 零打扰拦截 → 配置本机 Mock DeepSeek 自动续发 → UtilityProcess 流式 SSE → 自定义 GLSL 编译报错静默自愈 → SQLite v3 落盘与一键版本回滚。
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
    () => document.querySelector('.settings-dialog') && document.querySelector('.models-panel'),
    '未配置模型时发送导演指令未触发 BYOK 零打扰拦截并直达设置页模型面板。'
  );

  const mockDirectorModel = await api.models.save({
    provider: 'deepseek',
    name: 'Mock DeepSeek 导演',
    baseUrl: mockBaseUrl,
    modelId: 'deepseek-chat',
    apiKey: 'sk-prismreel-mock-t4-key',
    isDefault: true,
  });

  document.querySelector('.base-dialog__close')?.click();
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
    throw new Error(`SQLite v3 导演对话或自定义 GLSL 快照持久化异常：${JSON.stringify(persistedDirectorMessages)}`);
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

  // T5 实机验证：打开「导出 MP4」弹窗 → 720p 30fps 标准编码 → 真实 OfflineAudioContext 8D WAV + MessagePort 零拷贝背压 → 本地 FFmpeg 生成真实 MP4。
  const exportTopBtn = [...document.querySelectorAll('.music-studio__topbar-right button')].find((el) =>
    el.textContent?.includes('导出 MP4')
  );
  if (!exportTopBtn || exportTopBtn.disabled) {
    throw new Error('制作页顶栏「导出 MP4」按钮缺失或仍被禁用。');
  }
  exportTopBtn.click();
  await waitUntil(() => document.querySelector('.export-dialog'), '点击导出 MP4 未打开导出弹窗。');

  const pickExportSeg = (label) => {
    const btn = [...document.querySelectorAll('.export-dialog__seg-btn')].find((el) => el.textContent?.includes(label));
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

  await waitUntil(
    () => Boolean(document.querySelector('.export-dialog__done-title') || document.querySelector('.export-dialog__error')),
    '本地 FFmpeg 零拷贝导出超时未完成。',
    60_000
  );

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

  const finishExportDialogBtn = [...document.querySelectorAll('.export-dialog__btn--ghost')].find((el) =>
    el.textContent?.trim() === '完成'
  );
  finishExportDialogBtn?.click();
  await waitUntil(() => !document.querySelector('.export-dialog'), '关闭导出完成弹窗失败。');

  document.querySelector('.music-studio__back-btn')?.click();
  await waitUntil(
    () => document.querySelector('.music-start') && document.querySelector('.app-layout__sidebar'),
    '真实音频项目返回起始页失败。'
  );
  if (document.querySelector('.music-start__error')) {
    throw new Error(`真实音频项目返回起始页后出现意外错误：${document.querySelector('.music-start__error').textContent}`);
  }
  await api.musicVisual.deleteProject(audioProject.id);
  const cascadeAfterDelete = await api.musicVisual.listDirectorMessages(audioProject.id);
  if (cascadeAfterDelete.length !== 0) {
    throw new Error('删除音乐项目后 SQLite v3 ON DELETE CASCADE 未级联清理导演对话记录。');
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
  };
}

/**
 * 通过本次应用启动时创建的本机调试连接运行冒烟检查，超时后关闭连接。
 *
 * @param {string} url 本机 Chromium 页面调试地址。
 */
async function inspectPackagedPage(url, testAudioPath, mockBaseUrl) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(95_000);
  try {
    await once(socket, 'open', { signal });
    const reply = once(socket, 'message', { signal });
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `(${inspectWorkspace})(${JSON.stringify(testAudioPath)}, ${JSON.stringify(mockBaseUrl)})`,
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

const executable = fileURLToPath(new URL('../../../../release/win-unpacked/PrismReel.exe', import.meta.url));
await access(executable);
await access(join(dirname(executable), 'resources', 'brand', 'prism-reel.png'));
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
await writeFile(testWavPath, createTestWavBuffer(18, 22_050));
await writeFile(
  testLrcPath,
  [
    '[00:00.50]潮汐轻轻漫过海岸线',
    '[00:00.50]Tides wash gently across the shore',
    '[00:06.00]低音鼓点在深夜海面回荡',
    '[00:12.00]耳机里浮现 8D 环绕星光',
  ].join('\n'),
  'utf8'
);
const smokeEnv = { ...process.env, PRISM_REEL_EXPORT_DIR: profile };
delete smokeEnv.ELECTRON_RUN_AS_NODE;

const child = spawn(
  executable,
  ['--remote-debugging-port=0', '--enable-logging=stderr', `--user-data-dir=${profile}`],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: smokeEnv,
  }
);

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

try {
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
  const { info, initialState, isAlwaysOnTop, hasUnrestrictedBridge, modelHint, t4ShaderStatus, exportedMp4Path } =
    await inspectPackagedPage(workspace.webSocketDebuggerUrl, testWavPath, mockLlm.baseUrl);
  assert.equal(info.platform, 'win32');
  assert.ok(info.electronVersion);
  assert.equal(initialState.isAlwaysOnTop, false);
  assert.equal(isAlwaysOnTop, true);
  assert.equal(hasUnrestrictedBridge, false);
  assert.equal(modelHint, 'sk-••••9876');
  assert.equal(t4ShaderStatus, 'custom-repaired');
  assert.equal(mockLlm.recordedRequests.length, 2, '应依次收到 1 次初始生成请求与 1 次 GLSL 自动修复请求。');
  assert.equal(
    mockLlm.recordedRequests[0].authorization,
    'Bearer sk-prismreel-mock-t4-key',
    'UtilityProcess 应从主进程安全解密后携带真实 Bearer 鉴权头。'
  );
  assert.ok(
    mockLlm.recordedRequests[1].body.includes('WebGL2 编译错误日志'),
    '第 2 次自愈修复请求必须附带真实的 WebGL2 编译器诊断日志。'
  );

  // 实机核验导出的 MP4 文件：体积、ftyp/faststart(moov 在 mdat 之前)、解包 FFmpeg 全帧解码校验与 H.264/AAC 流参数。
  const mp4Info = await stat(exportedMp4Path);
  assert.ok(mp4Info.size > 30_000, `导出的 MP4 体积异常过小：${mp4Info.size} bytes`);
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
  assert.match(ffmpegProbe.stderr, /stereo/i, '导出 MP4 音频应为立体声（承载 8D 声场）。');

  console.log(
    `PrismReel 启动成功，工作台、主题切换、SQLite v3、音乐视效 T1~T5 全链路（含本地 FFmpeg 零拷贝背压导出真实 MP4：${(mp4Info.size / 1024).toFixed(1)} KB）全部通过。`
  );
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
