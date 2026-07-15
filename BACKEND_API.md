# PolyPilot Mini App backend contract

Base URL is configured in `config.js`. JSON is used for every response and request.

## Authentication

The frontend sends Telegram Web App `initData` in:

```http
X-Telegram-Init-Data: query_id=...&user=...&auth_date=...&hash=...
```

The server must validate the hash with the Telegram bot token, reject stale `auth_date`, and derive `user_id` only from the validated payload. Never accept a browser-supplied user ID, plan, balance or limit.

## Required endpoints

### `GET /api/me`

```json
{
  "id": 7293587130,
  "username": "xtkez",
  "first_name": "Trader",
  "plan": "free",
  "subscription_expires_at": null
}
```

### `GET /api/demo/account`

Store money as integer cents or `Decimal`, never binary floating point.

```json
{
  "balance": 5000.00,
  "total_pnl": 0.00,
  "plan_key": "free",
  "trial_started_at": "2026-07-15T10:00:00Z",
  "trial_expires_at": "2026-07-18T10:00:00Z",
  "can_trade": true,
  "can_top_up": true
}
```

### `POST /api/demo/top-up`

```json
{ "amount": 5000 }
```

The server applies plan rules. Free may refill only during the three-day trial; Standard cannot refill; Pro and Unlimited can refill.

### `GET /api/markets`

Query parameters: `category`, `search`, `offset`, `limit`.

```json
{
  "items": [
    {
      "id": "123",
      "question": "Will ...?",
      "category": "Crypto",
      "outcomes": ["Yes", "No"],
      "prices": [0.64, 0.36],
      "volume": 18000000,
      "liquidity": 900000,
      "endDate": "2026-12-31T23:59:59Z",
      "image": "https://...",
      "slug": "event-slug",
      "description": "Complete market rules...",
      "resolutionSource": "https://...",
      "url": "https://polymarket.com/event/event-slug"
    }
  ],
  "has_more": true
}
```

Return the current executable Demo prices. Cache Polymarket discovery briefly, but re-check price when creating an order.

### `GET /api/markets/{market_id}`

Return one fresh market object in the same format, including `description`, `resolutionSource`, current prices, close time and original Polymarket URL. This powers the Rules & Details sheet.

### `POST /api/demo/orders`

```json
{
  "idempotency_key": "market-123-unique-value",
  "market_id": "123",
  "outcome": "Yes",
  "amount": 100.00,
  "expected_price": 0.64,
  "kind": "market"
}
```

The server must:

1. validate subscription and trial access;
2. validate balance and amount;
3. refresh the executable price;
4. reject unacceptable price movement or return the final locked Demo price;
5. create the order and debit balance in one database transaction;
6. enforce a unique `(user_id, idempotency_key)` constraint.

### `GET /api/demo/positions`

```json
{
  "items": [
    {
      "id": "order-id",
      "kind": "market",
      "question": "Will ...?",
      "outcome": "Yes",
      "price": 0.64,
      "shares": 156.25,
      "amount": 100.00,
      "potentialPayout": 156.25,
      "status": "open",
      "endDate": "2026-12-31T23:59:59Z"
    }
  ]
}
```

Statuses: `open`, `won`, `lost`, `refunded`.

### `POST /api/demo/settle`

Checks the user's unresolved positions whose markets have closed. The operation must be idempotent. For each winning share, credit the final redemption value, update P&L and store the official resolution source and timestamp.

```json
{
  "checked": 4,
  "resolved": 2,
  "credited": 312.50
}
```

## Settlement worker

Run a background job after each market closes. Resolve the official outcome, update the position, credit payout for winners or refunds, update P&L and record the source plus resolution timestamp. The database transaction must be idempotent.

## Production requirements

- HTTPS only.
- Restrictive CORS for the Mini App origin.
- Telegram initData validation.
- Rate limits per user and IP.
- Server-side subscription and feature limits.
- UTC timestamps.
- Decimal money calculations.
- Structured logs and an application error handler.
