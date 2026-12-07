export const APP_DARK_BG = '#09090d' as const;

export const IPC_CHANNELS = {
  APP_GET_INFO: 'app:get-info',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  EXPORT_START: 'export:start',
  EXPORT_CANCEL: 'export:cancel',
  EXPORT_PORT: 'export:port',
  AGENT_CONNECT: 'agent:connect',
  AGENT_PORT: 'agent:port',
} as const;
