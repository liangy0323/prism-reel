#!/usr/bin/env node

/**
 * 环境版本检查脚本
 * 确保 Node.js 和 pnpm 版本符合 PrismReel 要求
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const R = '\x1b[0m';
const B = '\x1b[1m';
const D = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';

function compareVersions(a, b) {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
    const na = partsA[i] || 0;
    const nb = partsB[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function checkVersion(current, range) {
  if (range.startsWith('>=')) return compareVersions(current, range.replace('>=', '').trim()) >= 0;
  if (range.startsWith('^') || range.startsWith('~')) {
    return compareVersions(current, range.replace(/^[\^~]/, '').trim()) >= 0;
  }
  return current === range;
}

function getPnpmVersion() {
  try {
    return execSync('pnpm --version', { encoding: 'utf-8' }).trim();
  } catch {
    console.log(`  ${RED}✖${R}  pnpm 未安装或不在 PATH 中`);
    process.exit(1);
  }
}

function checkEnvironment() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
  const engines = pkg.engines || {};
  const nodeRange = engines.node || '>=24.0.0';
  const pnpmRange = engines.pnpm || '>=12.0.0';

  const node = process.version.replace('v', '');
  const pnpm = getPnpmVersion();
  let hasError = false;

  console.log(`\n  ${B}PrismReel Environment Check${R}`);
  console.log(`  Node.js: ${D}${node}${R} (要求 ${nodeRange})`);
  if (checkVersion(node, nodeRange)) {
    console.log(`  ${GREEN}✓${R}  Node.js 符合要求`);
  } else {
    console.log(`  ${RED}✖${R}  Node.js 版本过低，请升级至 ${nodeRange}`);
    hasError = true;
  }

  console.log(`  pnpm:    ${D}${pnpm}${R} (要求 ${pnpmRange})`);
  if (checkVersion(pnpm, pnpmRange)) {
    console.log(`  ${GREEN}✓${R}  pnpm 符合要求`);
  } else {
    console.log(`  ${YELLOW}⚠${R}  pnpm 版本建议升级至 ${pnpmRange}`);
  }

  if (hasError) {
    console.log(`\n  ${RED}${B}✖  环境检查未通过${R}\n`);
    process.exit(1);
  }
  console.log(`\n  ${GREEN}${B}✔  环境检查通过${R}\n`);
}

checkEnvironment();
