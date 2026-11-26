import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthContext } from "../hooks/useAuthContext";

export function SideBar() {
  const { userDetails, initial, logout, sessionReady } = useAuthContext();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const closeMenu = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const handleSignOut = () => {
    void logout();
    navigate("/signin");
  };

  return (
    <aside className="chat-sidebar">
      <div className="sidebar-heading">
        <div className="app-logo">
          <span /> chatter
        </div>
        <button className="icon-button" aria-label="New conversation">
          ＋
        </button>
      </div>

      <label className="search-box">
        <span>⌕</span>
        <input type="search" placeholder="Search conversations" />
      </label>

      <p className="sidebar-label">Messages</p>
      <button className="conversation active">
        <span className="avatar maya">M</span>
        <span className="conversation-copy">
          <strong>Maya Rodriguez</strong>
          <small>Let me know if anything...</small>
        </span>
        <time>10:36</time>
      </button>
      <button className="conversation">
        <span className="avatar blue">T</span>
        <span className="conversation-copy">
          <strong>Team Updates</strong>
          <small>Jordan: Shipping today</small>
        </span>
        <time>Yesterday</time>
      </button>
      <button className="conversation">
        <span className="avatar purple">D</span>
        <span className="conversation-copy">
          <strong>Design Crew</strong>
          <small>New files are ready</small>
        </span>
        <time>Mon</time>
      </button>

      <div className="sidebar-footer">
        <span className="avatar you">{initial}</span>
        <span>
          <strong>{userDetails?.userName}</strong>
          <small>{sessionReady ? "Available" : "Reconnecting…"}</small>
        </span>
        <div className="account-menu-wrap" ref={menuRef}>
          <button
            className="more-button"
            aria-label="Account options"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            •••
          </button>
          {menuOpen && (
            <div className="account-menu" role="menu">
              <button
                className="account-menu-item"
                role="menuitem"
                onClick={handleSignOut}
              >
                <span aria-hidden="true">↪</span>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
