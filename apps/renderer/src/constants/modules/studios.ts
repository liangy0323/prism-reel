import type { StudioRegistration } from '@/types';

/**
 * 音乐视效工坊入口，同时供工作台主按钮和场景列表使用。
 */
export const MUSIC_VISUAL_STUDIO = {
  id: 'music-visual',
  name: '音乐视效',
  icon: 'Disc3',
  route: '/music-visual',
  status: 'ready',
  subtitle: 'WebGL2 着色器 · 8D 声场 · 动态歌词',
  tooltip: '进入音乐视效',
} as const satisfies StudioRegistration;

/**
 * 工作台与侧栏共用的工坊入口。顺序即展示顺序。
 */
export const STUDIOS: readonly StudioRegistration[] = [
  MUSIC_VISUAL_STUDIO,
  {
    id: 'beat-promo',
    name: '卡点宣发',
    icon: 'Zap',
    route: '/beat-promo',
    status: 'soon',
    subtitle: '鼓点节拍 · 发布会大字报快闪',
    tooltip: '规划中 · 鼓点节拍与发布会大字报快闪',
  },
  {
    id: 'data-motion',
    name: '数据动效',
    icon: 'ChartNoAxesCombined',
    route: '/data-motion',
    status: 'soon',
    subtitle: '动态排行竞赛 · 图表生长视频',
    tooltip: '规划中 · 动态排行竞赛与图表生长视频',
  },
];
