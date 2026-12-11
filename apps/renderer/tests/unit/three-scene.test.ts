import { describe, expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import type { MusicVisualScene } from '@prism-reel/shared';
import { evaluateStoryboardAtTime } from '@/engine';
import { ThreeSceneRenderer } from '@/engine/three/three-scene-renderer';
import { loadThreeModule } from '@/engine/three/three-loader';

const deck: MusicVisualScene = {
  ...DEFAULT_MUSIC_VISUAL_SCENE,
  shaderId: 'custom-3d',
  custom3dScene: {
    camera: { position: [4, 3, 6], motion: { orbitSpeed: 0.2, beatZoom: 0.1 } },
    nodes: [
      { id: '转盘', kind: 'cylinder', animate: { rotateSpeed: [0, 1.8, 0] } },
      {
        id: '唱臂',
        kind: 'tube',
        geometry: {
          points: [
            [0, 0.6, 0],
            [0.5, 0.7, 1],
            [1, 0.6, 1],
          ],
          radius: 0.04,
        },
      },
    ],
  },
};
const audio = { bass: 0.4, mid: 0.3, high: 0.2, beat: 0.6, pan: 0.12 };

describe('声明式 3D 舞台渲染', () => {
  it('同一时间可重复绘制，跳帧不累积变换，舞台退出时回收资源', async () => {
    const three = await loadThreeModule();
    let contextLost = false;
    let environmentReleased = false;
    let sceneGraph: InstanceType<typeof three.Scene> | undefined;
    const frames: number[][] = [];
    class RendererStub {
      domElement = { width: 0, height: 0 };
      shadowMap = {};
      setSize(width: number, height: number) {
        this.domElement = { width, height };
      }
      render(scene: InstanceType<typeof three.Scene>, camera: InstanceType<typeof three.PerspectiveCamera>) {
        sceneGraph = scene;
        frames.push([camera.position.x, camera.position.z, camera.fov, scene.getObjectByName('转盘')!.rotation.y]);
      }
      dispose() {}
      forceContextLoss() {
        contextLost = true;
      }
    }
    class EnvironmentStub {
      fromScene() {
        return {
          texture: new three.Texture(),
          dispose: () => {
            environmentReleased = true;
          },
        };
      }
      dispose() {}
    }
    const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
    try {
      const renderer = new ThreeSceneRenderer({
        ...three,
        WebGLRenderer: RendererStub,
        PMREMGenerator: EnvironmentStub,
      } as unknown as typeof three);
      renderer.renderFrameSync(deck, 2.7, audio, 320, 180);
      renderer.renderFrameSync(deck, 1.2, audio, 320, 180);
      renderer.renderFrameSync(deck, 2.7, audio, 320, 180);
      expect(frames[2]).toEqual(frames[0]);
      expect(frames[1]).not.toEqual(frames[0]);
      let geometryReleased = false;
      let materialReleased = false;
      const vinyl = sceneGraph?.getObjectByName('转盘');
      if (!(vinyl instanceof three.Mesh)) throw new Error('转盘网格未生成。');
      vinyl.geometry.addEventListener('dispose', () => {
        geometryReleased = true;
      });
      vinyl.material.addEventListener('dispose', () => {
        materialReleased = true;
      });
      renderer.dispose();
      expect({ geometryReleased, materialReleased, environmentReleased, contextLost }).toEqual({
        geometryReleased: true,
        materialReleased: true,
        environmentReleased: true,
        contextLost: true,
      });
    } finally {
      if (doc) Object.defineProperty(globalThis, 'document', doc);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('跨段转场共用同一模型，两端镜头独立求值', () => {
    const scene: MusicVisualScene = {
      ...deck,
      storyboard: {
        advisor: 'ai-director',
        mode: 'song-custom-3d',
        enabled: true,
        sections: [31, 55].map((fov, index) => ({
          id: String(index),
          kind: 'verse',
          label: '唱片机',
          startSec: index * 5,
          endSec: index * 5 + 5,
          avgEnergy: 0.5,
          transition: 'crossfade',
          transitionSec: 0.8,
          scenePatch: { shaderId: 'custom-3d', camera3dPatch: { fov } },
        })),
      },
    };
    const frame = evaluateStoryboardAtTime(scene, 5.2);
    expect(frame.activeScene.custom3dScene).toBe(deck.custom3dScene);
    expect(frame.activeScene.camera3dPatch?.fov).toBe(55);
    expect(frame.transition?.fromScene.custom3dScene).toBe(deck.custom3dScene);
    expect(frame.transition?.fromScene.camera3dPatch?.fov).toBe(31);
  });
});
