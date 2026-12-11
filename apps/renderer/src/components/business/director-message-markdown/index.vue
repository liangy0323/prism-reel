<template>
  <div ref="containerRef" class="director-markdown" @click="handleCopy" @keydown="handleKeydown"></div>
</template>

<script setup lang="ts">
import morphdom from 'morphdom';
import { toast } from '@/composables/use-toast';
import { alignSurrogateBoundary, directorMarkdown, preprocessMarkdown } from './markdown';

/**
 * 将完整消息与流式增量复用同一套 Markdown 排版。
 */
interface Props {
  /**
   * 已经过协议围栏过滤的正文。
   */
  content: string;
  /**
   * 模型仍在追加内容时启用平滑呈现。
   */
  streaming?: boolean;
}
const props = defineProps<Props>();
const containerRef = useTemplateRef<HTMLElement>('containerRef');
const copyResetTimers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
const STREAM_RENDER_INTERVAL = 32;
let displayedLength = 0;
let frame = 0;
let lastRenderTime = 0;
let lastRenderedText = '';
let lastRenderedFinal = false;

/**
 * 仅修补发生变化的节点，保留键盘焦点、选区与复制成功态。
 */
const render = (text: string, final: boolean): void => {
  const container = containerRef.value;
  if (!container || (text === lastRenderedText && final === lastRenderedFinal)) return;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = directorMarkdown.render(preprocessMarkdown(text, !final));
  morphdom(container, wrapper, {
    childrenOnly: true,
    onBeforeElUpdated(from, to) {
      if (from.matches('.director-markdown__copy.copied')) {
        to.classList.add('copied');
        to.textContent = '已复制';
      }
      return !from.isEqualNode(to);
    },
  });
  lastRenderedText = text;
  lastRenderedFinal = final;
};

/**
 * 落后较多时加速追帧，结束时只保留短尾动画。减少动效偏好下整批呈现。
 */
const tick = (now: number): void => {
  frame = 0;
  if (now - lastRenderTime < STREAM_RENDER_INTERVAL) {
    frame = requestAnimationFrame(tick);
    return;
  }
  lastRenderTime = now;
  const remaining = props.content.length - displayedLength;
  const complete =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const step = Math.max(props.streaming ? 2 : 10, Math.ceil(remaining / (props.streaming ? 7 : 3)));
  displayedLength = complete
    ? props.content.length
    : alignSurrogateBoundary(props.content, Math.min(displayedLength + step, props.content.length));
  render(props.content.slice(0, displayedLength), !props.streaming && displayedLength === props.content.length);
  if (displayedLength < props.content.length) frame = requestAnimationFrame(tick);
};

/**
 * 点击仅产生用户发起的复制操作。异步权限拒绝通过现有提示宿主反馈。
 */
const handleCopy = async (event: Event): Promise<void> => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLElement>('a[data-copy-url]');
  const button = event.target.closest<HTMLButtonElement>('button.director-markdown__copy');
  const text = link?.dataset.copyUrl ?? button?.closest('.director-markdown__code')?.querySelector('code')?.textContent;
  if (text === undefined || text === null) return;
  event.preventDefault();
  try {
    await navigator.clipboard.writeText(text);
    if (!containerRef.value) return;
    toast.success(link ? '链接已复制' : '代码已复制');
    if (!button) return;
    clearTimeout(copyResetTimers.get(button));
    button.textContent = '已复制';
    button.classList.add('copied');
    copyResetTimers.set(
      button,
      setTimeout(() => {
        button.textContent = '复制';
        button.classList.remove('copied');
        copyResetTimers.delete(button);
      }, 1600)
    );
  } catch {
    if (containerRef.value) toast.error('无法访问剪贴板，请选中文本后复制');
  }
};

/**
 * 无导航目标的链接使用按钮式键盘交互。
 */
const handleKeydown = (event: KeyboardEvent): void => {
  if (
    event.target instanceof Element &&
    event.target.closest('a[data-copy-url]') &&
    (event.key === 'Enter' || event.key === ' ')
  )
    void handleCopy(event);
};

watch(
  () => [props.content, props.streaming] as const,
  ([content, streaming], [, wasStreaming]) => {
    const tailLength = content.length - displayedLength;
    const finishTail = wasStreaming && tailLength > 0 && tailLength <= 160 && content.startsWith(lastRenderedText);
    if (!streaming && !finishTail) {
      cancelAnimationFrame(frame);
      frame = 0;
      displayedLength = content.length;
      render(content, true);
      return;
    }
    if (!content.startsWith(lastRenderedText)) displayedLength = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  },
  { flush: 'post' }
);

onMounted(() => {
  if (props.streaming) frame = requestAnimationFrame(tick);
  else {
    displayedLength = props.content.length;
    render(props.content, true);
  }
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  for (const timer of copyResetTimers.values()) clearTimeout(timer);
  copyResetTimers.clear();
});
</script>

<style lang="scss" src="./index.scss"></style>
