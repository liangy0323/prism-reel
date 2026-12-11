import { equalDirectorDraftValue } from '@prism-reel/shared';
import type { DirectorProgressStage, DirectorProgressStepItem } from '@prism-reel/shared';

/**
 * 发布回合阶段的实际状态。前台阶段按顺序切换，分镜与搜图等后台阶段独立计时和结束。
 *
 * @param publish 接收阶段快照的界面回调。
 * @returns 阶段切换、并行任务开始和会话重置方法。
 */
export const createDirectorProgress = (publish: (steps: DirectorProgressStepItem[]) => void) => {
  let steps: DirectorProgressStepItem[] = [];
  let sequentialStep: DirectorProgressStepItem | undefined;
  let startedAt = 0;

  const publishSnapshot = (): void => publish(steps.map((step) => ({ ...step })));

  const finish = (
    step: DirectorProgressStepItem,
    since: number,
    status: Exclude<DirectorProgressStepItem['status'], 'active'>
  ): void => {
    step.status = status;
    step.detail = `${Math.round(performance.now() - since)} ms`;
  };

  const reset = (): void => {
    steps = [];
    sequentialStep = undefined;
    publishSnapshot();
  };

  const closeSequentialStep = (): void => {
    if (!sequentialStep) return;
    finish(sequentialStep, startedAt, 'done');
    sequentialStep = undefined;
  };

  const enter = (stage: DirectorProgressStage, label: string): void => {
    const running = steps.find((step) => step.stage === stage && step.status === 'active');
    if (running && running !== sequentialStep) {
      running.label = label;
    } else if (sequentialStep?.stage === stage) {
      sequentialStep.label = label;
    } else {
      closeSequentialStep();
      sequentialStep = { stage, label, status: 'active' };
      startedAt = performance.now();
      steps.push(sequentialStep);
    }
    publishSnapshot();
  };

  /**
   * 并行阶段通过返回的回调结束，过期回调在重置后不会更新新回合的进度。
   */
  const beginTask = (stage: DirectorProgressStage, label: string) => {
    closeSequentialStep();
    const step: DirectorProgressStepItem = { stage, label, status: 'active' };
    const since = performance.now();
    steps.push(step);
    publishSnapshot();
    return (status: Exclude<DirectorProgressStepItem['status'], 'active'> = 'done'): void => {
      if (!steps.includes(step) || step.status !== 'active') return;
      finish(step, since, status);
      publishSnapshot();
    };
  };

  return { enter, beginTask, reset };
};

/**
 * 三方合并同一份 JSON 草稿。数组作为一个字段处理，嵌套对象逐字段比较；
 * 用户并行修改的字段优先，并返回字段路径供宿主记录跳过原因。
 */
export const mergeDirectorDraft = <T extends object>(base: T, proposed: T, live: T) => {
  const conflicts: string[] = [];
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

  const merge = (before: unknown, next: unknown, current: unknown, path: string): unknown => {
    if (equalDirectorDraftValue(before, next) || equalDirectorDraftValue(current, next)) return current;
    if (equalDirectorDraftValue(before, current)) return next;
    if (isRecord(before) && isRecord(next) && isRecord(current)) {
      const result = { ...current };
      for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
        const value = merge(before[key], next[key], current[key], path ? `${path}.${key}` : key);
        if (value === undefined) delete result[key];
        else result[key] = value;
      }
      return result;
    }
    conflicts.push(path);
    return current;
  };

  return { state: merge(base, proposed, live, '') as T, conflicts };
};

/**
 * 以单调序号和取消信号标识当前回合，供工作台在切换项目、卸载或主动停止时作废异步工作。
 */
export const createAgentTurnRunner = () => {
  let sequence = 0;
  let controller = new AbortController();
  const cancel = (): void => {
    sequence += 1;
    controller.abort();
  };
  return {
    get sequence() {
      return sequence;
    },
    get signal() {
      return controller.signal;
    },
    start() {
      cancel();
      controller = new AbortController();
      return sequence;
    },
    cancel,
  };
};

/**
 * 让只读 IPC 在取消后立即结束本轮等待。主进程独立完成的查询结果随后自动丢弃。
 */
export const waitForDirectorOperation = <T>(operation: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error('本轮操作已中止'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
