# HotelVoice AI — Grand Haven Hotel

**HotelVoice AI** is a voice-powered luxury hotel room-service operator built with **Next.js App Router**, **TypeScript**, **Tailwind CSS**, **Supabase PostgreSQL**, and **ElevenLabs Conversational AI Agents**.

Guests speak with **James** on the Guest Portal (`/`) to place room-service orders. James validates items and calculates prices against the database via `/api/orders/calculate`, asks for explicit guest confirmation, and submits confirmed orders via `/api/orders` to the live Kitchen Dashboard (`/kitchen`), which automatically polls every 3 seconds.

---

## Architecture & Key Features

- **Authoritative Database Pricing**: All prices are stored in integer cents (`price_cents`) in `public.menu_items`. The backend calculates all line totals and order totals; AI-supplied prices are never trusted.
- **Atomic & Idempotent Order Persistence**: `POST /api/orders` requires `confirmed: true`, validates room numbers and item quantities, enforces idempotency via `idempotency_key`, and persists orders + items atomically via PostgreSQL function `public.create_order_atomic`.
- **Strict Order Lifecycle**: Kitchen orders follow `pending → preparing → ready → delivered`, enforced by both the API layer (`PATCH /api/orders/[id]`) and a PostgreSQL trigger (`enforce_order_status_transition`).
- **Security**:
  - Supabase `SUPABASE_SERVICE_ROLE_KEY` is strictly server-only.
  - ElevenLabs webhook endpoints (`/api/orders/calculate` and `POST /api/orders`) require `x-elevenlabs-secret: <ELEVENLABS_WEBHOOK_SECRET>`.
  - Kitchen Dashboard (`/kitchen`, `GET /api/orders`, `PATCH /api/orders/[id]`) is protected by `ADMIN_PASSWORD`.

---

## Quick Start (Local Development)

1. **Install dependencies**:

   ```bash
   npm install
   ```

2. **Copy `.env.example` to `.env.local`**:

   ```bash
   cp .env.example .env.local
   ```

3. **Initialize Supabase Database**:
   - Open your Supabase project → **SQL Editor**.
   - Paste and run the contents of [`supabase/schema.sql`](./supabase/schema.sql).

4. **Start the development server**:
   ```bash
   npm run dev
   ```
   - Guest Page: `http://localhost:3000/`
   - Kitchen Dashboard: `http://localhost:3000/kitchen`

---

## Vercel Deployment Instructions

1. Push this repository to GitHub / GitLab / Bitbucket or run `npx vercel`.
2. In the **Vercel Dashboard → Project Settings → Environment Variables**, add:
   - `NEXT_PUBLIC_ELEVENLABS_AGENT_ID`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ELEVENLABS_WEBHOOK_SECRET`
   - `ADMIN_PASSWORD`
3. Deploy to production (`npx vercel --prod` or trigger a deployment from main).
4. Copy your production Vercel URL (e.g., `https://hotel-voice-ai.vercel.app`) and configure the two ElevenLabs webhook URLs as documented in [`ELEVENLABS_SETUP.md`](./ELEVENLABS_SETUP.md):
   - `POST https://<your-vercel-domain>/api/orders/calculate`
   - `POST https://<your-vercel-domain>/api/orders`

## Upgrade an existing installation

1. Apply [`supabase/migrations/20261111_harden_order_rpc.sql`](./supabase/migrations/20261111_harden_order_rpc.sql) in the Supabase SQL Editor. It updates the atomic function and restricts execution to `service_role`, preserving existing orders and menu customizations. Use `schema.sql` only for initial setup: its seed upsert overwrites matching menu values.
2. Ensure both ElevenLabs order tools are **server webhooks**, using **POST**, a JSON body, and `x-elevenlabs-secret` matching `ELEVENLABS_WEBHOOK_SECRET`. Calculation only quotes an order; submission requires the room number, items, `confirmed: true`, and a unique stable `idempotency_key`. Reuse that key only for retries of the same order. See [ElevenLabs setup](./ELEVENLABS_SETUP.md).
3. Configure a strong `ADMIN_PASSWORD`. There is no default or automatic staff sign-in. Rotate any credentials copied from older committed example files. Keep every existing environment-variable name; no new variable is required.
4. Deploy the app and complete a supervised voice order to verify the hosted agent's webhook configuration. Existing staff sessions must sign in again.

Kitchen sessions use signed, expiring HttpOnly cookies (`Secure` in production). Logout clears the cookie. All active orders are loaded; delivered history is limited to the latest 200 and labelled accordingly. Polling pauses while the tab is hidden and resumes when it becomes visible. Times are shown in Singapore time.

The guest page uses `/api/menu?include_unavailable=true`; the existing default menu API continues to return available items only. The official ElevenLabs widget owns microphone access, call connection state, errors, and disconnection. The surrounding page reports only actual embed loading/failure and never pretends a call is connected.

## Verification

```bash
npm run typecheck
npm test
npm run test:ui
npm run build
npm audit
```

Backend tests execute the actual TypeScript routes and Supabase client against a test transport backed by PGlite (embedded PostgreSQL). They do not load `.env.local` or call your hosted database. UI tests use fixture API responses in an isolated Chrome instance and check desktop/tablet/mobile layouts, filtering, authentication screens, order transitions, refresh failures, and automated WCAG rules. Chrome must be installed for `npm run test:ui`; the test runner starts its own development server on port 3100 when necessary. No test places a real voice order.

The compatible PostCSS override patches Next.js's older nested PostCSS dependency without a framework major upgrade. Reassess this override when upgrading Next.js.

See [the redesign and verification report](./REDESIGN_REPORT.md) for findings and deployment limitations.
