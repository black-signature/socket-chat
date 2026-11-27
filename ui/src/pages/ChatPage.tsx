import { SideBar } from "../components/Sidebar";
import { ChatHeader } from "../components/ChatHeader";
import { ChatComposer } from "../components/ChatComposer";
import { ChatArea } from "../components/ChatArea";
import { useEventsContext } from "../hooks/useEventsContext";
import { useEffect, useState } from "react";
import { useAuthContext } from "../hooks/useAuthContext";

export type OnlineUser = {
  id: string;
  userName: string;
};

export function ChatPage() {
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const { subscribe, send } = useEventsContext();
  const { sessionReady, error } = useAuthContext();

  useEffect(() => {
    const unsubscribeUsers = subscribe<OnlineUser[]>(
      "USERS_LIST",
      (message) => {
        const { payload } = message;
        setOnlineUsers(payload ?? []);
      },
    );

    return unsubscribeUsers;
  }, [subscribe]);

  useEffect(() => {
    if (!sessionReady) return;
    send({ subject: "REQUEST_USERS_LIST" });
  }, [sessionReady, send]);

  return (
    <main className="chat-app">
      <SideBar onlineUsers={onlineUsers} />

      <section className="conversation-panel">
        <ChatHeader />
        {error && <p role="alert">{error}</p>}
        <ChatArea messages={[]} />
        <ChatComposer />
      </section>
    </main>
  );
}
