import type { ScenePatch, SceneSpec } from '../schemas/scene';

export const PORT_BRIDGE_TAG = '__prism_reel_port__' as const;

export interface PortBridgeWindowMessage {
  tag: typeof PORT_BRIDGE_TAG;
  channel: string;
}

export interface AppRuntimeInfo {
  name: string;
  version: string;
  electronVersion: string;
  platform: string;
}

export interface ExportStartOptions {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  outputPath?: string;
}

export type ExportRendererMessage =
  | { type: 'frame'; seq: number; buffer: ArrayBuffer }
  | { type: 'finish' }
  | { type: 'cancel' };

export type ExportMainMessage =
  | { type: 'ready'; initialCredits: number }
  | { type: 'ack'; seq: number; encodedFrames: number }
  | { type: 'done'; outputPath: string; durationMs: number }
  | { type: 'error'; message: string };

export type AgentClientMessage =
  | { type: 'ping'; timestamp: number }
  | { type: 'direct'; requestId: string; prompt: string; currentScene: SceneSpec };

export type AgentServerMessage =
  | { type: 'pong'; timestamp: number; agentVersion: string }
  | { type: 'text-delta'; requestId: string; chunk: string }
  | { type: 'scene-patch'; requestId: string; patch: ScenePatch }
  | { type: 'done'; requestId: string }
  | { type: 'error'; requestId?: string; message: string };

export interface PrismElectronAPI {
  app: {
    getInfo: () => Promise<AppRuntimeInfo>;
  };
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
  };
  file: {
    getPathForFile: (file: File) => string;
  };
  export: {
    start: (options: ExportStartOptions) => Promise<{ ok: boolean; reason?: string }>;
    cancel: () => Promise<void>;
  };
  agent: {
    connect: () => Promise<{ connected: boolean }>;
  };
}
