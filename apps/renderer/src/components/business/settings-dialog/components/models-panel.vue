<template>
  <section class="models-panel" aria-labelledby="settings-models-title">
    <header class="models-panel__header">
      <div class="models-panel__header-copy">
        <h2 id="settings-models-title" class="models-panel__title">模型</h2>
        <p class="models-panel__subtitle">
          配置用于创作编排的大模型服务。元数据存入本地 SQLite，API Key 经系统安全存储加密保存。
        </p>
      </div>

      <base-button variant="primary" v-if="!isEditing" class="models-panel__primary-btn" @click="handleStartCreate()">
        <lucide-icon icon="Plus" :size="15" aria-hidden="true" />
        <span>添加模型</span>
      </base-button>
    </header>

    <div v-if="activeFeedbackError" class="models-panel__error" role="status">
      <lucide-icon icon="CircleAlert" :size="15" aria-hidden="true" />
      <span>{{ activeFeedbackError }}</span>
    </div>

    <form v-if="isEditing" class="models-panel__form" @submit.prevent="handleSubmitForm">
      <div class="models-panel__form-head">
        <h3 class="models-panel__form-title">{{ formState.id ? '编辑模型配置' : '新增模型配置' }}</h3>
        <base-button
          variant="ghost"
          size="sm"
          class="models-panel__text-btn"
          :disabled="isSaving"
          @click="handleCancelEdit"
        >
          返回列表
        </base-button>
      </div>

      <div class="models-panel__field">
        <label class="models-panel__label">模型提供商</label>
        <base-select
          v-model="providerSelectModel"
          class="models-panel__select"
          :options="providerSelectOptions"
          :disabled="isSaving"
          @change="handleProviderChange"
        />
        <p v-if="activePreset" class="models-panel__hint">{{ activePreset.description }}</p>
      </div>

      <div class="models-panel__grid">
        <div class="models-panel__field">
          <label class="models-panel__label" for="model-form-name">显示名称</label>
          <input
            id="model-form-name"
            v-model="formState.name"
            type="text"
            class="models-panel__input"
            placeholder="例如：DeepSeek Chat、千问 Plus"
            maxlength="60"
            :disabled="isSaving"
          />
        </div>

        <div class="models-panel__field">
          <label class="models-panel__label" for="model-form-model-id">模型标识 (Model ID)</label>
          <input
            id="model-form-model-id"
            v-model="formState.modelId"
            type="text"
            class="models-panel__input models-panel__input--mono"
            placeholder="例如：deepseek-chat、qwen-plus"
            maxlength="120"
            :disabled="isSaving"
          />
        </div>
      </div>

      <div class="models-panel__field">
        <label class="models-panel__label" for="model-form-base-url">接口地址 (Base URL)</label>
        <input
          id="model-form-base-url"
          v-model="formState.baseUrl"
          type="url"
          class="models-panel__input models-panel__input--mono"
          placeholder="https://api.deepseek.com/v1"
          :disabled="isSaving"
        />
      </div>

      <div class="models-panel__field">
        <div class="models-panel__label-row">
          <label class="models-panel__label" for="model-form-api-key">API Key</label>
          <span v-if="editingExistingKeyHint && !formState.clearApiKey" class="models-panel__key-badge">
            <lucide-icon icon="ShieldCheck" :size="13" aria-hidden="true" />
            <span>已加密保存 {{ editingExistingKeyHint }}</span>
          </span>
        </div>

        <div class="models-panel__secret-wrap">
          <input
            id="model-form-api-key"
            v-model="formState.apiKey"
            :type="isApiKeyVisible ? 'text' : 'password'"
            class="models-panel__input models-panel__input--mono models-panel__input--secret"
            :placeholder="apiKeyPlaceholder"
            autocomplete="off"
            :disabled="isSaving || formState.clearApiKey"
          />
          <button
            type="button"
            class="models-panel__secret-toggle"
            :aria-label="isApiKeyVisible ? '隐藏 API Key' : '显示 API Key'"
            @click="isApiKeyVisible = !isApiKeyVisible"
          >
            <lucide-icon :icon="isApiKeyVisible ? 'EyeOff' : 'Eye'" :size="15" aria-hidden="true" />
          </button>
        </div>

        <label v-if="formState.id && editingExistingKeyHint" class="models-panel__checkbox">
          <input v-model="formState.clearApiKey" type="checkbox" :disabled="isSaving" />
          <span>保存时清除已存储的 API Key</span>
        </label>
      </div>

      <label class="models-panel__checkbox">
        <input v-model="formState.isDefault" type="checkbox" :disabled="isSaving" />
        <span>设为工作台默认模型（创作输入框将优先选用）</span>
      </label>

      <div class="models-panel__form-actions">
        <base-button
          variant="secondary"
          class="models-panel__secondary-btn"
          :disabled="isSaving"
          @click="handleCancelEdit"
        >
          取消
        </base-button>
        <base-button variant="primary" type="submit" class="models-panel__primary-btn" :loading="isSaving">
          <span>{{ isSaving ? '保存中…' : '保存配置' }}</span>
        </base-button>
      </div>
    </form>

    <div v-else-if="isLoading" class="models-panel__loading">
      <circle-loading :size="20" />
      <span>正在读取本地模型配置…</span>
    </div>

    <div v-else-if="modelList.length === 0" class="models-panel__empty">
      <div class="models-panel__empty-icon">
        <lucide-icon icon="Cpu" :size="22" aria-hidden="true" />
      </div>
      <h3 class="models-panel__empty-title">还没有配置本地模型</h3>
      <p class="models-panel__empty-desc">
        选择一个常用模型厂商快速创建配置，保存后即可在创作输入框的模型下拉框中直接使用。
      </p>
      <div class="models-panel__quick-presets">
        <button
          v-for="preset in quickPresets"
          :key="preset.id"
          type="button"
          class="models-panel__preset-btn"
          @click="handleStartCreate(preset.id)"
        >
          <lucide-icon icon="Plus" :size="13" aria-hidden="true" />
          <span>{{ preset.name }}</span>
        </button>
      </div>
    </div>

    <div v-else class="models-panel__list">
      <article v-for="item in modelList" :key="item.id" class="models-panel__card">
        <div class="models-panel__card-main">
          <div class="models-panel__card-top">
            <h3 class="models-panel__card-name">{{ item.name }}</h3>
            <span v-if="item.isDefault" class="models-panel__badge models-panel__badge--primary">默认</span>
            <span class="models-panel__badge">{{ getProviderName(item.provider) }}</span>
          </div>

          <div class="models-panel__card-meta">
            <span class="models-panel__mono">{{ item.modelId }}</span>
            <span class="models-panel__sep" aria-hidden="true">·</span>
            <span class="models-panel__url" :title="item.baseUrl">{{ item.baseUrl }}</span>
          </div>

          <div class="models-panel__card-key">
            <lucide-icon
              :icon="item.hasApiKey ? 'ShieldCheck' : 'KeyRound'"
              :size="13"
              class="models-panel__card-key-icon"
              :class="{ 'models-panel__card-key-icon--ready': item.hasApiKey }"
              aria-hidden="true"
            />
            <span v-if="item.hasApiKey">密钥已加密 · {{ item.apiKeyHint }}</span>
            <span v-else-if="item.provider === 'ollama'">本地运行 · 免 API Key</span>
            <span v-else>尚未填写 API Key</span>
          </div>
        </div>

        <div class="models-panel__card-actions">
          <button
            v-if="!item.isDefault"
            type="button"
            class="models-panel__action-btn"
            :disabled="isSaving"
            @click="handleSetDefault(item.id)"
          >
            设为默认
          </button>

          <button
            type="button"
            class="models-panel__icon-btn"
            title="编辑模型"
            aria-label="编辑模型"
            :disabled="isSaving"
            @click="handleStartEdit(item)"
          >
            <lucide-icon icon="Pencil" :size="14" aria-hidden="true" />
          </button>

          <button
            v-if="pendingDeleteId === item.id"
            type="button"
            class="models-panel__action-btn models-panel__action-btn--danger"
            :disabled="isSaving"
            @click="handleConfirmDelete(item.id)"
          >
            确认删除
          </button>
          <button
            v-else
            type="button"
            class="models-panel__icon-btn models-panel__icon-btn--danger"
            title="删除模型"
            aria-label="删除模型"
            :disabled="isSaving"
            @click="pendingDeleteId = item.id"
          >
            <lucide-icon icon="Trash2" :size="14" aria-hidden="true" />
          </button>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { MODEL_PROVIDER_PRESETS } from '@prism-reel/shared';
import type { ModelProfile, ModelProviderId, ModelProviderPreset } from '@prism-reel/shared';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseSelect from '@/components/base/base-select/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useModelStore } from '@/stores';
import type { SelectOption, SelectValue } from '@/types';

/**
 * 模型编辑表单本地状态
 */
interface ModelFormState {
  /**
   * 正在编辑的模型记录 ID，新增时为空字符串
   */
  id: string;

  /**
   * 选中的提供商标识
   */
  provider: ModelProviderId;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 接口基址
   */
  baseUrl: string;

  /**
   * 远端或本地模型标识符
   */
  modelId: string;

  /**
   * 新输入的明文 API Key
   */
  apiKey: string;

  /**
   * 编辑态下是否清除已有 API Key
   */
  clearApiKey: boolean;

  /**
   * 是否设为默认模型
   */
  isDefault: boolean;
}

const modelStore = useModelStore();
const { modelList, isLoading, isSaving, errorMessage } = storeToRefs(modelStore);
const { loadModels, saveModel, deleteModel, setDefaultModel } = modelStore;

const isEditing = ref(false);
const isApiKeyVisible = ref(false);
const editingExistingKeyHint = ref('');
const pendingDeleteId = ref<string | null>(null);
const localError = ref('');

const formState = reactive<ModelFormState>({
  id: '',
  provider: 'deepseek',
  name: '',
  baseUrl: '',
  modelId: '',
  apiKey: '',
  clearApiKey: false,
  isDefault: false,
});

const presetMap = new Map<ModelProviderId, ModelProviderPreset>(
  MODEL_PROVIDER_PRESETS.map((preset) => [preset.id, preset])
);

const quickPresets = MODEL_PROVIDER_PRESETS.slice(0, 5);

const providerSelectOptions: SelectOption[] = MODEL_PROVIDER_PRESETS.map((preset) => ({
  value: preset.id,
  label: preset.name,
  description: preset.defaultModelId || '自定义',
}));

const providerSelectModel = computed<SelectValue>({
  get: () => formState.provider,
  set: (value) => {
    if (typeof value === 'string' && presetMap.has(value as ModelProviderId)) {
      formState.provider = value as ModelProviderId;
    }
  },
});

const activePreset = computed<ModelProviderPreset | undefined>(() => presetMap.get(formState.provider));

const activeFeedbackError = computed(() => localError.value || errorMessage.value);

const apiKeyPlaceholder = computed(() => {
  if (formState.id && editingExistingKeyHint.value) {
    return '留空则保留当前已加密保存的密钥';
  }
  return activePreset.value?.placeholderApiKey ?? '填写 API Key';
});

/**
 * 解析提供商中文展示名称
 */
const getProviderName = (provider: ModelProviderId): string => {
  return presetMap.get(provider)?.name ?? provider;
};

/**
 * 按指定厂商预设填充新建表单字段
 */
const applyPresetDefaults = (providerId: ModelProviderId): void => {
  const preset = presetMap.get(providerId);
  if (!preset) {
    return;
  }

  formState.provider = preset.id;
  formState.name = preset.id === 'openai-compatible' ? '' : preset.name;
  formState.baseUrl = preset.defaultBaseUrl;
  formState.modelId = preset.defaultModelId;
};

/**
 * 进入新增模型表单，可从常用预设快捷带入默认端点与模型 ID
 */
const handleStartCreate = (providerId: ModelProviderId = 'deepseek'): void => {
  localError.value = '';
  pendingDeleteId.value = null;
  isApiKeyVisible.value = false;
  editingExistingKeyHint.value = '';
  formState.id = '';
  formState.apiKey = '';
  formState.clearApiKey = false;
  formState.isDefault = modelList.value.length === 0;
  applyPresetDefaults(providerId);
  isEditing.value = true;
};

/**
 * 进入已有模型的编辑表单，保留脱敏掩码提示而不回显明文密钥
 */
const handleStartEdit = (profile: ModelProfile): void => {
  localError.value = '';
  pendingDeleteId.value = null;
  isApiKeyVisible.value = false;
  editingExistingKeyHint.value = profile.hasApiKey ? profile.apiKeyHint : '';
  formState.id = profile.id;
  formState.provider = profile.provider;
  formState.name = profile.name;
  formState.baseUrl = profile.baseUrl;
  formState.modelId = profile.modelId;
  formState.apiKey = '';
  formState.clearApiKey = false;
  formState.isDefault = profile.isDefault;
  isEditing.value = true;
};

/**
 * 退出编辑态并返回模型列表
 */
const handleCancelEdit = (): void => {
  localError.value = '';
  isApiKeyVisible.value = false;
  isEditing.value = false;
};

/**
 * 切换提供商时，仅在新增模式下同步填充厂商默认端点与推荐模型 ID
 */
const handleProviderChange = (value: SelectValue): void => {
  if (formState.id || typeof value !== 'string') {
    return;
  }
  const providerId = value as ModelProviderId;
  if (presetMap.has(providerId)) {
    applyPresetDefaults(providerId);
  }
};

/**
 * 校验并提交模型配置表单，写入主进程本地 SQLite 与系统加密存储
 */
const handleSubmitForm = async (): Promise<void> => {
  localError.value = '';

  const name = formState.name.trim();
  const baseUrl = formState.baseUrl.trim();
  const modelId = formState.modelId.trim();
  const apiKey = formState.apiKey.trim();

  if (!name) {
    localError.value = '请填写模型显示名称';
    return;
  }
  if (!baseUrl) {
    localError.value = '请填写接口地址 (Base URL)';
    return;
  }
  if (!modelId) {
    localError.value = '请填写模型标识 (Model ID)';
    return;
  }

  try {
    await saveModel({
      id: formState.id || undefined,
      provider: formState.provider,
      name,
      baseUrl,
      modelId,
      apiKey: apiKey || undefined,
      clearApiKey: formState.clearApiKey,
      isDefault: formState.isDefault,
    });
    isEditing.value = false;
    isApiKeyVisible.value = false;
  } catch {
    // 错误提示已由 useModelStore 写入 errorMessage，保留表单供用户修正重试。
  }
};

/**
 * 切换指定模型为工作台默认模型
 */
const handleSetDefault = async (id: string): Promise<void> => {
  localError.value = '';
  pendingDeleteId.value = null;
  try {
    await setDefaultModel(id);
  } catch {
    // 失败文案已同步至 errorMessage。
  }
};

/**
 * 二次确认后删除指定模型配置
 */
const handleConfirmDelete = async (id: string): Promise<void> => {
  localError.value = '';
  try {
    await deleteModel(id);
    pendingDeleteId.value = null;
  } catch {
    // 失败文案已同步至 errorMessage。
  }
};

onMounted(() => {
  void loadModels().catch(() => undefined);
});
</script>

<style lang="scss" src="./models-panel.scss" scoped></style>
