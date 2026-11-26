import { createContext } from "react";

export type SocketMessage = {
  subject: string;
  payload?: unknown;
  requestId?: string;
};
export type MessageHandler = (message: SocketMessage) => void;

export type EventsState = {
  connected: boolean;
  connectionId: number;
  closeCode?: number;
  subscribe: (subjects: string | string[], handler: MessageHandler) => () => void;
  send: (message: SocketMessage) => boolean;
  request: (message: SocketMessage, timeout?: number) => Promise<SocketMessage>;
  reconnect: () => void;
};

export const EventsContext = createContext<EventsState | null>(null);
