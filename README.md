# 📘 Daily Vocab Trainer — Free Deployment Guide

Six AI-generated vocabulary words daily across Work, Health, Emotions, Business, PM Jargon & Gen Z — synced to Google Tasks.

**Stack:** React 19 + Vite · Express · PostgreSQL · Gemini 2.0 Flash · Google Tasks API

---

## 🆓 Deploy for Free on Render (Recommended)

Render is the best **truly free** option — no credit card required, no spending limits, no surprises.

**What you get free:**
- Web service: 512 MB RAM, 0.1 vCPU, auto-deploys from GitHub
- PostgreSQL: 1 GB storage (renew every 90 days — 30 seconds to extend)
- Custom domain + auto SSL included
- Spins down after 15 min inactivity, cold-starts in ~30s

### Step 1 — Push to GitHub

```bash
git init && git add . && git commit -m "init"
gh repo create daily-vocab-trainer --public --push
```

### Step 2 — Sign up at render.com

Go to [render.com](https://render.com) → sign up with GitHub. **No credit card needed.**

### Step 3 — Deploy via Blueprint (one click)

`render.yaml` creates both the web service AND the database automatically.

1. Dashboard → **New** → **Blueprint**
2. Connect your GitHub repo
3. Render shows: `vocab-db` (free Postgres) + `daily-vocab-trainer` (free web service)
4. Click **Apply**

`DATABASE_URL` is wired automatically — no manual config needed.

### Step 4 — Set environment variables

Dashboard → web service → **Environment** → add these 5 variables:

| Variable | Where to get it |
|---|---|
| `GEMINI_API_KEY` | [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) |
| `GOOGLE_CLIENT_ID` | Google Cloud Console (see Step 5) |
| `GOOGLE_CLIENT_SECRET` | Google Cloud Console |
| `APP_URL` | Your Render URL e.g. `https://daily-vocab-trainer.onrender.com` |
| `SESSION_SECRET` | Run `openssl rand -hex 32` for a random string |

### Step 5 — Set up Google OAuth

1. [console.cloud.google.com](https://console.cloud.google.com) → create/select a project
2. **APIs & Services → Library** → enable **Google Tasks API**
3. **Credentials → Create OAuth 2.0 Client ID**
   - Type: **Web application**
   - Authorized redirect URI: `https://YOUR-APP.onrender.com/auth/callback`
4. Copy Client ID + Secret into Render env vars from Step 4

### Step 6 — Trigger deploy

Dashboard → **Manual Deploy → Deploy latest commit**. App goes live in ~2 min. 🎉

---

## 💻 Local Development

```bash
npm install
cp .env.example .env
# Set DATABASE_URL to a local Postgres instance, e.g.:
# postgresql://postgres:postgres@localhost:5432/vocab

# Start local Postgres (Docker):
docker run -d -p 5432:5432 -e POSTGRES_DB=vocab -e POSTGRES_PASSWORD=postgres postgres:16-alpine

npm run dev   # starts Vite + Express together on :3000
```

---

## 🔄 Keeping Your Free Postgres Alive

Render free Postgres expires every 90 days. To renew:

Dashboard → your database → **Options → Extend Expiry**

Takes 10 seconds, no data loss. Set a calendar reminder every 85 days.

---

## 🏗 Project Structure

```
├── server.ts                  Express + PostgreSQL + OAuth + Tasks API
├── src/
│   ├── App.tsx                UI state machine (idle → load → ready → sync)
│   ├── index.css              CSS variables + global styles
│   ├── utils/gemini.ts        Gemini 2.0 Flash word generation
│   └── components/
│       ├── WordCard.tsx       3D flip card per word
│       ├── SyncPanel.tsx      Google Tasks push button
│       └── HistoryDrawer.tsx  Past sync history drawer
├── render.yaml                Free Render config (web + postgres)
├── Dockerfile                 Optional: for manual Docker deploys
└── .env.example               All env vars documented
```

---

## ❓ FAQ

**Why does the app take 30s to load sometimes?**
Render free tier sleeps after 15 min of inactivity. First request wakes it up (~30s). Once warm, instant.

**Will I get charged?**
No. Free tier has a hard cap — service suspends if you exceed monthly hours. You are never billed without manually upgrading.

**Can multiple users use the same deployment?**
Yes. Each user connects their own Google account independently.

**What if my database expires?**
Render emails you before expiry. Extend in one click — zero data loss.
