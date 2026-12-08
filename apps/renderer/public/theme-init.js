/**
 * 在首帧渲染前同步 Electron 浅色系统偏好，避免深浅主题切换闪烁。
 */
if (window.electronAPI && window.matchMedia('(prefers-color-scheme: light)').matches) {
  document.documentElement.dataset.theme = 'light';
}
