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
  await waitUntil(() => document.querySelector('.workspace-page--dashboard'), '工作台路由未渲染。');

  const frame = document.querySelector('.dashboard-page__frame');
  const caption = document.querySelector('.dashboard-page__preview-caption [aria-live]');
  for (const [value, aspect, dimensions] of [
    ['16:9', 16 / 9, '1920 × 1080'],
    ['9:16', 9 / 16, '1080 × 1920'],
    ['1:1', 1, '1080 × 1080'],
  ]) {
    document.querySelector(`input[name="dashboard-aspect-ratio"][value="${value}"]`).click();
    await waitUntil(() => {
      const bounds = frame.getBoundingClientRect();
      return caption.textContent.trim() === dimensions && Math.abs(bounds.width / bounds.height - aspect) < 0.01;
    }, `首页 ${value} 画幅预览未正确更新。`);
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

  return {
    info,
    initialState,
    isAlwaysOnTop,
    hasUnrestrictedBridge: 'store' in api || 'openExternal' in api.window,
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
  const { info, initialState, isAlwaysOnTop, hasUnrestrictedBridge } = await inspectPackagedPage(
    workspace.webSocketDebuggerUrl
  );
  assert.equal(info.platform, 'win32');
  assert.ok(info.electronVersion);
  assert.equal(initialState.isAlwaysOnTop, false);
  assert.equal(isAlwaysOnTop, true);
  assert.equal(hasUnrestrictedBridge, false);
  console.log('PrismReel 启动成功，工作台、主题切换和窗口状态订阅与注销通过检查。');
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  if (child.pid && child.exitCode === null) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
