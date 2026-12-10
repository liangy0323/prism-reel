/**
 * 在首帧渲染前同步 Electron 浅色系统偏好与已缓存的品牌强调色，避免深浅主题与强调色首帧闪烁。
 */
if (window.electronAPI && window.matchMedia('(prefers-color-scheme: light)').matches) {
  document.documentElement.dataset.theme = 'light';
}
try {
  const cachedAccent = window.localStorage.getItem('prismreel:theme-accent');
  if (
    cachedAccent === 'emerald' ||
    cachedAccent === 'cobalt' ||
    cachedAccent === 'violet' ||
    cachedAccent === 'amber' ||
    cachedAccent === 'rose' ||
    cachedAccent === 'cyan'
  ) {
    document.documentElement.dataset.accent = cachedAccent;
  }
} catch {
  // 忽略受限存储环境的首帧缓存读取异常，应用挂载后由主进程持久化值同步。
}
