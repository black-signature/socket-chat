import { useState } from "react";
import type { SubmitEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuthContext } from "../hooks/useAuthContext";
import { useEventsContext } from "../hooks/useEventsContext";

import "./SignIn.css";

export function SignIn() {
  const navigate = useNavigate();
  const { login, busy, error, isLoggedIn } = useAuthContext();
  const { connected } = useEventsContext();
  const [username, setUsername] = useState("");

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const userName = username.trim();
    if (!userName || busy || !connected) return;
    if (await login(userName)) navigate("/", { replace: true });
  };

  if (isLoggedIn) return <Navigate to="/" replace />;

  return (
    <main className="signin-page">
      <section className="signin-card" aria-labelledby="signin-title">
        <div className="signin-logo">
          <span /> chatter
        </div>
        <div className="signin-intro">
          <p className="signin-eyebrow">Welcome back</p>
          <h1 id="signin-title">Who&apos;s joining the conversation?</h1>
          <p>Choose a name to enter your chat workspace.</p>
        </div>

        <form className="signin-form" onSubmit={handleSubmit}>
          <label htmlFor="username">Your name</label>
          <input
            id="username"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="e.g. Maya Rodriguez"
            autoComplete="off"
            autoFocus
            maxLength={100}
            disabled={busy}
            required
          />
          <button
            type="submit"
            disabled={busy || !connected || !username.trim()}
          >
            {busy ? "Signing in…" : "Continue"} <span>→</span>
          </button>
        </form>

        {!connected && <p role="status">Connecting to the server…</p>}
        {error && <p role="alert">{error}</p>}

        <p className="signin-note">
          This demo uses your name to identify you in this browser tab.
        </p>
        <Link className="back-link" to="/">
          ← Back to chat
        </Link>
      </section>
    </main>
  );
}
