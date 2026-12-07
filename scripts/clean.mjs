#!/usr/bin/env node

/**
 * 统一清理脚本：清理所有 node_modules / dist / .rstest / pnpm-lock.yaml
 */
import { execSync } from 'child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const SKIP_DIRS = new Set(['.git', '.vscode', '.idea']);

function findDirs(root, target, out = [], depth = 0) {
  if (depth > 8) return out;
  let entries;
  try {
    entries = readdirSync(root);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(root, name);
    try {
      if (!statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }
    if (name === target) out.push(full);
    else findDirs(full, target, out, depth + 1);
  }
  return out;
}

for (const target of ['dist', '.rstest', 'node_modules']) {
  for (const dir of findDirs(ROOT, target)) {
    rmSync(dir, { recursive: true, force: true });
    console.log(`✓ removed ${dir}`);
  }
}

const lock = join(ROOT, 'pnpm-lock.yaml');
if (existsSync(lock)) {
  rmSync(lock, { force: true });
  console.log('✓ removed pnpm-lock.yaml');
}

try {
  execSync('pnpm store prune', { stdio: 'ignore', cwd: ROOT });
} catch {
  /* ignore */
}

console.log('\n✔ 清理完成，请运行 pnpm install 重新安装依赖\n');
