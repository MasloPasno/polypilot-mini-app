# Add the Mini App to the PolyPilot Telegram bot

The final Mini App URL must use HTTPS.

## 1. Environment variable

Add to `.env`:

```env
MINI_APP_URL=https://your-public-mini-app-url.example
```

Load it in `app/config.py`:

```python
import os

MINI_APP_URL = os.getenv("MINI_APP_URL", "").strip()
```

## 2. Telegram keyboard button

```python
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from app.config import MINI_APP_URL


def get_mini_app_keyboard():
    if not MINI_APP_URL:
        return None

    return InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    "Open PolyPilot App",
                    web_app=WebAppInfo(url=MINI_APP_URL),
                )
            ]
        ]
    )
```

Send this keyboard from `/start`, Help or Settings.

## 3. BotFather menu button

In BotFather:

1. `/mybots`
2. Select PolyPilot.
3. `Bot Settings` -> `Menu Button` -> `Configure menu button`.
4. Enter the same HTTPS Mini App URL.
5. Use the label `Open PolyPilot`.

## 4. Backend CORS

Use the exact hosted Mini App origin:

```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://your-public-mini-app-url.example"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Telegram-Init-Data"],
)
```

Do not use `allow_origins=["*"]` for the production authenticated API.

## 5. Important security boundary

The frontend supplies Telegram `initData`, but only FastAPI may decide:

- who the user is;
- which subscription is active;
- whether a Demo limit allows the action;
- what balance is available;
- which price is locked for the order;
- whether and how a position resolves.

See `BACKEND_API.md` for the endpoint contract.
