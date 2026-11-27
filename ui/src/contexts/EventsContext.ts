import { createContext } from "react";

export type SocketMessage<T = unknown> = {
  subject: string;
  payload?: T;
  requestId?: string;
};
export type MessageHandler<T = unknown> = (message: SocketMessage<T>) => void;

export type EventsState = {
  connected: boolean;
  connectionId: number;
  closeCode?: number;
  subscribe: <T = unknown>(
    subjects: string | string[],
    handler: MessageHandler<T>,
  ) => () => void;
  send: (message: SocketMessage) => boolean;
  request: (message: SocketMessage, timeout?: number) => Promise<SocketMessage>;
  reconnect: () => void;
};

export const EventsContext = createContext<EventsState | null>(null);
