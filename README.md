# VoiceWallet

VoiceWallet is an expense diary for India. Say what you spent, and it writes it down. Later, upload your bank statement to find the expenses you forgot.

It was built for a hackathon. Inside the app, it's called **SpendSay**.

**Live app:** https://voice-wallet-peach.vercel.app/

## How it works

1. **Speak:** say something like "I spent 120 on auto and 80 on chai".
2. **Check:** review the entries and save them. Nothing is saved until you do.
3. **Upload:** add your bank statement as a CSV file.
4. **Catch up:** see the payments missing from your diary, then add or ignore them.

It understands English, Telugu, Hindi and mixed speech.

## Built with

| Part | Tool |
| --- | --- |
| Frontend | React, TypeScript, Vite (installable on phones) |
| Backend | Node.js, Express |
| Database | SQLite |
| Speech to text | Sarvam Saaras v3 |
| Reading expenses from text | Sarvam-105B |

## Run it

You need **Node.js 24 or newer**.

```bash
npm install
cp .env.example .env    # Windows: copy .env.example .env
# Add your SARVAM_API_KEY to .env
npm run build
npm start
```

Then open http://127.0.0.1:8787.

For development, run `npm run dev` and open http://127.0.0.1:5173.

**No API key?** You can still type expenses. Voice input needs a key from https://dashboard.sarvam.ai.

## Try the demo

1. Sign up with any name, email and a password of 8 or more characters.
2. Tap the mic and say "I spent 120 on auto and 80 on chai". Then tap **Stop & read**. (Or tap **Type instead**.)
3. Check the two entries and save them.
4. Go to **Missed → Upload statement** and choose `sample-statement.csv`.
5. Tap **Find my missed expenses**.

You should see three missed payments: Jio recharge (₹239), Cafe Coffee Day (₹150) and Big Bazaar (₹640).

## How matching works

- Only money going out is checked. Credits and refunds are skipped.
- Same amount on the same day: matched automatically.
- Same amount one day apart: the app asks you to confirm.
- Uploading the same file twice does not create duplicates.

## Privacy and security

- Your voice recording is never saved by the app.
- Only the last four digits of your account number are kept.
- Full CSV files are not stored.
- Passwords are stored in scrambled (hashed) form.
- The API key stays on the server.
- You can delete your account and all its data from **Profile**.

## Tests

```bash
npm test
```

## Folders

```
server/    backend code
src/       frontend code
public/    app icons and install files
tests/     tests
data/      database (created when you run the app)
```

## Current limits

- Live Sarvam calls have **not been tested yet**.
- Microphone recording has not been tested in a real browser with mic access.
- Without an API key, typed input uses a simple parser that is less accurate.
- The app's screens are in English only.
- It does not connect to banks. You upload the statement yourself.
