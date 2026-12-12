# Bair Estates

A private family app for recording money in and money out on the family's houses. Every entry becomes a row on
the **Money Log** tab of the family's property management Google Sheet, exactly as if someone had typed it.
The sheet stays the single source of truth.

```
 phone (installable web app)  ──►  helper (Cloudflare Worker)  ──►  Google Sheet + Drive
   family code, no Google login       holds every key and secret        rows, receipts, documents
```

## What it does

- **Sign in once:** type the family code, then pick your name. No passwords, no Google login.
- **Money In / Money Out:** one question per screen: house → unit → project (only when the house has one under
  way) → amount → category → how it was paid → whose money → review. Every answer can be changed on the review
  screen. *More details* holds the note, a transfer fee and **Repeats every month**.
- **Snap a receipt:** the big blue button under Money In and Money Out. Take a photo of a paper receipt, or
  choose a screenshot (Wise, Venmo, Cash App, a bill, an e-mail). Bair Bear (Claude) reads it and fills in the
  amount, currency, date, house, category, how it was paid and a short *What it was for* note, using only the
  sheet's own houses and categories. Only what it couldn't tell is asked, then the usual check screen shows
  everything to confirm before it's recorded. The photo is saved to Drive with the entry. If a photo can't be
  read (or there's no signal) the person enters it the usual way and the photo stays with it.
- **Undo:** after saving there are 10 seconds to undo. Nothing is sent before then.
- **Works offline:** entries wait on the phone and send themselves when there is signal. A retry never adds a
  second row.
- **My entries:** your last entries from the sheet; tap one to edit or delete it (only your own).
- **Monthly entries:** rent, fees and bills that repeat. The helper adds each one once a month on its day. They
  live on the sheet's **Monthly entries** tab (change an amount there, or set Active to No), and the app lists
  them with a *Stop repeating* button.
- **Documents and photos:** leases, bills, receipts and unit photos go to Drive, with an *Open →* link on the
  sheet's **Files** tab.
- **Projects:** start a repair project; it goes on *To-Do & Repairs* and the house's *History*, and every payment
  for it gets its own History line.
- **Reports:** money in, money out, fees and what's left, by category and by unit, for any house, project, month
  or year, and as a PDF to share or print.
- **Sounds:** classical phrases for money in, money out and milestones, a soft marimba tap (can be switched off),
  English or Spanish, calm mode, big text.

## Folders

- `app/` — the phone app (Expo, React Native, TypeScript), published as an installable web app.
  `app/public/invite.html` is the holiday invitation page.
- `worker/` — the helper (Cloudflare Worker) and its tests.

## Setting it up

Everything below uses free tiers.

### 1. Google

The helper signs in as the sheet's owner with a refresh token, so it can write to the sheet and save files to
that person's Drive.

1. In <https://console.cloud.google.com/> create a project, then enable the **Google Sheets API** and the
   **Google Drive API**.
2. *OAuth consent screen*: External, then **Publish app** (otherwise the sign-in expires every 7 days). It needs a
   home page and privacy link: use the web app's address and its `/privacy.html`.
3. *Clients → Create client → Desktop app*, and download the JSON.
4. After `npx wrangler login` (step 2):
   ```bash
   cd worker && npm install
   npm run google-auth -- path/to/client_secret.json --save
   ```
   Sign in as the sheet's owner. The keys go straight into Cloudflare. Then delete the JSON file.

If the owner changes their Google password or removes the app's access, saving stops until step 4 is run again.

### 2. The helper

```bash
cd worker
npx wrangler kv namespace create BAIR_KV      # put the id in wrangler.toml
npx wrangler secret put FAMILY_CODE           # 6 to 8 digits
npx wrangler secret put TOKEN_SECRET          # long random text, e.g. `openssl rand -hex 32`
npx wrangler secret put SHEET_ID              # the long part of the sheet's address
npx wrangler secret put FAMILY_NAMES          # the names people pick from, comma separated
npx wrangler secret put ANTHROPIC_API_KEY     # optional: lets Bair Bear read receipt photos
npx wrangler deploy
```

**Receipt reading** uses Claude (`claude-opus-5-5`). Create a key at <https://platform.claude.com/> (Settings →
API keys) and add a few dollars of credit; reading a receipt costs about 2 to 4 US cents. Each person can have
up to 60 receipts read a day. Without the key, *Snap a receipt* still saves the photo and asks the questions
as usual. The photo goes to Anthropic only to be read; under its API terms it isn't used for training. The privacy page
says so too.

Real names, the sheet id and the family code are secrets in Cloudflare only. They never go in this repository.

Sign-in safety:
- **Everyone out:** change `TOKEN_VERSION` in `wrangler.toml` and deploy (for example after changing the code).
- **One person out (lost phone):** set `SIGNED_OUT`, e.g. `Sam:2026-12-10T18:00Z`.
- Sign-ins last a year. Wrong codes are limited to 10 an hour per network and 100 a day overall; the right code
  always works on a network the family has signed in from before.

Sheet writes run one at a time (a Durable Object), so two phones saving together never collide. A daily cron
adds the monthly entries.

### 3. The app

```bash
cd app
npm ci
EXPO_PUBLIC_HELPER_URL=https://bair-bear-helper.<you>.workers.dev npm run build:web
npx wrangler deploy          # serves the app at https://bair-bear.<you>.workers.dev
```

On Windows PowerShell: `$env:EXPO_PUBLIC_HELPER_URL="https://..."` first. Phones pick up a new version the next
time the app is opened.

### 4. Inviting the family

Send each person their own invitation link, and the family code in a separate message:

```
https://bair-bear.<you>.workers.dev/invite?to=NAME&device=iphone|android|both&from=ORGANIZER
```

`to` is the greeting, `device` picks which install steps to show, `from` names who to ask for the code. Add
`&lang=es` for Spanish. On iPhone the app is added from Safari (*Share → Add to Home Screen*); on Android from
Chrome (*Install app*).

## Developing

```bash
cd worker && npm test && npm run typecheck
cd app && npm run typecheck
cd app && npm run mock-helper        # a pretend helper with sample houses, family code 1234
```

Sounds come from `app/scripts/classical-sounds.py` (public-domain melodies on the FluidR3 soundfont); the crest
from `app/scripts/crest/crest.py`. Fonts: Playfair Display and Atkinson Hyperlegible (SIL Open Font License).
