import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv, styleText } from 'node:util';

const root = new URL('../', import.meta.url);
const pnpm = process.env.npm_execpath;
const children = new Set();
const shutdown = new AbortController();
const isWindows = process.platform === 'win32';

/**
 * 在各阶段启动子进程前输出标题，让编译日志与长期运行的服务日志有清晰边界。
 *
 * @param {number} step 当前启动阶段的序号。
 * @param {string} title 显示在终端中的阶段名称。
 */
const printStage = (step, title) => {
  console.log(`\n${styleText('gray', '─'.repeat(56))}`);
  console.log(styleText(['bold', 'cyan'], `[${step}/3] ${title}`));
};

/**
 * 两个进程共用同一个端口，优先读取环境变量，其次读取仓库根目录的 .env。
 *
 * @returns {number} Renderer 监听的端口，配置非法时抛出错误。
 */
function getRendererPort() {
  let value = process.env.RENDERER_DEV_PORT;
  if (value === undefined) {
    try {
      value = parseEnv(readFileSync(new URL('.env', root), 'utf8')).RENDERER_DEV_PORT;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const port = Number(value ?? 3166);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('RENDERER_DEV_PORT 必须是 1 至 65535 的整数。');
  }
  return port;
}

/**
 * 预检端口，避免把已存在的 HTTP 服务识别成当前会话的 Rsbuild。
 *
 * @param {number} port 要检查的端口。无法绑定时拒绝，调用方应停止启动流程。
 */
function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error) => {
      reject(new Error(`无法监听开发端口 ${port}，请检查端口占用或修改 RENDERER_DEV_PORT。`, { cause: error }));
    });
    server.listen(port, () => server.close(resolve));
  });
}

/**
 * 复用当前 pnpm 的可执行入口，直接输出编译与运行日志。
 *
 * @param {string[]} args 传给 pnpm 的工作区命令和参数。
 * @param {NodeJS.ProcessEnv} env 开发会话的环境变量，包含两个进程共用的端口。
 * @returns {Promise<void>} 子进程正常退出时完成，启动失败或异常退出时拒绝。
 */
function runPnpm(args, env) {
  const command = /\.[cm]?js$/i.test(pnpm) ? [process.execPath, pnpm] : [pnpm];
  const [bin, ...prefix] = command;
  const child = spawn(bin, [...prefix, ...args], {
    cwd: root,
    env,
    stdio: 'inherit',
    detached: !isWindows,
    windowsHide: true,
  });
  children.add(child);

  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`pnpm ${args.join(' ')} 退出（${signal ?? code}）。`));
    });
  }).finally(() => children.delete(child));
}

/**
 * Rsbuild 的页面可访问后才启动 Electron。探测直连本机，并在会话结束时取消。
 *
 * @param {string} url 开发窗口将要加载的本地地址。启动超时时拒绝。
 */
async function waitForRenderer(url) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const ready = await new Promise((resolve) => {
      const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(1_000)]);
      const request = get(url, { agent: false, signal }, (response) => {
        response.resume();
        resolve(response.statusCode >= 200 && response.statusCode < 400);
      });
      request.once('error', () => resolve(false));
    });
    if (ready) return;
    await delay(250, undefined, { signal: shutdown.signal });
  }
  throw new Error(`等待 Rsbuild 就绪超时（${url}）。`);
}

/**
 * 回收本次会话的子进程树。Windows 用 taskkill，其他平台按进程组发送退出信号。
 */
function stop() {
  if (shutdown.signal.aborted) return;
  shutdown.abort();

  for (const child of children) {
    if (!child.pid) continue;
    if (isWindows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  }
}

try {
  if (!pnpm || process.argv.length !== 2) throw new Error('请运行 pnpm dev 启动桌面端。');

  for (const signal of isWindows ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM']) {
    process.once(signal, stop);
  }

  printStage(1, '编译桌面端依赖');
  console.log('      shared → preload → main');
  const port = getRendererPort();
  const url = `http://localhost:${port}`;
  const noProxy = [process.env.NO_PROXY, process.env.no_proxy, 'localhost,127.0.0.1,::1'].filter(Boolean).join(',');
  const env = { ...process.env, RENDERER_DEV_PORT: String(port), NO_PROXY: noProxy, no_proxy: noProxy };
  await assertPortAvailable(port);

  // shared 的产物同时供 Preload、Electron 主进程和 Rsbuild 使用，必须先编译。
  for (const name of ['shared', 'preload', 'main']) {
    shutdown.signal.throwIfAborted();
    await runPnpm(['--filter', `@prism-reel/${name}`, 'run', 'build'], env);
  }

  shutdown.signal.throwIfAborted();
  printStage(2, '启动 Renderer 服务');
  const renderer = runPnpm(['--filter', '@prism-reel/renderer', 'run', 'dev'], env).then(() => {
    throw new Error('Rsbuild 已退出。');
  });
  await Promise.race([renderer, waitForRenderer(url)]);
  console.log(styleText('green', `Renderer 已就绪 · ${url}`));

  shutdown.signal.throwIfAborted();
  printStage(3, '启动 Electron 桌面端');
  console.log('      退出 Electron 或按 Ctrl+C 结束开发会话');
  await Promise.race([renderer, runPnpm(['--filter', '@prism-reel/main', 'exec', 'electron', '.'], env)]);
} catch (error) {
  if (!shutdown.signal.aborted) {
    console.error(error.message);
    process.exitCode = 1;
  }
} finally {
  stop();
}
