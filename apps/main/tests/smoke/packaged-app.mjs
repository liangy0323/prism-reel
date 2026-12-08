import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * 在打包后的工作台里操作真实控件，验证 Vue 路由、Preload 与主进程之间的完整请求链。
 */
async function inspectWorkspace() {
  const waitUntil = async (check, description) => {
    const deadline = Date.now() + 5_000;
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

  return {
    info,
    initialState,
    isAlwaysOnTop,
    hasUnrestrictedBridge: 'store' in api || 'openExternal' in api.window,
    modelHint: savedModel.apiKeyHint,
  };
}

/**
 * 通过本次应用启动时创建的本机调试连接运行冒烟检查，超时后关闭连接。
 *
 * @param {string} url 本机 Chromium 页面调试地址。
 */
async function inspectPackagedPage(url) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(20_000);
  try {
    await once(socket, 'open', { signal });
    const reply = once(socket, 'message', { signal });
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: `(${inspectWorkspace})()`, awaitPromise: true, returnByValue: true },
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
const profile = await mkdtemp(join(tmpdir(), 'prismreel-smoke-'));
const child = spawn(
  executable,
  ['--remote-debugging-port=0', '--enable-logging=stderr', `--user-data-dir=${profile}`],
  { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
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
  const { info, initialState, isAlwaysOnTop, hasUnrestrictedBridge, modelHint } = await inspectPackagedPage(
    workspace.webSocketDebuggerUrl
  );
  assert.equal(info.platform, 'win32');
  assert.ok(info.electronVersion);
  assert.equal(initialState.isAlwaysOnTop, false);
  assert.equal(isAlwaysOnTop, true);
  assert.equal(hasUnrestrictedBridge, false);
  assert.equal(modelHint, 'sk-••••9876');
  console.log('PrismReel 启动成功，工作台、主题切换、设置弹窗、SQLite 模型库与窗口状态检查全部通过。');
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  if (child.pid && child.exitCode === null) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
