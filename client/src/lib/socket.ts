import { io } from 'socket.io-client';

export const socket = io('/', {
  autoConnect: true,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 500,
  reconnectionDelayMax: 6000,
  timeout: 10000,
});

export async function emitAck<T = Record<string, unknown>>(event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload ?? {}, (response: T) => {
      resolve(response);
    });
  });
}
