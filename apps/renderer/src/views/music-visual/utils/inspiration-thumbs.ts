import cosmicNebulaThumb from '@/assets/inspirations/cosmic-nebula.jpg';
import goldenDuskThumb from '@/assets/inspirations/golden-dusk.jpg';
import inkLandscapeThumb from '@/assets/inspirations/ink-landscape.jpg';
import moltenObsidianThumb from '@/assets/inspirations/molten-obsidian.jpg';
import neonRainStreetThumb from '@/assets/inspirations/neon-rain-street.jpg';
import neonStageThumb from '@/assets/inspirations/neon-stage.jpg';
import prismAuroraThumb from '@/assets/inspirations/prism-aurora.jpg';
import velvetBokehThumb from '@/assets/inspirations/velvet-bokeh.jpg';

/**
 * 起始页 8 套内置流派场景的离线预烘焙 WebGL2 实景预览图映射表
 *
 * 避免首次安装打开「音乐视效」时在主线程同步冷编译 9 套重型 GLSL 着色器，实现零阻塞秒开；
 * 进入制作页后再按需编译用户实际选中的单套着色器。
 */
export const INSPIRATION_THUMB_MAP: Readonly<Record<string, string>> = {
  'prism-aurora': prismAuroraThumb,
  'neon-stage': neonStageThumb,
  'velvet-bokeh': velvetBokehThumb,
  'molten-obsidian': moltenObsidianThumb,
  'golden-dusk': goldenDuskThumb,
  'cosmic-nebula': cosmicNebulaThumb,
  'ink-landscape': inkLandscapeThumb,
  'neon-rain-street': neonRainStreetThumb,
};

/**
 * 按内置流派着色器 ID 查找预烘焙静态预览图，未命中（如 custom 或旧版兼容着色器）时返回空字符串
 *
 * @param shaderId 场景着色器标识
 */
export const getStaticInspirationThumb = (shaderId: string): string => {
  return INSPIRATION_THUMB_MAP[shaderId] ?? '';
};
