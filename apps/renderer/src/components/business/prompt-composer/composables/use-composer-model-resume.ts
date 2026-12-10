import type { Ref } from 'vue';
import type { ModelProfile } from '@prism-reel/shared';

import type { ComposerSubmitPayload } from '@/types';

/**
 * 因缺少可用本地模型而暂存的完整提交载荷（含提示词、模型选择与附件队列）
 */
export interface PendingComposerResumeEntry {
  /**
   * 拦截发生时的作用域标识（如项目 ID 或 `'start-view'`），切换作用域即自动作废
   */
  scopeKey: string;

  /**
   * 待续发的完整提交载荷快照
   */
  payload: ComposerSubmitPayload;

  /**
   * 是否已由用户点击「立即去配置」进入设置流程；未点击前关闭提示框不会在随后关闭设置时误发
   */
  awaitingSettingsClose: boolean;
}

/**
 * 未配置模型时输入框自动续发状态机依赖
 */
export interface UseComposerModelResumeDeps {
  resumeScopeKey: () => string;
  isSettingsOpen: Ref<boolean>;
  isDisabled: () => boolean;
  isGenerating: () => boolean;
  resolveReadyModel: () => Promise<ModelProfile | null>;
  onResumeSubmit: (payload: ComposerSubmitPayload) => void;
}

/**
 * 管理通用创作输入框在“本地未配置模型”拦截后的完整自动续发闭环
 *
 * - 拦截时完整暂存 `prompt`、`modelId` 与 `attachments`，同时保留输入框原草稿以防用户取消配置；
 * - 用户点击「立即去配置」并完成模型配置关闭设置后，**严格自动续发一次**；
 * - 用户取消配置、重复开关设置、切换项目或组件卸载时，确保零跨项目串发与零重复触发。
 */
export const useComposerModelResume = (deps: UseComposerModelResumeDeps) => {
  let pendingEntry: PendingComposerResumeEntry | null = null;
  let resumeSeq = 0;
  let isDisposed = false;

  /**
   * 暂存因缺少可用本地模型而被拦截的完整提交快照
   */
  const stageBlockedSubmit = (payload: ComposerSubmitPayload): void => {
    pendingEntry = {
      scopeKey: deps.resumeScopeKey(),
      payload: {
        prompt: payload.prompt,
        modelId: payload.modelId,
        attachments: [...payload.attachments],
      },
      awaitingSettingsClose: false,
    };
  };

  /**
   * 标记用户已点击「立即去配置」，等待设置弹窗关闭后检查并续发一次
   */
  const armResumeAfterSettings = (): void => {
    if (!pendingEntry) {
      return;
    }
    pendingEntry = {
      ...pendingEntry,
      awaitingSettingsClose: true,
    };
  };

  /**
   * 当拦截提示框关闭且尚未进入设置流程时清理待续发状态（输入框草稿仍由调用方保留）
   */
  const cancelIfNotArmed = (): void => {
    if (pendingEntry && !pendingEntry.awaitingSettingsClose) {
      pendingEntry = null;
    }
  };

  /**
   * 立即作废当前作用域的待续发任务与在途异步校验
   */
  const clearPendingResume = (): void => {
    resumeSeq += 1;
    pendingEntry = null;
  };

  watch(deps.isSettingsOpen, async (open, wasOpen) => {
    if (open || !wasOpen || !pendingEntry || !pendingEntry.awaitingSettingsClose) {
      return;
    }

    // 立即取出并清空，确保同一暂存指令至多消费一次，重复关闭设置绝不误发。
    const stashed = pendingEntry;
    pendingEntry = null;

    if (isDisposed || stashed.scopeKey !== deps.resumeScopeKey() || deps.isDisabled() || deps.isGenerating()) {
      return;
    }

    const seq = ++resumeSeq;
    const readyModel = await deps.resolveReadyModel().catch(() => null);
    if (
      isDisposed ||
      seq !== resumeSeq ||
      !readyModel ||
      stashed.scopeKey !== deps.resumeScopeKey() ||
      deps.isDisabled() ||
      deps.isGenerating()
    ) {
      return;
    }

    deps.onResumeSubmit({
      ...stashed.payload,
      modelId: readyModel.id,
    });
  });

  watch(
    () => deps.resumeScopeKey(),
    (nextScope, prevScope) => {
      if (nextScope !== prevScope) {
        clearPendingResume();
      }
    }
  );

  onScopeDispose(() => {
    isDisposed = true;
    clearPendingResume();
  });

  return {
    stageBlockedSubmit,
    armResumeAfterSettings,
    cancelIfNotArmed,
    clearPendingResume,
  };
};
