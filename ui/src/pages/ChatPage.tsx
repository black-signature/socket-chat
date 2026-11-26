import { SideBar } from "../components/Sidebar";
import { ChatHeader } from "../components/ChatHeader";
import { ChatComposer } from "../components/ChatComposer";
import { ChatArea } from "../components/ChatArea";
import { useEventsContext } from "../hooks/useEventsContext";
import { useEffect } from "react";
import { useAuthContext } from "../hooks/useAuthContext";

export function ChatPage() {
  const { subscribe, send } = useEventsContext();
  const { sessionReady, error } = useAuthContext();

  useEffect(() => {
    const unsubscribeUsers = subscribe("USERS_LIST", (message) => {
      console.log("🚀 ~ ChatPage ~ message:", message);
    });

    return unsubscribeUsers;
  }, [subscribe]);

  useEffect(() => {
    if (!sessionReady) return;
    send({ subject: "REQUEST_USERS_LIST" });
  }, [sessionReady, send]);

  return (
    <main className="chat-app">
      <SideBar />

      <section className="conversation-panel">
        <ChatHeader />
        {error && <p role="alert">{error}</p>}
        <ChatArea messages={[]} />
        <ChatComposer />
      </section>
    </main>
  );
}
