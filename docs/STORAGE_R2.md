# Cloudflare R2 Object Storage Guide

LectureLens supports any S3-compatible object storage provider. In production, **Cloudflare R2** is the recommended driver because:
- **Zero egress bandwidth fees**: Streaming audio and loading board/slide assets incurs $0 in egress fees.
- **High performance & low latency**: Global Anycast edge network with automatic region placement.
- **S3 API Compatibility**: Works seamlessly with `@aws-sdk/client-s3` via `STORAGE_DRIVER=s3`.

---

## 1. Environment Configuration

Add the following variables to your root `.env` (or `.env.production` on VPS and Vercel):

```bash
# ── Object Storage (Cloudflare R2) ───────────────────────────────────────────
STORAGE_DRIVER=s3

# Endpoint format: https://<account_id>.r2.cloudflarestorage.com
OBJECT_STORAGE_ENDPOINT=https://a1b2c3d4e5f6g7h8i9j0.r2.cloudflarestorage.com

# Cloudflare R2 requires region set to "auto"
OBJECT_STORAGE_REGION=auto

# Name of your R2 bucket
OBJECT_STORAGE_BUCKET=lecturelens-production

# R2 API Token credentials
OBJECT_STORAGE_ACCESS_KEY=your_r2_access_key_id
OBJECT_STORAGE_SECRET_KEY=your_r2_secret_access_key

# Cloudflare R2 uses virtual-hosted style (false) or path-style (true works with endpoint)
OBJECT_STORAGE_FORCE_PATH_STYLE=false
```

---

## 2. Cloudflare Dashboard Setup

### Step 2.1: Create an R2 Bucket
1. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. In the left navigation, select **R2 Object Storage**.
3. Click **Create bucket**.
4. Enter bucket name: `lecturelens-production` (or your preferred name).
5. Set Location to **Automatic** (or select your college's nearest region, e.g. APAC / WEUR / ENAM).
6. Click **Create Bucket**.

### Step 2.2: Generate R2 API Tokens
1. On the R2 Overview page, click **Manage R2 API Tokens** in the right sidebar.
2. Click **Create API token**.
3. Set Token name: `lecturelens-app-token`.
4. Permissions: Select **Object Read & Write**.
5. Specify bucket: Apply to specific bucket (`lecturelens-production`) or all buckets.
6. TTL: Choose **Forever** (or set a rotation policy).
7. Click **Create API Token**.
8. Save the displayed credentials securely:
   - **Access Key ID** → `OBJECT_STORAGE_ACCESS_KEY`
   - **Secret Access Key** → `OBJECT_STORAGE_SECRET_KEY`
   - **Endpoint** (under jurisdiction/account) → `OBJECT_STORAGE_ENDPOINT`

### Step 2.3: Configure CORS Policy
To allow faculty audio recording chunk uploads and browser PDF viewing directly from R2, configure CORS on the bucket:

1. In your bucket settings, go to the **Settings** tab.
2. Scroll down to **CORS Policy** and click **Add CORS policy**.
3. Paste the following JSON (replace `https://your-college.lecturelens.dev` with your actual domain):

```json
[
  {
    "AllowedOrigins": [
      "https://*.lecturelens.dev",
      "https://*.vercel.app",
      "http://localhost:3000"
    ],
    "AllowedMethods": [
      "GET",
      "HEAD",
      "PUT",
      "POST"
    ],
    "AllowedHeaders": [
      "*"
    ],
    "ExposeHeaders": [
      "ETag",
      "Content-Type",
      "Content-Length"
    ],
    "MaxAgeSeconds": 3600
  }
]
```
4. Click **Save**.

---

## 3. Custom Domain & Public Delivery (Optional)

For optimal asset caching and custom college branding:
1. In bucket settings, under **Public Access**, click **Connect Domain**.
2. Enter your subdomain, e.g. `media.lecturelens.your-college.edu`.
3. Cloudflare will automatically route DNS and manage SSL.

---

## 4. Testing & Verification

Verify your R2 configuration by running the media upload check:
```bash
pnpm test tests/integration/files.test.ts
```
Or start the dev server with `STORAGE_DRIVER=s3` and upload a slide deck or physical board photo at `/faculty/lectures/new`.
