import { DEFAULT_SCENE_SPEC } from '@prism-reel/shared';
import type { AspectRatio, ScenePatch, SceneSpec } from '@prism-reel/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * 允许的场景画幅白名单（用于合并外部补丁时的边界防护）
 */
const VALID_ASPECT_RATIOS: readonly AspectRatio[] = ['16:9', '9:16', '1:1'];

/**
 * 校验值是否为受支持的画幅比例
 */
const isValidAspectRatio = (value: unknown): value is AspectRatio => {
  return typeof value === 'string' && (VALID_ASPECT_RATIOS as readonly string[]).includes(value);
};

/**
 * 舞台工作台状态 Store
 *
 * 仅管理低频 UI 状态（场景配置、播放开关、12fps 节流后的显示时间）。
 * 60fps 渲染循环由纯 TS RenderController 独立驱动，禁止将逐帧高频变量写入此 Store。
 */
export const useStudioStore = defineStore('studio', () => {
  const scene = ref<SceneSpec>({
    ...DEFAULT_SCENE_SPEC,
    palette: { ...DEFAULT_SCENE_SPEC.palette },
  });

  const displayTime = ref(0);
  const isPlaying = ref(false);

  /**
   * 合并局部场景补丁（用于右侧参数表单与 AI 导演热更新）
   *
   * 会对画幅、帧率、时长做基础边界校验，防止非法补丁破坏画布状态。
   */
  const applyScenePatch = (patch: ScenePatch): boolean => {
    if (patch.aspectRatio !== undefined && !isValidAspectRatio(patch.aspectRatio)) {
      return false;
    }
    if (patch.fps !== undefined && (patch.fps < 24 || patch.fps > 60)) {
      return false;
    }
    if (patch.durationSec !== undefined && (patch.durationSec <= 0 || patch.durationSec > 600)) {
      return false;
    }

    scene.value = {
      ...scene.value,
      ...patch,
      palette: patch.palette ? { ...scene.value.palette, ...patch.palette } : scene.value.palette,
    };
    return true;
  };

  return {
    scene,
    displayTime,
    isPlaying,
    applyScenePatch,
  };
});
