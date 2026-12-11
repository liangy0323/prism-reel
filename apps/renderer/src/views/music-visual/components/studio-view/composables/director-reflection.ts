import type { DirectorActionTraceItem, DirectorToolCall } from '@prism-reel/shared';
import type { AgentMusicRequestOutcome } from '@/types';

/**
 * 读取现代动作列表，兼容只返回旧场景补丁的模型和调用方。
 */
export const collectDirectorCalls = (output: AgentMusicRequestOutcome): DirectorToolCall[] => {
  if (output.actions?.length) return output.actions;
  if (!output.patch) return [];
  const { summary: _summary, ...args } = output.patch;
  return [{ tool: 'update_scene', args }];
};

/**
 * 按具体拒绝项结算一次反思。无序号的旧回包仅在目标唯一时接受。
 * 单个动作修复后只替换该项的旧诊断，仍失败时保留本次最具体的原因。
 *
 * @param corrected 一次反思返回的动作和解析诊断。
 * @param rejected 发送给模型的有序拒绝清单，索引加一即为反思序号。
 * @param trace 工作区当前轨迹，保留与本轮反思无关的结果。
 * @param apply 按既有宿主规则校验修正动作，产生的轨迹会被归属到相应拒绝项。
 * @param isCurrent 当前项目与回合作用域是否仍然有效。
 * @returns 是否至少修正了一项动作，供回合选择反思元信息。
 */
export const settleDirectorReflection = async (
  corrected: AgentMusicRequestOutcome,
  rejected: readonly DirectorActionTraceItem[],
  trace: DirectorActionTraceItem[],
  apply: (call: DirectorToolCall) => Promise<boolean>,
  isCurrent: () => boolean
): Promise<boolean> => {
  const updates = new Map<DirectorActionTraceItem, DirectorActionTraceItem[]>();
  const extraDiagnostics: DirectorActionTraceItem[] = [];
  const findTarget = (tool: string, index: number | undefined, diagnostic = false) => {
    const matches = (item: DirectorActionTraceItem): boolean =>
      item.tool === tool || item.tool === 'director-actions' || (diagnostic && tool === 'director-actions');
    if (index !== undefined) {
      const item = rejected[index - 1];
      return item && matches(item) ? item : undefined;
    }
    const candidates = rejected.filter(matches);
    return candidates.length === 1 ? candidates[0] : undefined;
  };
  const record = (target: DirectorActionTraceItem | undefined, items: readonly DirectorActionTraceItem[]): void => {
    const pending = target ? (updates.get(target) ?? []) : extraDiagnostics;
    for (const item of items) {
      if (
        !pending.some(
          (previous) =>
            previous.tool === item.tool && previous.status === item.status && previous.detail === item.detail
        )
      ) {
        pending.push(item);
      }
    }
    if (target) updates.set(target, pending);
  };

  let repaired = false;
  for (const call of collectDirectorCalls(corrected)) {
    if (!isCurrent()) return false;
    const target = findTarget(call.tool, call.repairIndex);
    if (!target) continue;
    const before = trace.length;
    const applied = await apply(call);
    const results = trace.splice(before);
    if (applied || results.length) record(target, results);
    repaired ||= applied;
  }
  if (!isCurrent()) return false;
  for (const { repairIndex, ...diagnostic } of corrected.rejectedActions ?? []) {
    const target = findTarget(diagnostic.tool, repairIndex, true);
    record(target, [diagnostic]);
  }
  for (const [original, replacements] of updates) {
    const index = trace.indexOf(original);
    if (index >= 0) trace.splice(index, 1, ...replacements);
  }
  for (const diagnostic of extraDiagnostics) {
    if (
      !trace.some(
        (item) =>
          item.tool === diagnostic.tool && item.status === diagnostic.status && item.detail === diagnostic.detail
      )
    )
      trace.push(diagnostic);
  }
  return repaired;
};
