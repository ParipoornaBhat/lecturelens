# LectureLens Production Deployment Guide

This guide covers production deployment topologies for LectureLens SaaS.

---

## Architecture Overview

LectureLens consists of:
1. **Next.js Web Application** (App Router, Server Actions, Route Handlers).
2. **Background Worker** (Node 22, ffmpeg, Whisper, durable Postgres queue / Redis BullMQ).
3. **Database** (PostgreSQL 17 + Drizzle ORM).
4. **Object Storage** (Cloudflare R2, AWS S3, or MinIO).

---

## Strategy A: Recommended Hybrid Setup (Vercel Web + VPS Worker & Postgres + R2)

This architecture provides the lowest operating costs with zero egress fees and serverless scalability for web traffic, while keeping heavy media processing (ffmpeg, Whisper) on an inexpensive Linux VPS.

```
┌─────────────────────────────────┐
│     Next.js Web on Vercel       │ ───► Cloudflare R2 (Audio / Slides / Exports)
└─────────────────────────────────┘
        │ DATABASE_URL
        ▼
┌─────────────────────────────────────────────────────────────┐
│                       Linux VPS                             │
│  ┌─────────────────────────┐   ┌─────────────────────────┐  │
│  │   PostgreSQL 17 Server  │   │  Worker (Node + ffmpeg) │  │
│  └─────────────────────────┘   └─────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### 1. VPS Provisioning (Ubuntu 24.04 LTS / Debian 12)
Recommended minimum specs: 4 vCPU, 8 GB RAM, 100 GB NVMe SSD (e.g. Hetzner, DigitalOcean, or OVH).

1. Install Docker & Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
2. Clone repository on the VPS:
   ```bash
   git clone https://github.com/your-org/lecturelens.git /opt/lecturelens
   cd /opt/lecturelens
   ```
3. Create `/opt/lecturelens/.env.production` with your secure production values:
   ```bash
   POSTGRES_USER=lecturelens_admin
   POSTGRES_PASSWORD=super_secret_db_password_64char
   POSTGRES_DB=lecturelens_prod
   POSTGRES_PORT=5432

   DATABASE_URL=postgres://lecturelens_admin:super_secret_db_password_64char@postgres:5432/lecturelens_prod
   STORAGE_DRIVER=s3
   OBJECT_STORAGE_ENDPOINT=https://<account_id>.r2.cloudflarestorage.com
   OBJECT_STORAGE_REGION=auto
   OBJECT_STORAGE_BUCKET=lecturelens-production
   OBJECT_STORAGE_ACCESS_KEY=<R2_KEY>
   OBJECT_STORAGE_SECRET_KEY=<R2_SECRET>
   OBJECT_STORAGE_FORCE_PATH_STYLE=false

   # AI Provider API Keys
   GROQ_API_KEY=gsk_...
   GEMINI_API_KEY=AIzaSy...
   OPENROUTER_API_KEY=sk-or-v1-...

   # Mail provider
   MAIL_PROVIDER=resend
   RESEND_API_KEY=re_...
   MAIL_FROM="LectureLens <notifications@your-college.edu>"
   ```
4. Start Postgres and Worker:
   ```bash
   docker compose -f docker-compose.vps.yml up -d --build
   ```
5. Apply database migrations:
   ```bash
   docker compose -f docker-compose.vps.yml exec worker pnpm --filter @lecturelens/db db:migrate
   ```

### 2. Vercel Web Deployment
1. Import repository into [Vercel Dashboard](https://vercel.com).
2. Set Root Directory to `apps/web`.
3. Add Environment Variables:
   - `DATABASE_URL`: `postgres://lecturelens_admin:super_secret_db_password_64char@<vps_ip>:5432/lecturelens_prod` (or via private Wireguard/Tailscale tunnel)
   - `AUTH_SECRET`: generate with `node -e "console.log(crypto.randomBytes(48).toString('base64url'))"`
   - `APP_URL`: `https://app.your-college.edu`
   - `STORAGE_DRIVER`: `s3`
   - `OBJECT_STORAGE_*`: (matching R2 configuration)
   - `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET`
   - `RAZORPAY_WEBHOOK_SECRET`
4. Deploy.

---

## Strategy B: All-in-One VPS Setup (Single Docker Host)

Ideal for private college infrastructure, on-premise servers, or single-node deployments.

1. Configure root `.env` from `.env.example`.
2. Start all services including the web server:
   ```bash
   docker compose --profile web up -d --build
   ```
3. Run migrations and seed:
   ```bash
   docker compose exec worker pnpm --filter @lecturelens/db db:migrate
   docker compose exec worker pnpm --filter @lecturelens/db db:seed
   ```
4. Configure Caddy or Nginx reverse proxy with automated Let's Encrypt SSL:
   ```caddyfile
   app.your-college.edu {
       reverse_proxy 127.0.0.1:3000
   }
   ```
