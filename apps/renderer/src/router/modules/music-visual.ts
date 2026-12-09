import type { RouteRecordRaw } from 'vue-router';

/**
 * 音乐视效创作页路由
 *
 * 作为主布局的子路由按需懒加载，承载音频驱动的动态背景、歌词与视频导出工作区。
 */
export const musicVisual: RouteRecordRaw = {
  path: 'music-visual',
  name: 'music-visual',
  component: () => import('@/views/music-visual/index.vue'),
  meta: {
    title: '音乐视效',
  },
};
