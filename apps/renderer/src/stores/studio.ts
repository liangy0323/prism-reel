import {
  ScenePatchSchema,
  SceneSpecSchema,
  type ScenePatch,
  type SceneSpec,
} from '@prism-reel/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useStudioStore = defineStore('studio', () => {
  const scene = ref<SceneSpec>(
    SceneSpecSchema.parse({
      id: 'default-scene',
      title: 'PrismReel Studio',
      subtitle: 'Rsbuild + Vue 3 + Electron · Skeleton Ready',
    })
  );

  // 仅由 RenderController 按 ~12fps 节流同步，绝不参与 60fps 渲染循环
  const displayTime = ref(0);
  const isPlaying = ref(false);

  const applyScenePatch = (patch: ScenePatch): boolean => {
    const parsed = ScenePatchSchema.safeParse(patch);
    if (!parsed.success) return false;

    const next = parsed.data;
    scene.value = {
      ...scene.value,
      ...next,
      palette: next.palette ? { ...scene.value.palette, ...next.palette } : scene.value.palette,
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
