import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router';

import { dashboard } from './modules/dashboard';
import { musicVisual } from './modules/music-visual';

import type { RouteRecordRaw } from 'vue-router';

/**
 * 聚合主布局下的工作台路由，根地址默认进入工作台。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'WorkspaceLayout',
    component: () => import('@/layouts/index.vue'),
    redirect: '/dashboard',
    children: [dashboard, musicVisual],
  },
];

/**
 * 打包版通过 file 协议加载 HTML，路由写入哈希以保留入口文件路径。开发服务使用网页路径。
 */
const router = createRouter({
  history: window.location.protocol === 'file:' ? createWebHashHistory() : createWebHistory(),
  routes,
});

/**
 * 兼容部署后旧页面仍引用历史异步 chunk 的场景
 *
 * 仅在浏览器明确报告动态模块加载失败时刷新页面，以重新获取最新 HTML 和资源映射；
 * 其他路由错误继续交给 Vue Router 和调用方处理，避免无条件刷新掩盖真实异常。
 */
router.onError((error) => {
  const message = error.message || '';
  if (
    message.includes('Failed to fetch dynamically imported module') ||
    message.includes('Importing a module script failed')
  ) {
    window.location.reload();
  }
});

export default router;
