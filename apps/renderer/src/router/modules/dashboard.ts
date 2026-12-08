import type { RouteRecordRaw } from 'vue-router';

/**
 * 工作台首页路由
 *
 * 作为主布局的子路由使用，页面组件按路由懒加载，避免首屏提前加载非当前视图模块。
 */
export const dashboard: RouteRecordRaw = {
  path: 'dashboard',
  name: 'dashboard',
  component: () => import('@/views/dashboard/index.vue'),
  meta: {
    title: '工作台',
  },
};
