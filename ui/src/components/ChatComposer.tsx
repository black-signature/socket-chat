import { useState, type SubmitEvent } from "react";
import { useAuthContext } from "../hooks/useAuthContext";

export function ChatComposer() {
  const [draft, setDraft] = useState("");
  const { sessionReady } = useAuthContext();

  const sendMessage = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !sessionReady) return;

    console.log("🚀 ~ sendMessage ~ text:", text);
  };

  return (
    <form className="composer" onSubmit={sendMessage}>
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Write a message..."
        aria-label="Message"
        autoComplete="off"
      />
      <div className="composer-actions">
        <button
          type="button"
          className="attach-button"
          aria-label="Attach a file"
        >
          ＋
        </button>
        <button
          type="submit"
          className="send-button"
          disabled={!draft.trim() || !sessionReady}
          aria-label="Send message"
        >
          ↑
        </button>
      </div>
    </form>
  );
}
