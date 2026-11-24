# Hermes Social Control Center — local MVP

A local-first Next.js dashboard that connects to your **existing Hermes Agent API**. This first milestone includes:

- Hermes health, capabilities, models, skills and toolsets overview
- A chat panel backed by `POST /v1/chat/completions`
- A server-side API proxy so the Hermes API key is never sent to the browser
- Placeholder modules for Content Studio, Publishing Calendar, Social Accounts and Media Library

Social publishing is deliberately not enabled yet. First verify that the newly selected Gemini model returns a successful response through Hermes. Then connect Postiz and platform OAuth credentials.

## Requirements

- Windows 10/11
- Node.js **20.9 or later** (`node -v`)
- npm
- Your existing Hermes Gateway running at `http://127.0.0.1:8642`
- Hermes `API_SERVER_KEY`

## 1. Configure the environment

Copy `.env.local.example` to `.env.local`, then set `HERMES_API_KEY` to the existing `API_SERVER_KEY` stored in:

`%LOCALAPPDATA%\hermes\.env`

Example `.env.local`:

```env
HERMES_API_BASE_URL=http://127.0.0.1:8642
HERMES_API_KEY=your-existing-hermes-api-server-key
HERMES_DEFAULT_MODEL=gemini-3.7-flash
```

Do not commit `.env.local` or share it. The file is gitignored.

### PowerShell: create `.env.local` without printing the key

From the extracted project folder, run the included setup script. It reads the existing API server key directly from your Hermes `.env`, writes it to the ignored `.env.local` file, and does not print the secret:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

## 2. Install and run

Keep the Hermes Gateway running in its own terminal. In a second PowerShell window, from this project folder:

```powershell
npm install
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

The dashboard binds to `127.0.0.1` and opens at `http://127.0.0.1:3000`.

Node.js 20.9 or later is required by current Next.js documentation.

## 3. Verify

- Overview should show Hermes connected, installed skills, enabled toolsets and the configured default model.
- Open **AI Assistant** and send: `Reply exactly: HERMES DASHBOARD TEST SUCCESS. Do not use tools.`
- If the configured Gemini model is overloaded or unavailable, the dashboard will display the upstream error. Check `%LOCALAPPDATA%\hermes\logs\errors.log`.

## Security model

- The browser only calls this Next.js app's `/api/hermes/*` routes.
- The Hermes bearer key is read by server-side route handlers from `.env.local`.
- The Hermes API should remain bound to `127.0.0.1`; do not expose port 8642 to the public internet.
- No social accounts or third-party OAuth tokens are stored in this MVP.

## Known scope limits in this milestone

- Chat uses the non-streaming Chat Completions route. The UI shows a working indicator while the request runs.
- Model/provider changes are made using the Hermes CLI, not from this dashboard.
- Content Studio, Calendar, Social Accounts and Media Library are UI placeholders only.
- No post is scheduled or published by this MVP.

## Roadmap

1. Confirm Gemini 3.7 Flash works through Hermes.
2. Verify a harmless Hermes agent run and approval lifecycle.
3. Install/connect Postiz locally and authenticate one test social account.
4. Integrate Postiz API/agent skill for draft, schedule and publish flows.
5. Add content/video workflows, approval queue, analytics and recurring campaigns.
