import { afterEach, describe, expect, it } from '@rstest/core';
import { createPinia, setActivePinia } from 'pinia';
import { UPDATE_DEFAULT_PREFERENCES } from '@prism-reel/shared';
import type { IpcBridge, UpdateStateSnapshot } from '@prism-reel/shared';

import { useUpdateStore } from '../../src/stores/modules/update';

const originalWindow = (globalThis as { window?: unknown }).window;

const restoreWindow = (): void => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
};

const createSampleSnapshot = (overrides?: Partial<UpdateStateSnapshot>): UpdateStateSnapshot => ({
  status: 'idle',
  currentVersion: '0.1.1',
  installFlavor: 'win-nsis',
  isRosettaTranslated: false,
  lastCheckedAt: 0,
  release: null,
  progress: null,
  downloadedFileName: null,
  downloadedSha256: null,
  isLocalManualPackage: false,
  isSkipped: false,
  errorCode: null,
  message: '',
  ...overrides,
});

describe('应用更新状态 Store（useUpdateStore）', () => {
  afterEach(() => {
    restoreWindow();
  });

  it('纯浏览器模式无 electronAPI 时安全降级且不触发未读提醒', async () => {
    (globalThis as { window?: unknown }).window = {};
    setActivePinia(createPinia());

    const store = useUpdateStore();
    await store.initUpdateBridge();

    expect(store.isDesktop).toBe(false);
    expect(store.hasUnreadUpdate).toBe(false);
    expect(store.shouldShowBanner).toBe(false);
  });

  it('桌面端订阅状态推送后正确驱动未读角标、通知条关闭与跳过版本行为', async () => {
    const listenerBox: { current: ((snapshot: UpdateStateSnapshot) => void) | null } = { current: null };
    let currentState = createSampleSnapshot();

    const mockBridge = {
      app: {
        getInfo: async () => ({
          name: 'PrismReel',
          version: '0.1.1',
          electronVersion: '45.6.1',
          platform: 'win32',
        }),
      },
      update: {
        getState: async () => currentState,
        onStateChanged: (listener: (snapshot: UpdateStateSnapshot) => void) => {
          listenerBox.current = listener;
          return () => {
            listenerBox.current = null;
          };
        },
        getPreferences: async () => ({
          preferences: { ...UPDATE_DEFAULT_PREFERENCES },
          cacheBytes: 0,
        }),
        setPreferences: async (patch: Record<string, unknown>) => ({
          preferences: { ...UPDATE_DEFAULT_PREFERENCES, ...patch },
          cacheBytes: 0,
        }),
        check: async () => currentState,
        download: async () => currentState,
        cancelDownload: async () => currentState,
        install: async () => ({ ok: true, mode: 'launched-installer' as const, message: 'ok' }),
        skipVersion: async () => {
          currentState = { ...currentState, isSkipped: true, message: '已跳过' };
          return currentState;
        },
        clearCache: async () => ({ freedBytes: 0, cacheBytes: 0 }),
        openReleasePage: async () => true,
        revealDownloaded: async () => true,
        verifyLocalFile: async () => ({ canceled: true, matched: false, readyForInstall: false, message: '' }),
      },
    } as unknown as IpcBridge;

    (globalThis as { window?: unknown }).window = { electronAPI: mockBridge };
    setActivePinia(createPinia());

    const store = useUpdateStore();
    await store.initUpdateBridge();

    expect(store.isDesktop).toBe(true);
    expect(store.runtimeInfo?.version).toBe('0.1.1');
    expect(store.hasUnreadUpdate).toBe(false);

    // 模拟主进程静默检查发现新版本推送。
    currentState = createSampleSnapshot({
      status: 'available',
      release: {
        version: '0.1.2',
        tag: 'v0.1.2',
        publishedAt: '2026-12-10T00:00:00.000Z',
        prerelease: false,
        releaseUrl: 'https://github.com/liangy0323/prism-reel/releases/tag/v0.1.2',
        highlights: ['新增更新机制'],
        matchedAsset: null,
      },
    });
    listenerBox.current?.(currentState);

    expect(store.hasUnreadUpdate).toBe(true);
    expect(store.shouldShowBanner).toBe(true);

    // 关闭通知条后仅隐藏通知条，侧栏未读红点仍保留。
    store.dismissBanner();
    expect(store.shouldShowBanner).toBe(false);
    expect(store.hasUnreadUpdate).toBe(true);

    // 跳过版本后取消未读红点。
    await store.skipVersion();
    expect(store.hasUnreadUpdate).toBe(false);

    store.disposeUpdateBridge();
    expect(listenerBox.current).toBeNull();
  });
});
