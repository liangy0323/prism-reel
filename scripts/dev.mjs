import { spawn } from 'child_process';
import { readFileSync } from 'fs';
import http from 'http';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function getDevServerPort() {
  try {
    const env = readFileSync(resolve(ROOT, '.env'), 'utf-8');
    const match = env.match(/^RENDERER_DEV_PORT\s*=\s*(\d+)/m);
    if (match) return parseInt(match[1], 10);
  } catch {
    /* 未配置 .env 时使用默认端口 */
  }
  return 3166;
}

const PORT = getDevServerPort();
process.env.RENDERER_DEV_PORT = String(PORT);

const R = '\x1b[0m';
const B = '\x1b[1m';
const D = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const LCYAN = '\x1b[96m';
const LGREEN = '\x1b[92m';
const LYELLOW = '\x1b[93m';

function timestamp() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

function elapsed(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function divider(title = '', color = D) {
  const total = 52;
  const t = title ? `  ${title}  ` : '';
  const dashLen = Math.max(0, Math.floor((total - [...t].length) / 2));
  console.log(`\n${color}  ${'─'.repeat(dashLen)}${t}${'─'.repeat(total - dashLen - [...t].length)}${R}\n`);
}

function waitForHttp(url, timeout = 60000) {
  return new Promise((resolvePromise, reject) => {
    const start = Date.now();
    const check = () => {
      if (Date.now() - start > timeout) {
        reject(new Error(`Timeout waiting for ${url}`));
        return;
      }
      http
        .get(url, (res) => {
          res.resume();
          resolvePromise(Date.now() - start);
        })
        .on('error', () => {
          setTimeout(check, 400);
        });
    };
    check();
  });
}

function startProcess(command, args, style) {
  const { color, label } = style;
  const proc = spawn(command, args, {
    cwd: ROOT,
    stdio: 'pipe',
    shell: true,
    env: { ...process.env, FORCE_COLOR: '1' },
  });

  proc.stdout.on('data', (data) => {
    for (const line of data.toString().trim().split('\n')) {
      if (line.trim()) {
        console.log(`  ${D}${timestamp()}${R}  ${color}◆ ${label}${R}  ${line}`);
      }
    }
  });

  proc.stderr.on('data', (data) => {
    for (const line of data.toString().trim().split('\n')) {
      if (line.trim()) {
        console.log(`  ${D}${timestamp()}${R}  ${D}◇ ${label}${R}  ${D}${line}${R}`);
      }
    }
  });

  proc.on('error', (err) => {
    console.log(`  ${RED}✖ ${label}${R}  启动失败: ${err.message}`);
  });

  return proc;
}

async function main() {
  const t0 = Date.now();
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf-8'));

  console.log('');
  console.log(`  ${B}${LCYAN}PRISMREEL DEV${R}  ${D}v${pkg.version} │ Node ${process.version}${R}`);
  console.log(`  ${D}Renderer (Rsbuild + Vue 3)  →  Main (Electron)  →  Agent (UtilityProcess)${R}`);

  const processes = [];

  divider('RENDERER', LCYAN);
  const rendererProc = startProcess('pnpm', ['--filter', '@prism-reel/renderer', 'dev'], {
    color: CYAN,
    label: 'renderer',
  });
  processes.push(rendererProc);

  let rendererTime = 0;
  try {
    rendererTime = await waitForHttp(`http://localhost:${PORT}`);
    console.log(
      `  ${GREEN}✔${R}  Rsbuild 就绪 → ${LCYAN}http://localhost:${PORT}${R} ${D}(${elapsed(rendererTime)})${R}`
    );
  } catch {
    console.error(`  ${RED}✖${R}  Rsbuild 启动超时，请检查上方日志`);
    process.exit(1);
  }

  divider('MAIN', LYELLOW);
  const mainProc = startProcess('pnpm', ['--filter', '@prism-reel/main', 'dev'], {
    color: YELLOW,
    label: 'main    ',
  });
  processes.push(mainProc);

  divider('READY', LGREEN);
  console.log(`  ${LGREEN}${B}●  开发环境已拉起${R}  ${D}(${elapsed(Date.now() - t0)})${R}`);
  console.log(`  ${D}按 Ctrl+C 停止所有服务${R}\n`);

  const cleanup = () => {
    console.log(`\n  ${YELLOW}正在停止所有服务...${R}`);
    for (const proc of processes) {
      if (!proc.killed) {
        try {
          process.kill(-proc.pid);
        } catch {
          proc.kill();
        }
      }
    }
    setTimeout(() => process.exit(0), 600);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main().catch((err) => {
  console.error(`\n  ${RED}✖ 启动失败${R}: ${err.message}\n`);
  process.exit(1);
});
