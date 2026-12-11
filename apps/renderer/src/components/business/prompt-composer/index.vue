<template>
  <div
    class="prompt-composer"
    :class="{
      'prompt-composer--focused': isFocused,
      'prompt-composer--dragging': isDraggingOver,
      'prompt-composer--disabled': props.disabled,
    }"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDropFiles"
  >
    <div v-if="isDraggingOver" class="prompt-composer__drop-mask" aria-hidden="true">
      <div class="prompt-composer__drop-hint">
        <base-icon icon="Upload" :size="20" />
        <span>{{ props.dropHintText }}</span>
      </div>
    </div>

    <div v-if="attachmentList.length > 0" class="prompt-composer__attachments">
      <base-scrollbar :max-height="112">
        <div class="prompt-composer__attachment-list">
          <div v-for="item in attachmentList" :key="item.id" class="prompt-composer__attachment-chip">
            <base-icon
              :icon="resolveAttachmentIcon(item)"
              :size="14"
              class="prompt-composer__attachment-icon"
              aria-hidden="true"
            />
            <span class="prompt-composer__attachment-name" :title="item.localPath || item.name">{{ item.name }}</span>
            <span v-if="item.size > 0" class="prompt-composer__attachment-size">{{ formatFileSize(item.size) }}</span>
            <span v-else class="prompt-composer__attachment-size">本地路径</span>
            <button
              type="button"
              class="prompt-composer__attachment-remove"
              :aria-label="`移除附件 ${item.name}`"
              @click="handleRemoveAttachment(item.id)"
            >
              <base-icon icon="X" :size="12" aria-hidden="true" />
            </button>
          </div>
        </div>
      </base-scrollbar>
    </div>

    <div
      v-if="pendingPathCandidates.length > 0"
      class="prompt-composer__path-suggestions"
      role="region"
      aria-label="检测到的本地图片路径"
    >
      <div v-for="candidate in pendingPathCandidates" :key="candidate.normalizedPath" class="prompt-composer__path-bar">
        <base-icon icon="Image" :size="14" class="prompt-composer__path-icon" aria-hidden="true" />
        <span class="prompt-composer__path-text" :title="candidate.normalizedPath">
          检测到本地图片：<strong>{{ candidate.fileName }}</strong>
        </span>
        <button type="button" class="prompt-composer__path-confirm" @click="handleConfirmDetectedPath(candidate)">
          导入这张图
        </button>
        <button
          type="button"
          class="prompt-composer__path-dismiss"
          :aria-label="`忽略路径 ${candidate.fileName}`"
          @click="handleDismissDetectedPath(candidate.normalizedPath)"
        >
          <base-icon icon="X" :size="12" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div v-if="fileNotice" class="prompt-composer__notice" role="status">
      <span class="prompt-composer__notice-text">{{ fileNotice }}</span>
      <button type="button" class="prompt-composer__notice-close" aria-label="关闭提示" @click="clearFileNotice">
        <base-icon icon="X" :size="12" aria-hidden="true" />
      </button>
    </div>

    <div class="prompt-composer__editor">
      <textarea
        ref="textareaRef"
        v-model="promptText"
        class="prompt-composer__textarea"
        :placeholder="props.placeholder"
        :disabled="props.disabled"
        :rows="props.minRows"
        @input="syncTextareaHeight"
        @focus="isFocused = true"
        @blur="isFocused = false"
        @keydown="handleTextareaKeydown"
        @paste="handlePaste"
      />
    </div>

    <input
      ref="fileInputRef"
      type="file"
      :accept="fileInputAccept"
      :multiple="props.maxFiles > 1"
      hidden
      @change="handleFileInputChange"
    />

    <div class="prompt-composer__toolbar">
      <div class="prompt-composer__toolbar-left">
        <base-select
          v-model="selectedModelValue"
          class="prompt-composer__model-select"
          :options="modelSelectOptions"
          size="sm"
          variant="ghost"
          placeholder="选择模型"
          empty-text="尚未配置本地模型"
          :dropdown-min-width="248"
          :disabled="props.disabled || props.isGenerating"
          @change="handleModelChange"
        >
          <template #selected="{ option }">
            <base-icon icon="Cpu" :size="14" class="prompt-composer__model-icon" aria-hidden="true" />
            <span class="prompt-composer__model-name">{{ option.label }}</span>
          </template>

          <template #option="{ option }">
            <div class="prompt-composer__model-option">
              <span class="prompt-composer__model-option-name">{{ option.label }}</span>
              <span v-if="option.description" class="prompt-composer__model-option-desc">
                {{ option.description }}
              </span>
            </div>
          </template>

          <template #empty>
            <div class="prompt-composer__model-empty">
              <span>暂无可用模型</span>
              <button type="button" class="prompt-composer__model-manage" @click="handleOpenModelSettings()">
                去设置中配置
              </button>
            </div>
          </template>

          <template #footer="{ close }">
            <button type="button" class="prompt-composer__model-manage" @click="handleOpenModelSettings(close)">
              <base-icon icon="Settings" :size="13" aria-hidden="true" />
              <span>管理本地模型</span>
            </button>
          </template>
        </base-select>

        <button
          v-if="props.showFilePicker"
          type="button"
          class="prompt-composer__file-btn"
          :disabled="props.disabled || props.isGenerating"
          title="选择本地图片或音频素材"
          @click="handleTriggerFilePick"
        >
          <base-icon icon="FolderOpen" :size="14" aria-hidden="true" />
          <span>{{ props.filePickerLabel }}</span>
        </button>

        <slot name="toolbar-left" />
      </div>

      <div class="prompt-composer__toolbar-right">
        <slot name="toolbar-right" />

        <button
          v-if="props.isGenerating"
          type="button"
          class="prompt-composer__action prompt-composer__action--stop"
          @click="handleStop"
        >
          <base-loading :size="14" color="currentColor" />
          <span>停止</span>
        </button>

        <button
          v-else
          type="button"
          class="prompt-composer__action prompt-composer__action--submit"
          :disabled="isSubmitDisabled"
          @click="handleSubmit"
        >
          <base-icon icon="ArrowUp" :size="15" aria-hidden="true" />
          <span>{{ props.submitLabel }}</span>
        </button>
      </div>
    </div>

    <base-dialog v-model="isModelRequiredDialogOpen" title="尚未配置本地模型" width="420" align-center>
      <div class="prompt-composer__model-guard">
        <div class="prompt-composer__model-guard-icon" aria-hidden="true">
          <base-icon icon="Cpu" :size="20" />
        </div>
        <p class="prompt-composer__model-guard-desc">{{ modelGuardMessage }}</p>
      </div>

      <template #footer>
        <base-button variant="secondary" @click="isModelRequiredDialogOpen = false">稍后再说</base-button>
        <base-button
          variant="primary"
          class="prompt-composer__model-guard-confirm"
          @click="handleConfirmConfigureModel"
        >
          立即去配置
        </base-button>
      </template>
    </base-dialog>
  </div>
</template>

<script setup lang="ts">
import { MODEL_PROVIDER_PRESETS } from '@prism-reel/shared';

import { useModelStore, useSettingsStore } from '@/stores';
import type {
  ComposerAttachment,
  ComposerSubmitPayload,
  DetectedLocalImagePath,
  LucideIconName,
  SelectOption,
  SelectValue,
} from '@/types';

import { formatFileSize, useComposerFiles } from './composables/use-composer-files';
import { useComposerModelResume } from './composables/use-composer-model-resume';
import { detectLocalImagePathsInText, removeDetectedPathFromText } from './utils/local-path-detector';

const promptText = defineModel<string>({ default: '' });

/**
 * 全场景通用自然语言创作输入框组件输入参数
 */
interface Props {
  /**
   * 输入框占位提示文案
   */
  placeholder?: string;

  /**
   * 拖拽文件悬停在输入框上时展示的提示文案
   */
  dropHintText?: string;

  /**
   * 右侧主提交按钮文案
   */
  submitLabel?: string;

  /**
   * 是否在工具栏左侧显示内置的「选文件」按钮
   */
  showFilePicker?: boolean;

  /**
   * 内置「选文件」按钮文案
   */
  filePickerLabel?: string;

  /**
   * 文本域最小可见行数
   */
  minRows?: number;

  /**
   * 文本域自动增高的最大像素高度
   */
  maxTextareaHeight?: number;

  /**
   * 是否允许向输入区拖拽文件
   */
  allowDrop?: boolean;

  /**
   * 是否自动探测粘贴文本中的本地图片绝对路径并展示「导入这张图」确认条
   */
  allowLocalPathDetect?: boolean;

  /**
   * 允许选择的扩展名或 MIME 前缀列表，为空时接受任意类型
   */
  accept?: string[];

  /**
   * 单次最多附带的文件数量
   */
  maxFiles?: number;

  /**
   * 单个文件体积上限（MB）
   */
  maxFileSizeMb?: number;

  /**
   * 提交前是否校验本地已配置可用模型；未配置时弹窗拦截并引导前往设置
   */
  requireModel?: boolean;

  /**
   * 是否处于 AI 导演生成中状态，为 true 时主按钮切换为停止操作
   */
  isGenerating?: boolean;

  /**
   * 是否整体禁用输入与交互
   */
  disabled?: boolean;

  /**
   * 提交成功后是否自动清空文本与附件草稿
   */
  clearOnSubmit?: boolean;

  /**
   * 自动续发归属作用域标识（制作页传入项目 ID、起始页传入 `'start-view'`，切换作用域时自动作废待续发指令）
   */
  resumeScopeKey?: string;
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '描述你想要的画面氛围、镜头节奏，或选文件 / 拖入本地素材…（Enter 发送，Shift + Enter 换行）',
  dropHintText: '松开鼠标即可添加到当前创作指令',
  submitLabel: '发送',
  showFilePicker: true,
  filePickerLabel: '选文件',
  minRows: 2,
  maxTextareaHeight: 168,
  allowDrop: true,
  allowLocalPathDetect: true,
  accept: () => [],
  maxFiles: 6,
  maxFileSizeMb: 200,
  requireModel: true,
  isGenerating: false,
  disabled: false,
  clearOnSubmit: false,
  resumeScopeKey: 'default',
});

/**
 * 通用自然语言创作输入框事件声明
 */
interface Emits {
  submit: [payload: ComposerSubmitPayload];
  stop: [];
  filesChange: [attachments: ComposerAttachment[]];
  modelChange: [modelId: string | null];
}

const emits = defineEmits<Emits>();

const modelStore = useModelStore();
const { modelList, activeModel, isLoaded: isModelStoreLoaded } = storeToRefs(modelStore);
const { loadModels, setActiveModelId } = modelStore;
const settingsStore = useSettingsStore();
const { isOpen: isSettingsOpen } = storeToRefs(settingsStore);
const { openSettings } = settingsStore;

const textareaRef = useTemplateRef<HTMLTextAreaElement>('textareaRef');
const fileInputRef = useTemplateRef<HTMLInputElement>('fileInputRef');
const isFocused = ref(false);
const isSubmittingGuard = ref(false);
const isModelRequiredDialogOpen = ref(false);
const modelGuardMessage = ref(
  '当前本地尚未配置可用的 AI 模型，请先完成模型配置后再发送创作指令（支持 DeepSeek、通义千问、OpenAI、Claude 或免 Key 的本地 Ollama）。'
);
const dismissedPaths = ref<string[]>([]);

const {
  attachmentList,
  isDraggingOver,
  fileNotice,
  addFiles,
  addConfirmedLocalPath,
  removeAttachment,
  clearAttachments,
  clearFileNotice,
  handleDragEnter,
  handleDragOver,
  handleDragLeave,
  handleDrop,
} = useComposerFiles({
  allowDrop: () => props.allowDrop && !props.disabled,
  accept: () => props.accept,
  maxFiles: () => props.maxFiles,
  maxFileSizeMb: () => props.maxFileSizeMb,
});

const providerLabelMap = new Map(MODEL_PROVIDER_PRESETS.map((preset) => [preset.id, preset.name]));

const modelSelectOptions = computed<SelectOption[]>(() => {
  return modelList.value.map((profile) => {
    const providerName = providerLabelMap.get(profile.provider) ?? profile.provider;
    return {
      value: profile.id,
      label: profile.name,
      description: `${providerName} · ${profile.modelId}`,
      group: providerName,
    };
  });
});

const selectedModelValue = computed<SelectValue>({
  get: () => activeModel.value?.id ?? null,
  set: (value) => {
    setActiveModelId(typeof value === 'string' ? value : null);
  },
});

const fileInputAccept = computed<string>(() => props.accept.join(','));

const isSubmitDisabled = computed<boolean>(() => {
  if (props.disabled || props.isGenerating || isSubmittingGuard.value) {
    return true;
  }
  return promptText.value.trim().length === 0 && attachmentList.value.length === 0;
});

/**
 * 实时计算当前文本中待用户确认导入的本地图片路径候选（过滤已附加或已手动忽略的路径）
 */
const pendingPathCandidates = computed<DetectedLocalImagePath[]>(() => {
  if (!props.allowLocalPathDetect || props.disabled) {
    return [];
  }
  const detected = detectLocalImagePathsInText(promptText.value);
  if (detected.length === 0) {
    return [];
  }

  const attachedPaths = new Set(
    attachmentList.value.map((item) => item.localPath?.toLowerCase()).filter((item): item is string => Boolean(item))
  );
  const dismissedSet = new Set(dismissedPaths.value.map((item) => item.toLowerCase()));

  return detected.filter((item) => {
    const key = item.normalizedPath.toLowerCase();
    return !attachedPaths.has(key) && !dismissedSet.has(key);
  });
});

/**
 * 根据附件语义分类挑选对应的图标
 */
const resolveAttachmentIcon = (attachment: ComposerAttachment): LucideIconName => {
  if (attachment.kind === 'audio') {
    return 'Music';
  }
  if (attachment.kind === 'video') {
    return 'Video';
  }
  if (attachment.kind === 'image') {
    return 'Image';
  }
  return 'FileText';
};

/**
 * 按当前文本内容重新测量并调整 textarea 高度，超过上限后交由内部滚动承接
 */
const syncTextareaHeight = (): void => {
  const el = textareaRef.value;
  if (!el) {
    return;
  }

  el.style.height = 'auto';
  const nextHeight = Math.min(el.scrollHeight, props.maxTextareaHeight);
  el.style.height = `${nextHeight}px`;
  el.style.overflowY = el.scrollHeight > props.maxTextareaHeight ? 'auto' : 'hidden';
};

/**
 * 响应模型下拉框切换，向外部同步最新选中的模型 ID
 */
const handleModelChange = (value: SelectValue): void => {
  emits('modelChange', typeof value === 'string' ? value : null);
};

/**
 * 从模型选择器快捷打开设置弹窗并直达「模型」配置页
 */
const handleOpenModelSettings = (closeDropdown?: () => void): void => {
  closeDropdown?.();
  openSettings('models');
};

/**
 * 打开系统文件选择器附加本地图片或音频文件
 */
const handleTriggerFilePick = (): void => {
  if (props.disabled || props.isGenerating) {
    return;
  }
  fileInputRef.value?.click();
};

/**
 * 将系统文件选择器返回的文件写入统一附件队列
 */
const handleFileInputChange = (event: Event): void => {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files && files.length > 0) {
    const added = addFiles(files);
    if (added.length > 0) {
      emits('filesChange', [...attachmentList.value]);
    }
  }
  input.value = '';
};

/**
 * 支持直接粘贴剪贴板图片文件到通用附件队列
 */
const handlePaste = (event: ClipboardEvent): void => {
  if (props.disabled) {
    return;
  }
  const files = event.clipboardData?.files;
  if (files && files.length > 0) {
    const added = addFiles(files);
    if (added.length > 0) {
      event.preventDefault();
      emits('filesChange', [...attachmentList.value]);
    }
  }
};

/**
 * 响应用户显式点击「导入这张图」，将探测到的本地路径转为受控附件并清理原始路径文本
 */
const handleConfirmDetectedPath = (candidate: DetectedLocalImagePath): void => {
  const added = addConfirmedLocalPath(candidate.normalizedPath, candidate.fileName);
  if (!added) {
    return;
  }
  promptText.value = removeDetectedPathFromText(promptText.value, candidate.rawMatch);
  emits('filesChange', [...attachmentList.value]);
  void nextTick(syncTextareaHeight);
};

/**
 * 忽略单条探测到的本地图片路径提示
 */
const handleDismissDetectedPath = (normalizedPath: string): void => {
  if (!dismissedPaths.value.includes(normalizedPath)) {
    dismissedPaths.value = [...dismissedPaths.value, normalizedPath];
  }
};

/**
 * 处理文件释放事件并向上派发最新附件集合
 */
const handleDropFiles = (event: DragEvent): void => {
  const added = handleDrop(event);
  if (added.length > 0) {
    emits('filesChange', [...attachmentList.value]);
  }
};

/**
 * 删除单条附件并同步通知父组件
 */
const handleRemoveAttachment = (id: string): void => {
  removeAttachment(id);
  emits('filesChange', [...attachmentList.value]);
};

/**
 * 清空当前输入文本、附件草稿与路径忽略状态
 */
const reset = (): void => {
  promptText.value = '';
  dismissedPaths.value = [];
  clearAttachments();
  emits('filesChange', []);
  void nextTick(syncTextareaHeight);
};

/**
 * 聚焦到自然语言输入框
 */
const focus = (): void => {
  textareaRef.value?.focus();
};

/**
 * 查找当前已配置可用凭据的本地模型（本地 Ollama 允许无 API Key）
 */
const resolveReadyLocalModel = async (forceReload = false) => {
  if (forceReload || !isModelStoreLoaded.value || modelList.value.length === 0) {
    await loadModels(true).catch(() => undefined);
  }
  const target = activeModel.value ?? modelList.value[0] ?? null;
  if (!target) {
    return null;
  }
  if (target.provider !== 'ollama' && !target.hasApiKey) {
    return null;
  }
  return target;
};

/**
 * 统一派发提交事件并按需清空草稿
 */
const dispatchComposerSubmit = (payload: ComposerSubmitPayload): void => {
  emits('submit', payload);
  if (props.clearOnSubmit) {
    reset();
  }
};

const { stageBlockedSubmit, armResumeAfterSettings, cancelIfNotArmed, clearPendingResume } = useComposerModelResume({
  resumeScopeKey: () => props.resumeScopeKey,
  isSettingsOpen,
  isDisabled: () => props.disabled,
  isGenerating: () => props.isGenerating,
  resolveReadyModel: () => resolveReadyLocalModel(true),
  onResumeSubmit: (payload) => {
    dispatchComposerSubmit(payload);
  },
});

/**
 * 校验本地是否已配置可用模型（本地 Ollama 允许无 API Key，其他提供商需已加密保存密钥）
 */
const ensureLocalModelReady = async (): Promise<boolean> => {
  if (!props.requireModel) {
    return true;
  }

  if (!isModelStoreLoaded.value || modelList.value.length === 0) {
    await loadModels(true).catch(() => undefined);
  }

  const target = activeModel.value ?? modelList.value[0] ?? null;
  if (!target) {
    modelGuardMessage.value =
      '当前本地尚未配置任何 AI 模型，请先完成模型配置后再发送创作指令（支持 DeepSeek、通义千问、OpenAI、Claude 或免 Key 的本地 Ollama）。';
    isModelRequiredDialogOpen.value = true;
    return false;
  }

  if (target.provider !== 'ollama' && !target.hasApiKey) {
    modelGuardMessage.value = `当前选中的模型「${target.name}」尚未填写 API Key，请先前往设置补充密钥或切换为本地 Ollama 模型后再发送。`;
    isModelRequiredDialogOpen.value = true;
    return false;
  }

  return true;
};

/**
 * 点击拦截弹窗中的「立即去配置」，登记续发等待标志并直达设置弹窗的模型配置页
 */
const handleConfirmConfigureModel = (): void => {
  armResumeAfterSettings();
  isModelRequiredDialogOpen.value = false;
  openSettings('models');
};

/**
 * 提交自然语言指令、当前模型与附件快照；若本地未配置模型则弹窗拦截、保留草稿并在完成配置后自动续发一次
 */
const handleSubmit = async (): Promise<void> => {
  if (isSubmitDisabled.value) {
    return;
  }

  isSubmittingGuard.value = true;
  try {
    const payload: ComposerSubmitPayload = {
      prompt: promptText.value.trim(),
      modelId: activeModel.value?.id ?? null,
      attachments: [...attachmentList.value],
    };

    const ready = await ensureLocalModelReady();
    if (!ready) {
      stageBlockedSubmit(payload);
      return;
    }

    clearPendingResume();
    dispatchComposerSubmit(payload);
  } finally {
    isSubmittingGuard.value = false;
  }
};

/**
 * 触发停止当前生成任务
 */
const handleStop = (): void => {
  emits('stop');
};

/**
 * Enter 提交、Shift + Enter 换行，且忽略中文输入法组合态下的确认回车
 */
const handleTextareaKeydown = (event: KeyboardEvent): void => {
  if (event.key !== 'Enter' || event.shiftKey) {
    return;
  }
  if (event.isComposing || event.keyCode === 229) {
    return;
  }

  event.preventDefault();
  if (!event.repeat) void handleSubmit();
};

watch(isModelRequiredDialogOpen, (open) => {
  if (!open) {
    cancelIfNotArmed();
  }
});

watch(
  () => props.resumeScopeKey,
  (nextScope, prevScope) => {
    if (nextScope !== prevScope) {
      isModelRequiredDialogOpen.value = false;
    }
  }
);

watch(promptText, (nextVal) => {
  if (!nextVal.trim() && dismissedPaths.value.length > 0) {
    dismissedPaths.value = [];
  }
  void nextTick(syncTextareaHeight);
});

onMounted(() => {
  void nextTick(syncTextareaHeight);
  void loadModels().catch(() => undefined);
});

defineExpose({
  focus,
  reset,
  addFiles,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
