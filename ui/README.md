# Chat demo UI

Requires Node.js 22.20 or newer. Install dependencies with `pnpm install` (the repository includes a pnpm lockfile).

- `npm run dev`: start Vite; run the backend separately on port 8080.
- `npm run build`: type-check and build the UI.
- `npm run lint`: lint the source.
- `npm test`: mount the React providers with React Testing Library and run their lifecycle tests using Vitest, jsdom, and mocked WebSockets/timers.

## Connection configuration

By default the browser connects to `/ws` on the page's origin, using WSS on HTTPS pages. Vite's development server proxies `/ws` to `ws://127.0.0.1:8080`. In deployment, configure the site's reverse proxy to forward WebSocket upgrades at `/ws` to the backend, or set `VITE_WS_URL` at build time to an explicit endpoint. HTTPS pages reject insecure WebSocket endpoints.

## Session lifecycle

[EventsProvider](src/contexts/EventsProvider.tsx) owns the socket, subscriptions, requests, and connection state directly with React hooks. [AuthProvider](src/contexts/AuthProvider.tsx) owns login, logout, stored credentials, and reconnect authentication. Components use the existing context hooks; there are no separate client classes or external stores.

Sign-in submits only a display name. The UI stores the server-issued identity and private token in tab-scoped session storage only after `AUTHENTICATED`. Refresh and reconnect send `RESUME_SESSION`; application requests wait for `sessionReady`. Temporary disconnections retain the remembered identity and show a reconnecting state. Expired or replaced sessions return to sign-in.

Sends fail immediately while disconnected; there is no offline replay. Requests have a 10-second deadline and at most 100 may be pending. The client pings every 10 seconds, allows 5 seconds for a matching pong, and reconnects with capped exponential backoff. Logout clears local state immediately, attempts server revocation with a 3-second deadline, and replaces the connection. Malformed or unavailable browser storage does not prevent startup.

The composer, sample conversation list, and encryption provider remain demo placeholders; this change supplies connection/session correctness, not chat delivery or encryption.
