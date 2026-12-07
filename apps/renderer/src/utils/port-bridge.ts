import { PORT_BRIDGE_TAG, type PortBridgeWindowMessage } from '@prism-reel/shared';

export const listenTransferredPort = (
  channel: string,
  handler: (port: MessagePort) => void
): (() => void) => {
  const listener = (event: MessageEvent<PortBridgeWindowMessage>): void => {
    if (event.source !== window) return;
    if (event.data?.tag !== PORT_BRIDGE_TAG || event.data.channel !== channel) return;
    const port = event.ports[0];
    if (!port) return;
    handler(port);
  };

  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
};
