import { useAuthContext } from "../hooks/useAuthContext";

export function ChatHeader() {
  const { userDetails, initial, sessionReady } = useAuthContext();
  return (
    <header className="conversation-header">
      <div className="contact">
        <span className="avatar maya">{initial}</span>
        <div>
          <h1>{userDetails?.userName}</h1>
          <p role="status">
            <span className={`online-dot ${sessionReady ? "" : "offline"}`} />
            {sessionReady ? "Online" : "Reconnecting…"}
          </p>
        </div>
      </div>
      <div className="header-actions">
        <button className="icon-button" aria-label="Start a call">
          ⌕
        </button>
        <button className="icon-button" aria-label="More conversation options">
          •••
        </button>
      </div>
    </header>
  );
}
