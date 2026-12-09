import { registerAgentHandlers } from './modules/agent';
import { registerAppHandlers } from './modules/app';
import { registerExportHandlers } from './modules/export';
import { registerModelHandlers } from './modules/models';
import { registerMusicVisualHandlers } from './modules/music-visual';
import { registerThemeHandlers } from './modules/theme';
import { registerUpdateHandlers } from './modules/update';
import { registerWindowHandlers } from './modules/window';

/**
 * 在主窗口首次加载前统一注册各业务域的 IPC 处理器，应用生命周期内调用一次。
 */
export const registerIpcHandlers = (): void => {
  registerAppHandlers();
  registerWindowHandlers();
  registerThemeHandlers();
  registerAgentHandlers();
  registerExportHandlers();
  registerModelHandlers();
  registerMusicVisualHandlers();
  registerUpdateHandlers();
};
