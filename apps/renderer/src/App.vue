<template>
  <div class="studio-shell">
    <header class="studio-shell__topbar">
      <div class="studio-shell__brand">
        <span class="studio-shell__dot" />
        <strong>PrismReel</strong>
        <span class="studio-shell__pill">Skeleton</span>
      </div>

      <div class="studio-shell__runtime">
        <span v-if="runtimeInfo">
          Electron {{ runtimeInfo.electronVersion }} · {{ runtimeInfo.platform }} · v{{ runtimeInfo.version }}
        </span>
        <span v-else>Browser Preview Mode (Rsbuild)</span>
      </div>

      <div class="studio-shell__actions">
        <button
          class="studio-shell__btn"
          :class="{ 'studio-shell__btn--active': scene.aspectRatio === '16:9' }"
          @click="handleAspectChange('16:9')"
        >
          16:9
        </button>
        <button
          class="studio-shell__btn"
          :class="{ 'studio-shell__btn--active': scene.aspectRatio === '9:16' }"
          @click="handleAspectChange('9:16')"
        >
          9:16
        </button>
        <button class="studio-shell__btn studio-shell__btn--primary" @click="handleAgentConnectOrTest">
          {{ hasAgentPort ? '发送 Mock 导演补丁' : '懒启动测试 Agent' }}
        </button>
      </div>
    </header>

    <main class="studio-shell__stage">
      <canvas ref="canvasRef" class="studio-shell__canvas" />
    </main>

    <footer class="studio-shell__transport">
      <button class="studio-shell__btn" @click="handlePlayToggle">{{ isPlaying ? '暂停' : '播放' }}</button>
      <span class="studio-shell__time">{{ displayTime.toFixed(1) }}s / {{ scene.durationSec.toFixed(1) }}s</span>
      <input
        class="studio-shell__scrubber"
        type="range"
        min="0"
        :max="scene.durationSec"
        step="0.05"
        :value="displayTime"
        @input="handleScrub"
      />
      <span class="studio-shell__agent-badge">{{ agentStatus }}</span>
      <span v-if="agentLog" class="studio-shell__agent-log">{{ agentLog }}</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
/**
 * 导入 vue 模块
 */
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';

/**
 * 导入引擎与工具
 */
import { RenderController } from '@/engine';
import { listenTransferredPort } from '@/utils/port-bridge';

/**
 * 导入 store
 */
import { useStudioStore } from '@/stores';

/**
 * 导入常量与类型声明
 */
import { IPC_CHANNELS } from '@prism-reel/shared';
import type { AgentServerMessage, AppRuntimeInfo, AspectRatio } from '@prism-reel/shared';

/**
 * 引入 store
 */
const studioStore = useStudioStore();
const { scene, displayTime, isPlaying } = storeToRefs(studioStore);
const { applyScenePatch } = studioStore;

/**
 * 定义响应式数据
 */
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvasRef');
const runtimeInfo = ref<AppRuntimeInfo | null>(null);
const hasAgentPort = ref(false);
const agentStatus = ref('未连接（懒启动待命）');
const agentLog = ref('');

let controller: RenderController | null = null;
let agentPort: MessagePort | null = null;
let stopPortListener: (() => void) | null = null;

/**
 * 切换舞台播放与暂停状态
 */
const handlePlayToggle = (): void => {
  if (!controller) return;
  if (isPlaying.value) {
    controller.pause();
    isPlaying.value = false;
  } else {
    controller.play();
    isPlaying.value = true;
  }
};

/**
 * 拖动进度条并确定性跳转画布时间点
 */
const handleScrub = (event: Event): void => {
  const value = Number((event.target as HTMLInputElement).value);
  controller?.seek(value);
};

/**
 * 切换舞台画幅比例
 */
const handleAspectChange = (ratio: AspectRatio): void => {
  applyScenePatch({ aspectRatio: ratio });
};

/**
 * 首次点击时懒启动 AI 导演进程；已建立直连后发送测试指令验证热更新
 */
const handleAgentConnectOrTest = async (): Promise<void> => {
  if (!window.electronAPI) {
    agentStatus.value = '当前处于纯浏览器调试模式（无 Electron 主进程）';
    return;
  }

  if (!agentPort) {
    agentStatus.value = '正在懒启动 Agent UtilityProcess...';
    await window.electronAPI.agent.connect();
    return;
  }

  agentPort.postMessage({
    type: 'direct',
    requestId: `req-${Date.now()}`,
    prompt: 'Sunset Neon Launch',
    currentScene: JSON.parse(JSON.stringify(scene.value)),
  });
};

/**
 * 监听场景配置变更并同步驱动纯 TS 渲染控制器
 */
watch(
  scene,
  (nextScene) => {
    controller?.setScene(nextScene);
  },
  { deep: true }
);

/**
 * 生命周期函数
 */
onMounted(async () => {
  if (canvasRef.value) {
    controller = new RenderController(canvasRef.value, scene.value, {
      onTimeSync: (timeSec) => {
        displayTime.value = timeSec;
      },
    });
  }

  if (window.electronAPI) {
    runtimeInfo.value = await window.electronAPI.app.getInfo();
  }

  stopPortListener = listenTransferredPort(IPC_CHANNELS.AGENT_PORT, (port) => {
    agentPort?.close();
    agentPort = port;
    hasAgentPort.value = true;
    port.start();
    agentStatus.value = '已直连 Agent UtilityProcess（MessagePort）';

    port.onmessage = (ev: MessageEvent<AgentServerMessage>) => {
      const msg = ev.data;
      if (msg.type === 'pong') {
        agentStatus.value = `Agent 在线 (${msg.agentVersion})`;
      } else if (msg.type === 'text-delta') {
        agentLog.value = msg.chunk;
      } else if (msg.type === 'scene-patch') {
        applyScenePatch(msg.patch);
      } else if (msg.type === 'error') {
        agentLog.value = `错误: ${msg.message}`;
      }
    };

    port.postMessage({ type: 'ping', timestamp: Date.now() });
  });
});

onBeforeUnmount(() => {
  controller?.dispose();
  controller = null;
  stopPortListener?.();
  stopPortListener = null;
  agentPort?.close();
  agentPort = null;
  hasAgentPort.value = false;
});
</script>

<style lang="scss" src="./App.scss" scoped />
