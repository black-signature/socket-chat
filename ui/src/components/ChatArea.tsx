import { useAuthContext } from "../hooks/useAuthContext";

interface ChatAreaProps {
  messages: Message[];
}

export function ChatArea(props: ChatAreaProps) {
  const { messages } = props;
  const { userDetails, initial } = useAuthContext();

  return (
    <div className="message-area">
      <div className="conversation-start">
        <span className="avatar maya">{initial}</span>
        <h2>{userDetails?.userName}</h2>
        <p>This is the beginning of your conversation.</p>
      </div>
      <div className="message-list">
        <div className="date-separator">
          <span>Today</span>
        </div>
        {messages.map((message) => (
          <article
            className={`message ${message.mine ? "mine" : ""}`}
            key={message.id}
          >
            {!message.mine && <span className="avatar maya">M</span>}
            <div className="message-content">
              <div className="message-meta">
                <strong>{message.author}</strong>
                <time>{message.time}</time>
              </div>
              <p>{message.text}</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
