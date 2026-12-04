# AI Autofill Setup Guide

The **Analyze with AI** button in the admin project form scans your uploaded image and automatically fills in the project title, description, challenge, solution, tags, and tools using a vision AI model.

Two providers are supported. You only need **one** — Gemini is free and recommended if you're just getting started.

---

## Which provider to use?

| Provider | Model | Cost | Best for |
|---|---|---|---|
| **Google Gemini** | Gemini 4 Hydrogen | **Free** (generous quota) | Getting started, regular use |
| **OpenAI** | GPT-4o | ~$0.003/image | Highest accuracy |

If both keys are set, OpenAI is used first. If OpenAI fails or is not set, Gemini is used automatically.

---

## Option A — Google Gemini (Free)

### Step 1 — Get your API key

1. Go to **[aistudio.google.com](https://aistudio.google.com)**
2. Sign in with your Google account
3. Click **"Get API key"** in the left sidebar
4. Click **"Create API key"**
5. Select an existing Google Cloud project (or create one — it's free)
6. Copy the generated key (starts with `AIza...`)

> **Free tier:** 1,500 requests/day, 1 million tokens/minute — more than enough for portfolio use.

### Step 2 — Add to Vercel

1. Open [vercel.com](https://vercel.com) → your **backend project** → **Settings** → **Environment Variables**
2. Click **Add**:
   - **Name:** `GOOGLE_AI_KEY`
   - **Value:** `AIzaSy...` (your key)
   - **Environment:** Production ✓, Preview ✓, Development ✓
3. Click **Save**
4. Go to **Deployments** → click the three dots on the latest deployment → **Redeploy**

### Step 3 — Add to local `.env` (for local development)

Open `backend/.env` and add:

```
GOOGLE_AI_KEY=AIzaSy...
```

---

## Option B — OpenAI GPT-4o (Paid, highest quality)

### Step 1 — Get your API key

1. Go to **[platform.openai.com](https://platform.openai.com)**
2. Sign up or log in
3. Click your profile icon (top right) → **API keys**
4. Click **"+ Create new secret key"**
5. Give it a name (e.g. `smarthubz-prod`), click **Create**
6. Copy the key immediately — it is only shown once (starts with `sk-proj-...`)

> **Cost:** GPT-4o vision is billed per image. Each analysis costs roughly $0.002–0.005 USD. Add a **Usage limit** under **Settings → Limits** to cap spending (e.g. $5/month).

### Step 2 — Add billing (required for GPT-4o)

1. Go to **[platform.openai.com/account/billing](https://platform.openai.com/account/billing)**
2. Click **Add payment method** and add a card
3. Set a **monthly spending limit** to avoid surprises

### Step 3 — Add to Vercel

1. Open [vercel.com](https://vercel.com) → your **backend project** → **Settings** → **Environment Variables**
2. Click **Add**:
   - **Name:** `OPENAI_API_KEY`
   - **Value:** `sk-proj-...`
   - **Environment:** Production ✓, Preview ✓, Development ✓
3. Click **Save**
4. Redeploy the backend

### Step 4 — Add to local `.env`

```
OPENAI_API_KEY=sk-proj-...
```

---

## Using both (recommended for reliability)

Set both keys. OpenAI runs first for best quality; if it fails for any reason Gemini kicks in automatically — you always get a result.

```
# backend/.env
GOOGLE_AI_KEY=AIzaSy...
OPENAI_API_KEY=sk-proj-...
```

---

## How to use the Analyze button

1. Go to **Admin → Projects → Add Project** (or click the edit pencil on any existing project)
2. Click **"Select images"** and choose your project screenshot or design
3. The purple **✨ Analyze with AI** button appears below your image previews
4. Click it — the AI scans the first image and fills in all text fields within a few seconds
5. The success banner shows which provider was used (e.g. "Fields filled by Gemini")
6. Review and edit any field — the AI suggestions are a starting point, not final copy
7. Fill in Client, Year, and Project ID manually (the AI doesn't know those)
8. Click **Create Project** — images upload directly to Cloudinary

---

## Troubleshooting

| Error | Fix |
|---|---|
| "AI analysis not configured" | No key is set. Add `GOOGLE_AI_KEY` or `OPENAI_API_KEY` to Vercel env vars and redeploy. |
| "AI analysis failed: 429" | Rate limit hit. Wait a minute and try again, or switch to the other provider. |
| "AI analysis failed: 401" | Invalid or expired key. Regenerate the key and update the env var. |
| Fields fill with generic text | The image may be too abstract. Try a clearer screenshot or mockup. |
| Button not appearing | Select at least one image first — the button only shows when images are staged. |
