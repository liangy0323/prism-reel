/**
 * 将秒数格式化为 `MM:SS` 时间码，用于制作页底部时间轴与进度展示
 *
 * @param seconds 时间（秒）
 */
export const formatTimecode = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};
