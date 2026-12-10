<template>
  <section class="about-panel" aria-labelledby="settings-about-title">
    <header class="about-panel__header">
      <h2 id="settings-about-title" class="about-panel__title">关于与更新</h2>
      <p class="about-panel__subtitle">
        开源本地优先更新机制，全程经主进程流式校验 SHA-256 完整性，更新过程保留所有本地项目、个人模板与加密密钥。
      </p>
    </header>

    <div class="about-panel__brand-card">
      <div class="about-panel__brand-main">
        <img class="about-panel__logo" src="@/assets/images/prism-reel.svg" alt="PrismReel" width="38" height="38" />
        <div class="about-panel__brand-meta">
          <div class="about-panel__brand-title-row">
            <strong class="about-panel__brand-name">{{ runtimeInfo?.name || 'PrismReel' }}</strong>
            <span class="about-panel__version-pill">v{{ displayVersion }}</span>
            <span v-if="isDesktop" class="about-panel__flavor-badge">{{ flavorLabel }}</span>
          </div>
          <p class="about-panel__brand-desc">
            <template v-if="runtimeInfo"> Electron {{ runtimeInfo.electronVersion }} · {{ platformLabel }} </template>
            <template v-else> 浏览器预览模式（应用更新与离线包校验仅在桌面客户端可用） </template>
          </p>
        </div>
      </div>

      <button
        v-if="isDesktop"
        type="button"
        class="about-panel__link-btn"
        title="在系统浏览器中打开 GitHub Releases"
        @click="handleOpenReleases"
      >
        <lucide-icon icon="Globe" :size="13" aria-hidden="true" />
        <span>Releases</span>
      </button>
    </div>

    <div v-if="snapshot?.isRosettaTranslated" class="about-panel__notice" role="status">
      <lucide-icon icon="Sparkles" :size="14" aria-hidden="true" />
      <span>检测到当前在 Apple Silicon 设备上以转译模式运行，更新时将自动为你推荐原生 arm64 安装包。</span>
    </div>

    <div v-if="!isDesktop" class="about-panel__card">
      <div class="about-panel__card-head">
        <span class="about-panel__label">桌面端受控更新</span>
        <span class="about-panel__badge">Web 预览</span>
      </div>
      <p class="about-panel__desc">
        当前处于纯浏览器调试模式，未接入 Electron 主进程能力。启动桌面端后可在此检查 GitHub Releases
        新版本、断点续传下载并校验安装包。
      </p>
    </div>

    <template v-else>
      <div class="about-panel__group">
        <h3 class="about-panel__group-title">版本更新</h3>

        <div class="about-panel__card">
          <div class="about-panel__card-head">
            <div class="about-panel__card-meta">
              <span class="about-panel__label">{{ statusHeadline }}</span>
              <span class="about-panel__badge" :class="statusBadgeModifier">{{ statusBadgeText }}</span>
            </div>
            <span v-if="lastCheckedLabel" class="about-panel__checked-time">上次检查：{{ lastCheckedLabel }}</span>
          </div>

          <p v-if="statusDescription" class="about-panel__desc">{{ statusDescription }}</p>

          <div v-if="snapshot?.release" class="about-panel__release-box">
            <div class="about-panel__release-head">
              <strong class="about-panel__release-version">
                PrismReel v{{ snapshot.release.version }}
                <span v-if="snapshot.release.prerelease" class="about-panel__prerelease-tag">测试版</span>
              </strong>
              <span v-if="snapshot.release.matchedAsset" class="about-panel__release-meta">
                {{ snapshot.release.matchedAsset.fileName }} · {{ formatBytes(snapshot.release.matchedAsset.size) }}
              </span>
            </div>

            <ul v-if="snapshot.release.highlights.length > 0" class="about-panel__highlights">
              <li v-for="(item, index) in snapshot.release.highlights" :key="index" class="about-panel__highlight-item">
                {{ item }}
              </li>
            </ul>
            <p v-else class="about-panel__release-fallback">
              可点击右上角 Releases 查看本次发布的完整变更说明与文件校验信息。
            </p>
          </div>

          <div v-if="snapshot?.status === 'downloading' && snapshot.progress" class="about-panel__progress">
            <div class="about-panel__progress-track" role="progressbar" :aria-valuenow="snapshot.progress.percent">
              <div class="about-panel__progress-fill" :style="{ width: `${snapshot.progress.percent}%` }" />
            </div>
            <div class="about-panel__progress-meta">
              <span>
                {{ formatBytes(snapshot.progress.transferredBytes) }} /
                {{ formatBytes(snapshot.progress.totalBytes) }} （{{ snapshot.progress.percent.toFixed(1) }}%）
              </span>
              <span>{{ formatSpeed(snapshot.progress.bytesPerSecond) }}</span>
            </div>
          </div>

          <div v-if="snapshot?.status === 'ready' && snapshot.downloadedFileName" class="about-panel__verified-bar">
            <lucide-icon icon="ShieldCheck" :size="15" class="about-panel__verified-icon" aria-hidden="true" />
            <div class="about-panel__verified-meta">
              <span class="about-panel__verified-file">{{ snapshot.downloadedFileName }}</span>
              <span
                v-if="snapshot.downloadedSha256"
                class="about-panel__verified-hash"
                :title="snapshot.downloadedSha256"
              >
                SHA-256 已通过校验 · {{ snapshot.downloadedSha256.slice(0, 16) }}…
              </span>
            </div>
            <button type="button" class="about-panel__link-btn" @click="handleRevealDownloaded">
              <lucide-icon icon="FolderOpen" :size="13" aria-hidden="true" />
              <span>定位文件</span>
            </button>
          </div>

          <div v-if="lastInstallResult?.postInstallHint || lastInstallResult?.copyCommand" class="about-panel__guide">
            <p v-if="lastInstallResult.postInstallHint" class="about-panel__guide-text">
              {{ lastInstallResult.postInstallHint }}
            </p>
            <div v-if="lastInstallResult.copyCommand" class="about-panel__command-bar">
              <code class="about-panel__command-code">{{ lastInstallResult.copyCommand }}</code>
              <base-button
                variant="ghost"
                size="sm"
                class="about-panel__btn about-panel__btn--ghost"
                @click="handleCopyCommand"
              >
                <lucide-icon :icon="copiedCommand ? 'Check' : 'Copy'" :size="13" aria-hidden="true" />
                <span>{{ copiedCommand ? '已复制' : '复制命令' }}</span>
              </base-button>
            </div>
          </div>

          <div class="about-panel__actions">
            <base-button
              variant="primary"
              size="sm"
              v-if="canInstall"
              class="about-panel__btn about-panel__btn--primary"
              :loading="snapshot?.status === 'installing'"
              @click="handleInstall"
            >
              <lucide-icon v-if="!(snapshot?.status === 'installing')" icon="Rocket" :size="13" aria-hidden="true" />
              <span>{{ installButtonLabel }}</span>
            </base-button>

            <base-button
              variant="primary"
              size="sm"
              v-else-if="canDownload"
              class="about-panel__btn about-panel__btn--primary"
              :disabled="isBusy"
              @click="handleDownload"
            >
              <lucide-icon icon="Download" :size="13" aria-hidden="true" />
              <span>立即下载更新</span>
            </base-button>

            <base-button
              variant="ghost"
              size="sm"
              v-if="snapshot?.status === 'downloading'"
              class="about-panel__btn about-panel__btn--ghost"
              @click="handleCancelDownload"
            >
              <lucide-icon icon="X" :size="13" aria-hidden="true" />
              <span>取消下载</span>
            </base-button>

            <base-button
              :loading="snapshot?.status === 'checking'"
              variant="secondary"
              size="sm"
              v-if="snapshot?.status !== 'downloading' && snapshot?.status !== 'verifying'"
              class="about-panel__btn"
              :class="canInstall || canDownload ? 'about-panel__btn--ghost' : 'about-panel__btn--primary'"
              :disabled="isBusy"
              @click="handleCheckUpdates"
            >
              <lucide-icon v-if="!(snapshot?.status === 'checking')" icon="RotateCw" :size="13" aria-hidden="true" />
              <span>{{ snapshot?.status === 'checking' ? '正在检查…' : '检查更新' }}</span>
            </base-button>

            <base-button
              variant="ghost"
              size="sm"
              v-if="snapshot?.status === 'available' && snapshot.release && !snapshot.isSkipped"
              class="about-panel__btn about-panel__btn--ghost"
              @click="handleSkipVersion"
            >
              <span>跳过此版本</span>
            </base-button>
          </div>

          <div v-if="displayError" class="about-panel__error" role="alert">
            <lucide-icon icon="CircleAlert" :size="14" aria-hidden="true" />
            <span>{{ displayError }}</span>
          </div>

          <div v-if="actionNotice" class="about-panel__notice" role="status">
            <lucide-icon icon="Check" :size="13" aria-hidden="true" />
            <span>{{ actionNotice }}</span>
          </div>
        </div>
      </div>

      <div class="about-panel__group">
        <h3 class="about-panel__group-title">更新偏好与网络源</h3>

        <div class="about-panel__row">
          <div class="about-panel__row-meta">
            <span class="about-panel__row-label">启动时自动检查更新</span>
            <span class="about-panel__row-desc">
              窗口显示 8 秒后再静默检查，并遵守 6 小时冷却周期，绝不拖慢冷启动速度。
            </span>
          </div>
          <button
            type="button"
            role="switch"
            class="about-panel__switch"
            :class="{ 'about-panel__switch--checked': preferences.autoCheck }"
            :aria-checked="preferences.autoCheck"
            :disabled="isSavingPreferences"
            aria-label="启动时自动检查更新"
            @click="handleToggleAutoCheck"
          >
            <span class="about-panel__switch-thumb" aria-hidden="true" />
          </button>
        </div>

        <div class="about-panel__row">
          <div class="about-panel__row-meta">
            <span class="about-panel__row-label">接收预发布测试版（Pre-release）</span>
            <span class="about-panel__row-desc"> 抢先体验新功能与实验性着色器，日常稳定创作建议保持关闭。 </span>
          </div>
          <button
            type="button"
            role="switch"
            class="about-panel__switch"
            :class="{ 'about-panel__switch--checked': preferences.includePrerelease }"
            :aria-checked="preferences.includePrerelease"
            :disabled="isSavingPreferences"
            aria-label="接收预发布测试版"
            @click="handleTogglePrerelease"
          >
            <span class="about-panel__switch-thumb" aria-hidden="true" />
          </button>
        </div>

        <div class="about-panel__row about-panel__row--stacked">
          <div class="about-panel__row-meta">
            <span class="about-panel__row-label">自定义 HTTPS 下载镜像前缀（可选）</span>
            <span class="about-panel__row-desc">
              留空表示经系统代理直连 GitHub Releases；网络受限时可填入公共 HTTPS 加速前缀，主进程仍会强制校验文件
              SHA-256。
            </span>
          </div>
          <div class="about-panel__input-group">
            <input
              v-model="mirrorDraft"
              type="url"
              class="about-panel__input"
              placeholder="例如：https://mirror.example.com（留空直连 GitHub）"
              :disabled="isSavingPreferences"
              @keydown.enter.prevent="handleSaveMirror"
            />
            <base-button
              variant="ghost"
              size="sm"
              class="about-panel__btn about-panel__btn--ghost"
              :disabled="isSavingPreferences || mirrorDraft.trim() === preferences.mirrorBaseUrl"
              @click="handleSaveMirror"
            >
              <span>保存</span>
            </base-button>
            <base-button
              variant="ghost"
              size="sm"
              v-if="preferences.mirrorBaseUrl"
              class="about-panel__btn about-panel__btn--ghost"
              :disabled="isSavingPreferences"
              @click="handleClearMirror"
            >
              <span>清空</span>
            </base-button>
          </div>
        </div>
      </div>

      <div class="about-panel__group">
        <h3 class="about-panel__group-title">离线校验与缓存管理</h3>

        <div class="about-panel__row about-panel__row--stacked">
          <div class="about-panel__row-meta">
            <span class="about-panel__row-label">本地离线安装包 SHA-256 核验</span>
            <span class="about-panel__row-desc">
              若你已通过浏览器手动下载 <code>.exe</code> / <code>.dmg</code> / <code>.zip</code>，可将同版本
              <code>SHA256SUMS.txt</code> 放于同目录或粘贴官方哈希，核验一致后直接安全引导安装。
            </span>
          </div>
          <div class="about-panel__input-group">
            <input
              v-model="expectedSha256Draft"
              type="text"
              class="about-panel__input about-panel__input--mono"
              placeholder="可选：粘贴官方 64 位 SHA-256（留空则自动匹配同目录 SHA256SUMS.txt）"
              :disabled="isVerifyingLocal || isBusy"
            />
            <base-button
              :loading="isVerifyingLocal"
              variant="ghost"
              size="sm"
              class="about-panel__btn about-panel__btn--ghost"
              :disabled="isVerifyingLocal || isBusy"
              @click="handleVerifyLocalFile"
            >
              <lucide-icon v-if="!isVerifyingLocal" icon="ShieldCheck" :size="13" aria-hidden="true" />
              <span>{{ isVerifyingLocal ? '正在校验…' : '选择文件校验' }}</span>
            </base-button>
          </div>
          <div
            v-if="lastVerifyResult && !lastVerifyResult.canceled && lastVerifyResult.actualSha256"
            class="about-panel__hash-box"
          >
            <span class="about-panel__hash-label"> 实测 SHA-256（{{ lastVerifyResult.fileName }}）： </span>
            <code class="about-panel__hash-value">{{ lastVerifyResult.actualSha256 }}</code>
          </div>
        </div>

        <div class="about-panel__row about-panel__row--last">
          <div class="about-panel__row-meta">
            <span class="about-panel__row-label">本地更新缓存</span>
            <span class="about-panel__row-desc">
              当前占用 {{ formatBytes(cacheBytes) }}；升级到新版后启动空闲期会自动清理过期缓存包。
            </span>
          </div>
          <base-button
            :loading="isClearingCache"
            variant="ghost"
            size="sm"
            class="about-panel__btn about-panel__btn--ghost"
            :disabled="isClearingCache || isBusy || cacheBytes === 0"
            @click="handleClearCache"
          >
            <lucide-icon v-if="!isClearingCache" icon="Trash2" :size="13" aria-hidden="true" />
            <span>清理缓存</span>
          </base-button>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';

import BaseButton from '@/components/base/base-button/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useUpdateStore } from '@/stores';

const updateStore = useUpdateStore();
const {
  isDesktop,
  runtimeInfo,
  snapshot,
  preferences,
  cacheBytes,
  isSavingPreferences,
  isClearingCache,
  isVerifyingLocal,
  lastInstallResult,
  lastVerifyResult,
  actionError,
  actionNotice,
  isBusy,
} = storeToRefs(updateStore);

const mirrorDraft = ref('');
const expectedSha256Draft = ref('');
const copiedCommand = ref(false);

watch(
  () => preferences.value.mirrorBaseUrl,
  (nextValue) => {
    mirrorDraft.value = nextValue;
  },
  { immediate: true }
);

const displayVersion = computed(() => snapshot.value?.currentVersion || runtimeInfo.value?.version || '0.1.1');

const platformLabel = computed(() => {
  const platform = runtimeInfo.value?.platform;
  if (platform === 'win32') return 'Windows';
  if (platform === 'darwin') return 'macOS';
  if (platform === 'linux') return 'Linux';
  return platform || 'Desktop';
});

const flavorLabel = computed(() => {
  switch (snapshot.value?.installFlavor) {
    case 'win-nsis':
      return 'Windows 安装版';
    case 'win-portable':
      return 'Windows 便携版';
    case 'mac-arm64':
      return 'macOS Apple Silicon';
    case 'mac-x64':
      return 'macOS Intel';
    case 'linux':
      return 'Linux';
    default:
      return '开发模式';
  }
});

const statusHeadline = computed(() => {
  switch (snapshot.value?.status) {
    case 'checking':
      return '正在检查新版本';
    case 'up-to-date':
      return '当前已是最新版本';
    case 'available':
      return `发现新版本 v${snapshot.value.release?.version || ''}`;
    case 'downloading':
      return '正在下载更新包';
    case 'verifying':
      return '正在校验安装包完整性';
    case 'ready':
      return snapshot.value.isLocalManualPackage ? '本地安装包已校验就绪' : '新版本已下载并校验就绪';
    case 'installing':
      return '正在启动安装引导';
    case 'error':
      return '更新未能完成';
    default:
      return '检查应用更新';
  }
});

const statusBadgeText = computed(() => {
  switch (snapshot.value?.status) {
    case 'checking':
      return '检查中';
    case 'up-to-date':
      return '已是最新';
    case 'available':
      return snapshot.value.isSkipped ? '已跳过提醒' : '有新版本';
    case 'downloading':
      return '下载中';
    case 'verifying':
      return 'SHA-256 校验';
    case 'ready':
      return 'SHA-256 已验证';
    case 'installing':
      return '安装中';
    case 'error':
      return '需要重试';
    default:
      return '未检查';
  }
});

const statusBadgeModifier = computed(() => {
  const status = snapshot.value?.status;
  if (status === 'ready' || status === 'up-to-date' || status === 'available') {
    return 'about-panel__badge--accent';
  }
  if (status === 'error') {
    return 'about-panel__badge--danger';
  }
  return '';
});

const statusDescription = computed(() => {
  const current = snapshot.value;
  if (!current) {
    return '点击「检查更新」从 GitHub Releases 拉取静态版本清单。';
  }
  if (current.status === 'error') {
    return '';
  }
  return current.message || '点击「检查更新」获取最新版本信息。';
});

const displayError = computed(() => {
  if (actionError.value) {
    return actionError.value;
  }
  if (snapshot.value?.status === 'error' && snapshot.value.message) {
    return snapshot.value.message;
  }
  return '';
});

const lastCheckedLabel = computed(() => {
  const ts = snapshot.value?.lastCheckedAt || preferences.value.lastCheckedAt;
  if (!ts) {
    return '';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
});

const canDownload = computed(() => {
  const current = snapshot.value;
  if (!current) return false;
  return (current.status === 'available' || current.status === 'error') && Boolean(current.release?.matchedAsset);
});

const canInstall = computed(() => {
  const status = snapshot.value?.status;
  return status === 'ready' || status === 'installing';
});

const installButtonLabel = computed(() => {
  if (snapshot.value?.status === 'installing') {
    return '正在唤起安装程序…';
  }
  const flavor = snapshot.value?.installFlavor;
  if (flavor === 'win-nsis') return '重启并安装更新';
  if (flavor === 'mac-arm64' || flavor === 'mac-x64') return '打开 DMG 安装映像';
  return '打开安装包引导更新';
});

/**
 * 格式化字节体积为易读单位
 */
const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

/**
 * 格式化实时下载速率
 */
const formatSpeed = (bps: number): string => {
  if (!Number.isFinite(bps) || bps <= 0) return '计算速度中…';
  return `${formatBytes(bps)}/s`;
};

const handleCheckUpdates = async (): Promise<void> => {
  await updateStore.checkForUpdates();
};

const handleDownload = async (): Promise<void> => {
  await updateStore.downloadUpdate();
};

const handleCancelDownload = async (): Promise<void> => {
  await updateStore.cancelDownload();
};

const handleInstall = async (): Promise<void> => {
  await updateStore.installUpdate();
};

const handleSkipVersion = async (): Promise<void> => {
  await updateStore.skipVersion();
};

const handleOpenReleases = async (): Promise<void> => {
  await updateStore.openReleasePage();
};

const handleRevealDownloaded = async (): Promise<void> => {
  await updateStore.revealDownloaded();
};

const handleToggleAutoCheck = async (): Promise<void> => {
  await updateStore.savePreferences({ autoCheck: !preferences.value.autoCheck });
};

const handleTogglePrerelease = async (): Promise<void> => {
  await updateStore.savePreferences({ includePrerelease: !preferences.value.includePrerelease });
};

const handleSaveMirror = async (): Promise<void> => {
  await updateStore.savePreferences({ mirrorBaseUrl: mirrorDraft.value.trim() });
};

const handleClearMirror = async (): Promise<void> => {
  mirrorDraft.value = '';
  await updateStore.savePreferences({ mirrorBaseUrl: '' });
};

const handleVerifyLocalFile = async (): Promise<void> => {
  await updateStore.verifyLocalFile(expectedSha256Draft.value);
};

const handleClearCache = async (): Promise<void> => {
  await updateStore.clearCache();
};

/**
 * 一键复制安装后终端辅助命令（如 macOS 清除隔离属性命令）
 */
const handleCopyCommand = async (): Promise<void> => {
  const cmd = lastInstallResult.value?.copyCommand;
  if (!cmd) return;
  try {
    await navigator.clipboard.writeText(cmd);
    copiedCommand.value = true;
    setTimeout(() => {
      copiedCommand.value = false;
    }, 2000);
  } catch {
    actionError.value = '复制命令失败，请手动选中复制。';
  }
};

onMounted(() => {
  void updateStore.initUpdateBridge();
  void updateStore.refreshPreferences();
});
</script>

<style lang="scss" src="./about-panel.scss" scoped></style>
