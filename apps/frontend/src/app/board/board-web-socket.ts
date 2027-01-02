import { InjectionToken } from '@angular/core';

/**
 * The class the canvas connects to its board with instead of `WebSocket` (`webSocketImpl` of `<elysion-canvas>`). `undefined`
 * by default: the canvas connects to the realtime service.
 */
export const BOARD_WEB_SOCKET = new InjectionToken<typeof WebSocket | undefined>(
  'BOARD_WEB_SOCKET',
  { factory: () => undefined },
);
