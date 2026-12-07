<script setup lang="ts">
import {
  IPC_CHANNELS,
  type AgentServerMessage,
  type AppRuntimeInfo,
  type AspectRatio,
} from '@prism-reel/shared';

import { RenderController } from '@/engine';
import { useStudioStore } from '@/stores/studio';
import { listenTransferredPort } from '@/utils/port-bridge';

const studio = useStudioStore();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const runtimeInfo = ref<AppRuntimeInfo | null>(null);
const agentStatus = ref<string>('未连接（懒启动待命）');
const agentLog = ref<string>('');

let controller: RenderController | null = null;
let agentPort: MessagePort | null = null;
let stopPortListener: (() => void) | null = null;

const togglePlay = (): void => {
  if (!controller) return;
  if (studio.isPlaying) {
    controller.pause();
    studio.isPlaying = false;
  } else {
    controller.play();
    studio.isPlaying = true;
  }
};

const handleScrub = (event: Event): void => {
  const value = Number((event.target as HTMLInputElement).value);
  controller?.seek(value);
};

const setAspectRatio = (ratio: AspectRatio): void => {
  studio.applyScenePatch({ aspectRatio: ratio });
};

const connectAndTestAgent = async (): Promise<void> => {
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
    currentScene: JSON.parse(JSON.stringify(studio.scene)),
  });
};

watch(
  () => studio.scene,
  (nextScene) => {
    controller?.setScene(nextScene);
  },
  { deep: true }
);

onMounted(async () => {
  if (canvasRef.value) {
    controller = new RenderController(canvasRef.value, studio.scene, {
      onTimeSync: (t) => {
        studio.displayTime = t;
      },
    });
  }

  if (window.electronAPI) {
    runtimeInfo.value = await window.electronAPI.app.getInfo();
  }

  stopPortListener = listenTransferredPort(IPC_CHANNELS.AGENT_PORT, (port) => {
    agentPort?.close();
    agentPort = port;
    port.start();
    agentStatus.value = '已直连 Agent UtilityProcess（MessagePort）';

    port.onmessage = (ev: MessageEvent<AgentServerMessage>) => {
      const msg = ev.data;
      if (msg.type === 'pong') {
        agentStatus.value = `Agent 在线 (${msg.agentVersion})`;
      } else if (msg.type === 'text-delta') {
        agentLog.value = msg.chunk;
      } else if (msg.type === 'scene-patch') {
        studio.applyScenePatch(msg.patch);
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
  agentPort?.close();
  agentPort = null;
});
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <span class="dot" />
        <strong>PrismReel</strong>
        <span class="pill">Skeleton M0A</span>
      </div>

      <div class="runtime-meta">
        <span v-if="runtimeInfo">
          Electron {{ runtimeInfo.electronVersion }} · {{ runtimeInfo.platform }} · v{{ runtimeInfo.version }}
        </span>
        <span v-else>Browser Preview Mode (Rsbuild)</span>
      </div>

      <div class="actions">
        <button class="btn" :class="{ active: studio.scene.aspectRatio === '16:9' }" @click="setAspectRatio('16:9')">
          16:9
        </button>
        <button class="btn" :class="{ active: studio.scene.aspectRatio === '9:16' }" @click="setAspectRatio('9:16')">
          9:16
        </button>
        <button class="btn primary" @click="connectAndTestAgent">
          {{ agentPort ? '发送 Mock 导演补丁' : '懒启动测试 Agent' }}
        </button>
      </div>
    </header>

    <main class="stage-area">
      <canvas ref="canvasRef" class="stage-canvas" />
    </main>

    <footer class="transport">
      <button class="btn" @click="togglePlay">{{ studio.isPlaying ? '暂停' : '播放' }}</button>
      <span class="time">{{ studio.displayTime.toFixed(1) }}s / {{ studio.scene.durationSec.toFixed(1) }}s</span>
      <input
        class="scrubber"
        type="range"
        min="0"
        :max="studio.scene.durationSec"
        step="0.05"
        :value="studio.displayTime"
        @input="handleScrub"
      />
      <span class="agent-badge">{{ agentStatus }}</span>
      <span v-if="agentLog" class="agent-log">{{ agentLog }}</span>
    </footer>
  </div>
</template>

<style scoped lang="scss">
.shell {
  display: grid;
  grid-template-rows: 54px 1fr 58px;
  height: 100vh;
  background: var(--bg);
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
}

.dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
}

.pill {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  color: #c4b5fd;
  border: 1px solid rgba(124, 92, 255, 0.4);
  background: rgba(124, 92, 255, 0.14);
}

.runtime-meta {
  font-size: 12px;
  color: var(--muted);
}

.actions {
  display: flex;
  gap: 8px;
}

.btn {
  border: 1px solid var(--border-strong);
  background: var(--panel-elevated);
  color: var(--text);
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;

  &.active {
    border-color: var(--accent);
    background: rgba(124, 92, 255, 0.2);
  }

  &.primary {
    border-color: transparent;
    background: linear-gradient(135deg, #7c5cff, #4f46e5);
  }
}

.stage-area {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  min-height: 0;
}

.stage-canvas {
  max-width: 100%;
  max-height: 100%;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: #050508;
}

.transport {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 18px;
  background: var(--panel);
  border-top: 1px solid var(--border);
}

.time {
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  min-width: 96px;
}

.scrubber {
  flex: 1;
  accent-color: var(--accent);
}

.agent-badge {
  font-size: 12px;
  color: #93c5fd;
}

.agent-log {
  font-size: 12px;
  color: #fde68a;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
