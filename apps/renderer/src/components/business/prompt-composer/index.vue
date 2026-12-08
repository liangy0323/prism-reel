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
        <lucide-icon icon="Upload" :size="20" />
        <span>{{ props.dropHintText }}</span>
      </div>
    </div>

    <div v-if="attachmentList.length > 0" class="prompt-composer__attachments">
      <base-scrollbar :max-height="112">
        <div class="prompt-composer__attachment-list">
          <div v-for="item in attachmentList" :key="item.id" class="prompt-composer__attachment-chip">
            <lucide-icon
              :icon="resolveAttachmentIcon(item)"
              :size="14"
              class="prompt-composer__attachment-icon"
              aria-hidden="true"
            />
            <span class="prompt-composer__attachment-name" :title="item.name">{{ item.name }}</span>
            <span class="prompt-composer__attachment-size">{{ formatFileSize(item.size) }}</span>
            <button
              type="button"
              class="prompt-composer__attachment-remove"
              :aria-label="`移除附件 ${item.name}`"
              @click="handleRemoveAttachment(item.id)"
            >
              <lucide-icon icon="X" :size="12" aria-hidden="true" />
            </button>
          </div>
        </div>
      </base-scrollbar>
    </div>

    <div v-if="fileNotice" class="prompt-composer__notice" role="status">
      <span class="prompt-composer__notice-text">{{ fileNotice }}</span>
      <button type="button" class="prompt-composer__notice-close" aria-label="关闭提示" @click="clearFileNotice">
        <lucide-icon icon="X" :size="12" aria-hidden="true" />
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
      />
    </div>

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
            <lucide-icon icon="Cpu" :size="14" class="prompt-composer__model-icon" aria-hidden="true" />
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
              <lucide-icon icon="Settings" :size="13" aria-hidden="true" />
              <span>管理本地模型</span>
            </button>
          </template>
        </base-select>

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
          <circle-loading :size="14" color="currentColor" />
          <span>停止</span>
        </button>

        <button
          v-else
          type="button"
          class="prompt-composer__action prompt-composer__action--submit"
          :disabled="isSubmitDisabled"
          @click="handleSubmit"
        >
          <lucide-icon icon="ArrowUp" :size="15" aria-hidden="true" />
          <span>{{ props.submitLabel }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { MODEL_PROVIDER_PRESETS } from '@prism-reel/shared';

import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import BaseSelect from '@/components/base/base-select/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { LucideIconName } from '@/components/base/lucide-icon/icons';
import { useModelStore, useSettingsStore } from '@/stores';
import type { ComposerAttachment, ComposerSubmitPayload, SelectOption, SelectValue } from '@/types';

import { formatFileSize, useComposerFiles } from './composables/use-composer-files';

const promptText = defineModel<string>({ default: '' });

/**
 * 通用自然语言创作输入框组件输入参数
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
   * 拖拽文件允许的扩展名或 MIME 前缀列表，为空时接受任意类型
   */
  accept?: string[];

  /**
   * 单次最多附带的拖拽文件数量
   */
  maxFiles?: number;

  /**
   * 单个拖拽文件体积上限（MB）
   */
  maxFileSizeMb?: number;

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
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '描述你想要的画面氛围、镜头节奏或直接拖入参考素材…（Enter 发送，Shift + Enter 换行）',
  dropHintText: '松开鼠标即可添加到当前创作指令',
  submitLabel: '开始创作',
  minRows: 2,
  maxTextareaHeight: 168,
  allowDrop: true,
  accept: () => [],
  maxFiles: 10,
  maxFileSizeMb: 200,
  isGenerating: false,
  disabled: false,
  clearOnSubmit: false,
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
const { modelList, activeModel } = storeToRefs(modelStore);
const { loadModels, setActiveModelId } = modelStore;
const { openSettings } = useSettingsStore();

const textareaRef = useTemplateRef<HTMLTextAreaElement>('textareaRef');
const isFocused = ref(false);

const {
  attachmentList,
  isDraggingOver,
  fileNotice,
  addFiles,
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

const isSubmitDisabled = computed<boolean>(() => {
  if (props.disabled || props.isGenerating) {
    return true;
  }
  return promptText.value.trim().length === 0 && attachmentList.value.length === 0;
});

/**
 * 根据附件 MIME 类型或后缀挑选合适的语义图标
 */
const resolveAttachmentIcon = (attachment: ComposerAttachment): LucideIconName => {
  const mime = attachment.mimeType.toLowerCase();
  const name = attachment.name.toLowerCase();

  if (mime.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|m4a)$/.test(name)) {
    return 'Music';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/.test(name)) {
    return 'Video';
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/.test(name)) {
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
 * 清空当前输入文本与全部附件草稿
 */
const reset = (): void => {
  promptText.value = '';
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
 * 提交自然语言指令、当前模型与附件快照
 */
const handleSubmit = (): void => {
  if (isSubmitDisabled.value) {
    return;
  }

  const payload: ComposerSubmitPayload = {
    prompt: promptText.value.trim(),
    modelId: activeModel.value?.id ?? null,
    attachments: [...attachmentList.value],
  };

  emits('submit', payload);
  if (props.clearOnSubmit) {
    reset();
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
  handleSubmit();
};

watch(promptText, () => {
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
