# Frontend

The `frontend/` directory holds the Agent-X web UI.

**Status: every page runs on the backend.** There is no mock data and no demo fallback: when the API has no answer, the
page shows a loading, empty or error state. Prices, trades, portfolio, risk, backtests and benchmarks are computed by the
backend; the UI formats them. The only arithmetic done in the browser is chart overlays (SMA/EMA lines drawn over
archived bars, `src/lib/indicators.ts`), which no decision uses.

## Structure

| Path (`src/`) | Responsibility |
|---|---|
| `lib/api.ts` | The only place that calls `fetch`: base URL, bearer token, error parsing, ending the session on `401` |
| `lib/queryClient.ts` | TanStack Query cache; emptied whenever the session changes, so one user never sees another's data |
| `services/` | One function per endpoint: `auth`, `trading`, `backtests` |
| `hooks/` | Queries and mutations. Each mutation invalidates what it changes |
| `types/` | Response types. Money and prices are decimal **strings**, as sent by the API |
| `store/useAppStore.ts` | UI state only: sidebar, selected instrument, chart timeframe, toasts |
| `components/layout/TradingMonitor.tsx` | See "Pending orders" below |

## Stack and commands

| | |
|---|---|
| Framework | React 18, TypeScript 5, Vite 6 |
| Libraries | Tailwind CSS 3 (shadcn-style Radix UI components), React Router 6, TanStack Query 5, Zustand 5, react-hook-form + zod, Recharts 2, lightweight-charts 4 |
| Package manager | npm (`package-lock.json` is authoritative; use `npm ci`) |
| Node | Verified with Node 20.18 / npm 10.8 |

```bash
cd frontend
npm ci            # install exactly what the lockfile pins
npm run dev       # http://localhost:5173
npm run build     # type-check (tsc -b) and production build into frontend/dist (git-ignored)
npm run preview   # serve the production build
```

`npm run lint` type-checks the app and node configurations (`tsc -p tsconfig.app.json --noEmit`, Phase 8; it previously
checked nothing). `npm run build` also type-checks. There is no frontend unit-test suite or ESLint config yet. CI runs
lint and build on every change.

**Phase 8 production delivery:**
- Pages are lazy-loaded per route (`React.lazy`), which cut the JavaScript each page downloads by 31–64 %
  ([PHASE8.md](PHASE8.md) §4).
- `frontend/Dockerfile` builds the UI and serves it with unprivileged nginx (`nginx.conf`). nginx proxies `/api` and
  `/health` to the API (same origin, no CORS) and adds the UI's CSP and security headers.
- nginx rate-limits login and the API, caps bodies at 1 MB, and caches hashed assets immutably.
- The CSP allows Google Fonts (used by `index.html`). Self-hosting the two fonts would remove that third-party request.

## Connecting to the backend

- **No CORS on the backend.** The FastAPI app has no CORS middleware. Rather than change backend policy, the Vite dev server proxies `/api` and `/health` to the backend, so the browser stays same-origin.
- **Proxy target.** Set `VITE_API_PROXY_TARGET` in `frontend/.env.local` (copy `frontend/.env.example`). It defaults to `http://localhost:8000`.
- **Production.** Serve the built UI and the API from the same origin through a reverse proxy, or add an explicit CORS allow-list to the backend. Either is a Phase 8 deployment decision.
- **API address.** `VITE_API_BASE_URL` (default `/api/v1`). An absolute address also needs `CORS_ALLOW_ORIGINS` on the
  backend.
- **Authentication.** `POST /auth/login` returns a JWT that the tab keeps in `sessionStorage`. There are no refresh tokens:
  when the token expires (60 minutes by default) or is revoked, the next request gets `401` and the UI returns to the
  sign-in page with a message. A signed-out tab shows only that page.

## Pages and their endpoints

| Page | Endpoints |
|---|---|
| Sign in | `auth/register`, `auth/login`, `auth/me`, `auth/logout` |
| Shell (sidebar, instruments, monitor) | `market/quotes`, `settings`, `orders`, `portfolio/fills`, `risk/overview`, `exchange/process`, `exchange/protective-exits` |
| Dashboard | `portfolio/summary`, `portfolio/trades`, `market/candles`, `agent/*` |
| Trading | `market/quotes`, `market/candles`, `exchange/status`, `exchange/process`, `orders`, `orders/preview`, `portfolio/summary` |
| Portfolio | `portfolio/summary`, `portfolio/equity-curve`, `portfolio/trades` |
| Risk management | `risk/overview`, `risk/settings`, `risk/kill-switch`, `portfolio/performance` |
| Backtesting, Benchmark | `backtests` and its results, `backtests/strategies`, `backtests/{id}/instruments/{id}/metrics` |
| Trade journal, Daily insights | `journal/*`, `explanations/*` |
| Settings | `settings`, `account`, `portfolio/trades` (CSV export) |

## Behaviour to know

- **The order ticket decides nothing.** Its estimate is the answer of `POST /orders/preview`, which runs the real
  submission path and rolls it back. A sent order is shown with the status the backend gave it; it is called filled only
  once a fill exists.
- **Pending orders.** The backend evaluates resting orders, stops and targets only when asked. The agent worker asks in
  every cycle of a running agent. While the UI is open, `TradingMonitor` also asks once a minute if the account has an
  open order, or holdings during market hours. With the UI closed and no agent cycles, nothing is filled, stops included.
- **Updates are polled.** There is no push channel.
- **Benchmark** is Buy-and-Hold of the same share with the same costs, computed inside the backtest run. It is not an index.
- **Chart timeframes** above 5 minutes are the archived 5-minute bars grouped for display.
- **Preferences** (`/settings`) are stored per user in `user_settings`. Risk limits are separate: `/risk/settings`.

There is no frontend unit-test suite. Changes are checked with `npm run lint`, `npm run build` and a run in the browser.
