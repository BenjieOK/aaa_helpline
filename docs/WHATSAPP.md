# WhatsApp check-in reminders (WAHA)

People can ask for their daily check-in reminder and Sunday summary on WhatsApp (Mood → bell → **WhatsApp** tab). The server sends these through **WAHA** (WhatsApp HTTP API, <https://waha.devlike.pro>). WAHA is a free, self-hosted service that runs a WhatsApp Web session for one phone number. It is the same kind of tool as whatsapp-web.js, Baileys and Evolution API.

## Read this first: the risk

WAHA is **not** an official WhatsApp product. It acts as WhatsApp Web, and WhatsApp's terms don't allow automated or bulk messaging that way. **WhatsApp can ban the number at any time, without warning.** When that happens, WhatsApp reminders simply stop. The app, push and email reminders keep working.

What the app already does to keep the risk low:

- **Opt-in only.** Someone types their number, we send a 6-digit code, and nothing is stored until they type it back. The same number gets at most 3 codes a day, and a code allows 5 tries.
- **Low and slow.** One message at a time, at least `WAHA_GAP_MS` apart (5 s plus a random 0–3 s), and at most `WAHA_DAILY_LIMIT` a day (150).
- **No link previews**, short plain text, and a Stop link in every message. Stopping deletes the number.
- Numbers that WAHA reports as not on WhatsApp are removed.

What you should do:

1. **Use a dedicated number**: a new SIM just for reminders. Never the helpline number or anyone's personal number.
2. Before linking it, use the number normally for a week or two from a phone: set a profile name (AnyAdvice Helpline) and photo, and send and receive some messages.
3. Keep volume modest. If many people sign up, move to the official **Meta WhatsApp Cloud API**: reminders there are paid "utility" template messages.
4. Keep the phone charged and online at least every couple of weeks, or WhatsApp unlinks the session.

## 1. Run WAHA

WAHA needs a machine that stays on, with a **persistent folder** for the session. Without one, every restart asks for a new QR scan. A small VPS (1 GB RAM) is enough with the NOWEB engine, which doesn't run a browser.

```bash
docker run -d --name waha --restart unless-stopped \
  -e WHATSAPP_DEFAULT_ENGINE=NOWEB \
  -e WAHA_API_KEY='<long random key, e.g. openssl rand -hex 32>' \
  -v "$PWD/waha-sessions:/app/.sessions" \
  -p 127.0.0.1:3000:3000 \
  devlikeapro/waha
```

Put it behind HTTPS (Caddy, nginx or Cloudflare Tunnel), for example at `https://waha.anyadvice.org`. Don't expose port 3000 directly: WAHA holds a live WhatsApp login. Recent WAHA versions also protect the dashboard with `WAHA_DASHBOARD_USERNAME` and `WAHA_DASHBOARD_PASSWORD`; set them.

On Render, WAHA can run as a separate **Private Service** from the `devlikeapro/waha` image, with a disk mounted at `/app/.sessions`. Disks need a paid plan. The app then reaches it at its private address (`http://waha:3000`).

## 2. Link the number

1. Open WAHA's dashboard (`https://waha.anyadvice.org/dashboard`) and enter the API key.
2. Start the session called `default`.
3. On the dedicated phone, go to WhatsApp → **Settings → Linked devices → Link a device**, and scan the QR code.
4. The session should show **WORKING**.

## 3. Connect the app

Set these on the app's server (Render → Environment):

| Variable | Value |
|---|---|
| `WAHA_URL` | `https://waha.anyadvice.org` (no trailing slash) |
| `WAHA_API_KEY` | the same key as above |
| `WAHA_SESSION` | `default` (optional) |
| `WAHA_GAP_MS`, `WAHA_DAILY_LIMIT` | optional, defaults 5000 and 150 |

`SESSION_SECRET` must also be set (32+ characters). It signs the code tokens and Stop links.

The Care Console → **System** card *Email & WhatsApp reminders* then shows "WhatsApp connected" and how many people signed up. "Not connected" means the session needs a new QR scan.

## 4. Test it

1. In the app, open Mood → bell → **WhatsApp**, enter your own number and press **Send me a code**.
2. Type the code. You should get a "You're all set" message.
3. The first reminder arrives at the time you chose. To try it sooner, pick a time 2–3 minutes ahead.
4. Open the Stop link in the message and press **Yes, stop them**. No more messages arrive.

## How it works (for developers)

- `server/whatsapp.ts`: the WAHA adapter. It sends `POST {WAHA_URL}/api/sendText` with `X-Api-Key` and the body `{ session, chatId: "<digits>@c.us", text, linkPreview: false }`. It also handles pacing, the daily cap and the session status for the Care Console.
- `server/contacts.ts`: stores confirmed email and WhatsApp reminders (Supabase `reminder_contacts`, or `data/reminder-contacts.json`) and runs them from the server's minute loop.
- `server/notify.ts`: builds the message wording and the links (`/mood?checkin`, `/reminders?stop=…`).
- `POST /api/reminders/contact` sends the code. `POST /api/reminders/contact/verify` checks it. `POST /api/reminders/contact/stop` stops the messages.
- The code itself is never stored. The browser holds a signed token containing an HMAC of the code, bound to the number, which expires after 15 minutes.
