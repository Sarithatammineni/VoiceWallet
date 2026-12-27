
# VoiceWallet — voice expense diary

SpendSay is a mobile-first, installable expense diary for India. You say what you spent,
check what it heard, and save it. Then you upload a bank statement CSV: SpendSay matches
the debits already in your diary and flags only the ones you forgot to record.

Built for the hackathon brief as **VoiceWallet**, branded **SpendSay** in the app.

- **Frontend:** React 19 + Vite + TypeScript, installable PWA (360–430 px first)
- **Backend:** Node.js + Express 5
- **Database:** SQLite through Node's built-in `node:sqlite` (no native build step)
- **Speech-to-text:** Sarvam Saaras v3 (`saaras:v3`, codemix mode)
- **Extraction:** Sarvam-105B (`sarvam-105b`)
- **Keys:** stay on the server in `.env`, never sent to the browser

---

## Quick start

Requirements: **Node.js 24+** (developed on Node 24.11) and npm. Python with Pillow is
optional and only needed to regenerate the PWA icons.

```bash
npm install
cp .env.example .env        # on Windows: copy .env.example .env
# Open .env and add SARVAM_API_KEY for real voice + model extraction.
npm run build               # typecheck + production bundle
npm start                   # http://127.0.0.1:8787
```

Open **http://127.0.0.1:8787** in a mobile-sized browser window (390 × 844 is a good fit).

> Typed expenses work without a Sarvam key: a small built-in parser reads them and the
> Confirm screen says so. Real voice recording and uploads need `SARVAM_API_KEY`.

### Development mode

```bash
npm run dev
```

This starts Express on `127.0.0.1:8787` (with `--watch`) and Vite on `127.0.0.1:5173`
with `/api` proxied. Open http://127.0.0.1:5173. The service worker is registered only
in the production build.

### Environment variables (`.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Express port |
| `DATABASE_PATH` | `./data/spendsay.db` | SQLite file (created automatically) |
| `SARVAM_API_KEY` | empty | Server-only Sarvam key from https://dashboard.sarvam.ai |
| `SARVAM_API_URL` | `https://api.sarvam.ai` | Sarvam base URL |
| `SARVAM_STT_MODEL` | `saaras:v3` | Speech-to-text model |
| `SARVAM_STT_MODE` | `codemix` | Saaras mode (handles English/Telugu/Hindi mixed speech) |
| `SARVAM_CHAT_MODEL` | `sarvam-105b` | Extraction model |
| `SARVAM_FALLBACK` | `true` | Set to `false` to disable the built-in parser when Sarvam fails |
| `COOKIE_SECURE` | `false` | Set to `true` when served over HTTPS |

`.env` is git-ignored. Never put `SARVAM_API_KEY` in frontend code or commit it.

---

## The “done when” demo

1. Sign up (any name, email and a password of 8+ characters).
2. On Home, tap the orange mic button.
3. Say **“I spent 120 on auto and 80 on chai”** (allow microphone access), then tap
   **Stop & read**. With no Sarvam key, or if the mic is blocked, tap **Type instead** and
   type the same sentence.
4. Confirm shows two entries: **Auto · Transport · ₹120** and **Chai · Food · ₹80**, both
   dated today (Asia/Kolkata). Check them and tap **Save 2 entries**.
5. Go to **Missed → Upload statement**. Choose `sample-statement.csv` from the project
   root (or download it with the **Sample CSV** link). The mapping is guessed
   automatically; check it and tap **Find my missed expenses**.
6. Expected result:
   - **5 debits added**, **2 linked to your diary**, **0 already seen**, **2 credits skipped**
   - Account shown only as `•••• 4321`
   - Missed lists exactly **three** debits:
     - `UPI/JIO RECHARGE` — **₹239**
     - `CARD/CAFE COFFEE DAY` — **₹150**
     - `UPI/BIG BAZAAR` — **₹640**
   - Uploading the same file again reports **already imported, 0 added, 5 duplicates**.
7. On Missed you can **Add** a debit (opens Confirm pre-filled with the masked bank
   details), record a **Voice note** for it, or **Ignore** it.

### About the sample CSV

The sample uses the tokens `TODAY` and `YESTERDAY` instead of fixed dates, so it always
lines up with entries you make during the demo. The importer resolves them with the
current Asia/Kolkata date. Normal statement dates are also supported: `YYYY-MM-DD`,
`DD/MM/YYYY`, `DD-MM-YYYY`, `DD-MM-YY`, `DD Mon YYYY`, `DD Mon YY`, `Mon DD, YYYY`, etc.
Column detection handles common words such as Withdrawal/Debit, Deposit/Credit,
Narration/Particulars/Description, and single Amount columns with a Dr/Cr type column.

---

## Screens

| Screen | Route | What it does |
| --- | --- | --- |
| Onboarding | `/welcome` | Three slides (Speak, Confirm, Catch missed), language choice (English / తెలుగు / हिंदी), sign up / log in |
| Home | `/` | Today's total, month total, missed-expense alert, large organic mic button, recent entries |
| Voice recording | `/record` | Listening animation, 0:30 timer, live transcript preview, stop, cancel, “Type instead” |
| Confirm | `/confirm` | Editable amount, category, merchant, date, payment method (Cash / UPI / Card); add more; remove; save all |
| Diary | `/diary` | Grouped by day, search, category and date filters, swipe left for Edit / Delete (also a “…” button) |
| Upload statement | `/upload` | CSV preview with masked accounts, column mapping, progress, result summary, row errors |
| Missed | `/missed` | Unmatched debits and uncertain matches, Add / Voice note / Ignore, confirm or reject uncertain pairs, statement history |
| Insights | `/insights` | Monthly total, category donut + legend, top spends, budget progress, month switcher |
| Profile | `/profile` | Speaking language, monthly budget, category add/rename/delete, CSV export, logout, delete account and data |

Bottom navigation: Home, Diary, Missed, Insights, Profile. The Missed tab shows a count
badge for debits that still need a decision.

### Design tokens

Warm paper diary: background `#F6EEDC`, ink `#3A1F4D`, mic `#FF6B3D` (label text `#3A1F4D`),
confirmed entries `#C5DD8B`, voice transcript `#0E7C7B` with white text, forgotten
expenses `#E7A6D9`. Fonts are Fraunces (display) and DM Sans (body), bundled locally via
`@fontsource` so the app works offline for the shell. PWA icons are generated by
`scripts/make_icons.py` (`npm run icons`).

---

## Voice agent rules

- **Languages:** English, Telugu, Hindi and mixed speech. Saaras v3 is called in
  `codemix` mode with `language_code=unknown`, so one clip can freely mix languages.
- **Several expenses per sentence:** returned as an array of strict entries:
  `[{amount, category, merchant, date, payment_method, confidence}]`.
- **Dates:** “today”/“yesterday” are resolved with the Asia/Kolkata calendar date. When
  adding from a bank debit, the debit date is sent as the default date for relative words.
- **Missing amount:** never guessed. The entry keeps `amount: null`, and the server returns
  one short follow-up question (`follow_up`) in the chosen language. Confirm shows that
  question, asks for the amount, and only then lets the entry continue.
- **No silent saves:** extraction writes a draft only to `sessionStorage`. Entries are
  created only when the user taps Save on Confirm.
- **30-second clips:** the recorder stops itself at 30 seconds and warns after 25.

### How the model is called

1. **Speech-to-text** — `POST https://api.sarvam.ai/speech-to-text` (multipart):
   `file`, `model=saaras:v3`, `mode=codemix`, `language_code=unknown`. The response
   `transcript` is used. Audio is kept in memory only, never written to disk or the DB.
2. **Extraction** — `POST https://api.sarvam.ai/v2/chat/completions` with
   `model=sarvam-105b`, `response_format: {type: "json_object"}`, `reasoning_effort: null`,
   `temperature: 0.1`, and `api-subscription-key` header. The model returns
   `{expenses: [...], follow_up: "..."}`, which the server validates and normalises into
   the strict six-field entries. Category names are resolved to the user's own categories.
3. **Built-in parser (fallback)** — a conservative rule-based parser in
   `server/local-parser.js` handles typed text when no key is configured (`mode: "local"`)
   or when the Sarvam text call fails and `SARVAM_FALLBACK` is not `false`
   (`mode: "local-fallback"`). The UI always shows a notice when this happens. It is
   conservative about amounts, understands `₹`, `Rs`, `1.5k`, `today`/`yesterday`/
   `day before yesterday`, cash/UPI/card words, common English/Hindi/Telugu keywords, and
   still asks for missing amounts. It does not match the quality of Sarvam-105B on free-form
   mixed-language speech. Voice uploads always require the Sarvam key.

> The Sarvam endpoints above were checked against the current Sarvam docs in December 2026
> (`server/sarvam.js` holds the exact request code). Real calls were **not** exercised here
> because no API key was available in the build environment.

---

## Matching rules

- Only **debits** are imported. Credits and refunds are counted as skipped and never matched.
- A match needs an **equal amount** and dates **within one day**.
- **Same-day** equal-amount debits link automatically, one-to-one, preferring the closest
  merchant-name similarity. Each entry and each transaction can be in at most one match.
- **One-day-apart** equal-amount pairs are shown as **uncertain** on Missed. The user
  confirms the match or rejects it. One entry and one debit appear in at most one
  uncertain pair at a time.
- **Rejecting** records the rejection so the pair is not suggested again; the debit stays
  on Missed as a plain unmatched item.
- **Ignore** hides a debit for good. Re-importing a statement never revives it.
- **Re-uploading** the same file is detected by a SHA-256 file hash per user. Re-uploading
  a different file with identical rows is caught by a per-user transaction fingerprint.
  Neither creates duplicates.
- Editing or deleting an entry recomputes matches: same-day equal debits link again
  automatically, while one-day-apart pairs still wait for the user.
- Adding an entry from Missed sends `matchTransactionId`; it links only if amount and date
  still satisfy the rule, otherwise the entry is saved with a visible warning.

---

## Security and privacy

- Passwords are hashed with `crypto.scrypt` (random salt, constant-time compare). Plain
  passwords are never stored or logged.
- Sessions are random 256-bit tokens stored hashed in SQLite and sent in an `HttpOnly`,
  `SameSite=Lax` cookie (30 days). Set `COOKIE_SECURE=true` behind HTTPS.
- Every query for entries, categories, transactions, statements, matches and exports is
  scoped to `req.user.id`. Another user's IDs return 404.
- Account numbers are masked to the last four digits before anything is saved or returned
  from preview/import. Full account numbers and CSV files are never stored.
- Uploaded voice audio stays in memory for one request and is never saved or logged.
- **Delete account & data** on Profile asks for the password and removes the user,
  entries, categories, statements, transactions, sessions and match history immediately
  (SQLite foreign keys with `ON DELETE CASCADE`).
- CSV export neutralises spreadsheet formula prefixes (`=`, `+`, `-`, `@`).
- API responses set `Cache-Control: no-store` and basic security headers.
- API keys exist only in server `.env` and are never included in any response.

---

## Testing

```bash
npm test
```

22 integration and unit tests using `node:test` against an in-memory SQLite database and a
real HTTP listener. They cover:

- password hashing, cookie flags, duplicate/weak signup, login/logout, auth guards
- the “120 on auto and 80 on chai” extraction and strict entry shape
- missing amounts + follow-up, Hindi and Telugu notes, 1.5k amounts
- sample CSV preview/masking, import counts, exact 3 flagged debits, re-upload duplicates,
  ignored debits, linking entries from Missed
- uncertain one-day matches, reject, confirm manual match, one-to-one limits
- CSV row errors, credits skipped, bad mapping, non-CSV and missing files
- profile/budget/categories/insights/summary/export
- cross-user isolation and full account deletion

`npm run build` runs `tsc --noEmit` and the Vite production build. `npm run icons`
regenerates `public/icons` with Pillow.

---

## Project structure

```
server/
  index.js            loads .env, opens SQLite, starts Express on 127.0.0.1
  app.js              createApp(db, {distDir, samplePath}); API routers + SPA fallback
  db.js               schema, default categories, transactions
  auth.js             scrypt hashing, sessions, cookies, requireAuth
  sarvam.js           Saaras v3 transcription + Sarvam-105B chat call
  extract.js          prompt, normalisation to strict entries, fallback logic
  local-parser.js     conservative rule-based parser (typed text fallback)
  csv.js              CSV parsing, mapping, preview, import, masking, fingerprints
  matching.js         auto-match, uncertain pairs, confirm, reject, ignore
  routes/             account.js, entries.js, statements.js, voice.js
src/
  pages/              Onboarding, Home, Record, Confirm, Diary, Missed, Upload, Insights, Profile
  components/         AppShell, BottomNav, MicButton, EntryRow, Sheet, Dialog, Art, …
  context/            AuthContext, ToastContext
  utils/              format (₹, dates), categories, draft (sessionStorage)
  styles.css          warm paper diary design system
public/
  manifest.webmanifest, sw.js, icons/
sample-statement.csv  demo statement with TODAY/YESTERDAY rows
scripts/make_icons.py icon generator
tests/                node:test integration + unit tests
data/                 SQLite database created at runtime (git-ignored)
```

### API overview

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/signup`, `/login`, `/logout`; `GET /api/auth/me` | Account and session |
| `GET/PATCH/DELETE /api/profile` | Preferences, budget, full account deletion |
| `GET/POST /api/categories`; `PATCH/DELETE /api/categories/:id` | Manage categories |
| `GET /api/summary` | Home totals, recent entries, missed counts |
| `GET/POST /api/entries`; `PATCH/DELETE /api/entries/:id` | Diary entries |
| `POST /api/voice/transcribe`; `POST /api/voice/extract` | Sarvam transcription; structured extraction |
| `POST /api/statements/preview`, `/import`; `GET /api/statements` | CSV preview/import and history |
| `GET /api/transactions/missed` | Uncertain pairs + unmatched debits |
| `POST /api/transactions/:id/ignore`, `/match`, `/reject` | Decide on a bank debit |
| `GET /api/insights?month=YYYY-MM` | Monthly totals, categories, top spends, budget |
| `GET /api/export.csv`; `GET /api/sample-statement.csv` | Diary export; sample file |
| `GET /api/health` | Health check |

Errors use `{ "error": { "code": "…", "message": "…", "problems"?: [] } }`.

---

## PWA notes

- `public/manifest.webmanifest` defines the installed name (SpendSay), theme/background
  colours, portrait orientation and icons (`any` + `maskable`).
- `public/sw.js` caches only the app shell (never `/api/`), uses network-first for
  navigation, and falls back to the cached `index.html` when offline.
- Install from Chrome/Edge (“Install app”) or Add to Home Screen. Service workers and
  microphone access need `localhost` or HTTPS.
- The recorder uses the browser `SpeechRecognition` API only for an optional live preview
  where available (labelled “Preview” in the UI); the saved draft always uses the Sarvam
  Saaras transcript from the uploaded clip.

## Known limits

- **Sarvam calls were not tested live** in this environment (no key). Transcription and
  LLM extraction are implemented against the current docs and fail with clear messages;
  typed text falls back to the built-in parser.
- **Browser microphone permission was blocked** in the automated browser profile, so the
  voice path was verified through its blocked/error state, the Type instead flow and the
  API tests (including the no-key 503 message). On a real phone or a browser with mic
  permission, recording uses `MediaRecorder` and uploads to `/api/voice/transcribe`.
- With no key, only typed text works, through the fallback parser. Its language handling is
  keyword-based and simpler than Sarvam-105B on mixed-language sentences.
- The language setting affects spoken follow-up questions and the user's stored preference;
  the UI itself stays in English (as scoped for the hackathon).
- This demo reads CSV statements you upload; it does not connect to banks or sync accounts.
=======
# VoiceWallet
Voice Wallet is an app that records your spending when you say it out loud, then checks it against your bank transactions to catch what you forgot. 

