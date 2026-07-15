# PolyPilot Telegram Mini App

Production-oriented frontend prototype for the PolyPilot Telegram bot.

## Product structure

- **Home** - Telegram profile, subscription, clickable Demo balance, P&L and every open/resolved position.
- **Demo** - all active binary prediction markets, global Polymarket search, full market rules and YES/NO paper orders.
- **Market** - PolyPilot NFT Market Coming Soon.

The app uses the public Polymarket Gamma API for discovery, global search, market details and local Demo settlement when no PolyPilot backend is configured. It falls back to clearly marked preview markets if the public feed is unavailable. Demo account state is device-local only while `apiBase` is empty.

## Connect the FastAPI backend

1. Open `config.js`.
2. Set `apiBase` to the backend HTTPS origin.
3. Implement the endpoints documented in `BACKEND_API.md`.
4. Allow the Mini App HTTPS origin in backend CORS settings.
5. Validate Telegram `initData` on every authenticated backend request.

Never trust plan, balance, order price or Telegram identity from browser storage in production.

## Telegram deployment

Host this directory on an HTTPS static host. In BotFather, configure the published URL as the bot menu Web App. The frontend already reads the Telegram user's name and sends raw Telegram `initData` to the configured backend in `X-Telegram-Init-Data`.

## Local preview

Open `index.html`. Without a backend, markets attempt to load from the public Gamma API and paper orders are stored in `localStorage`.
