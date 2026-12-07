/**
 * 统一 5 阶段有序构建脚本：
 *   shared -> preload -> agent -> renderer -> main
 */
import { execSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const R = '\x1b[0m';
const B = '\x1b[1m';
const D = '\x1b[2m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const CYAN = '\x1b[36m';

function timestamp() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

function elapsed(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function divider(title = '', color = D) {
  const total = 48;
  const t = title ? `  ${title}  ` : '';
  const dashLen = Math.max(0, Math.floor((total - [...t].length) / 2));
  const left = '─'.repeat(dashLen);
  const right = '─'.repeat(total - dashLen - [...t].length);
  console.log(`\n${color}  ${left}${t}${right}${R}\n`);
}

function step(icon, label, color = CYAN) {
  console.log(`  ${D}${timestamp()}${R}  ${color}${icon} ${label}${R}`);
}

function runCmd(command, cwd = ROOT) {
  execSync(command, { cwd, stdio: 'inherit' });
}

/**
 * @param {'production' | 'test'} env
 */
export async function build(env) {
  const t0 = Date.now();
  const envLabel = env === 'production' ? 'PRODUCTION' : 'TEST';
  const envColor = env === 'production' ? GREEN : YELLOW;

  console.log('');
  console.log(`         ${B}${CYAN}PRISMREEL BUILD${R}`);
  console.log(`         ${D}Environment${R}: ${envColor}${envLabel}${R}`);
  console.log('');

  const stages = [
    { label: 'shared', cmd: 'pnpm --filter @prism-reel/shared build' },
    { label: 'preload', cmd: 'pnpm --filter @prism-reel/preload build' },
    { label: 'agent', cmd: 'pnpm --filter @prism-reel/agent build' },
    { label: 'renderer', cmd: `pnpm --filter @prism-reel/renderer ${env === 'production' ? 'build:prod' : 'build:test'}` },
    { label: 'main', cmd: 'pnpm --filter @prism-reel/main build' },
  ];

  let idx = 0;
  for (const { label, cmd } of stages) {
    idx++;
    divider(label.toUpperCase(), BLUE);
    step('◆', `构建 ${label}  ${D}[${idx}/${stages.length}]${R}`, CYAN);
    const st = Date.now();
    runCmd(cmd);
    step('✔', `${label} 构建完成  ${D}(${elapsed(Date.now() - st)})${R}`, GREEN);
  }

  divider('DONE', GREEN);
  console.log(`  ${GREEN}${B}✔  全量构建完成${R}  ${D}总耗时 ${elapsed(Date.now() - t0)}${R}\n`);
}
