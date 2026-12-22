# Deploying SHINE on AWS

This guide covers deploying **SHINE** (`frontend/` React + Vite SPA, `backend/` Django 5 + DRF API, and PostgreSQL) on AWS while keeping **Cloudinary** for media uploads.

> Do **not** deploy `backend/preview-server/` — it is only for the local AI Studio preview.

---

## 1. Recommended Architecture

| Layer | Option A — Lowest Cost / Full Control | Option B — Managed (Less Ops) |
| --- | --- | --- |
| **Frontend (`frontend/`)** | **Amazon S3** (private bucket) + **CloudFront** | **AWS Amplify Hosting** |
| **Backend (`backend/`)** | **EC2** (Ubuntu) running **Nginx + Gunicorn** | **AWS App Runner** or **ECS Fargate** (using `backend/Dockerfile`) |
| **Database** | **Amazon RDS for PostgreSQL** (16/15, private subnet) | **Amazon RDS for PostgreSQL** (same VPC connector) |
| **Media (Images & Hover Videos)** | **Cloudinary** (existing integration) | **Cloudinary** (existing integration) |
| **TLS / Domain** | **ACM** (CloudFront) + **Let's Encrypt** (EC2 Nginx) or **ALB** | **ACM** / App Runner managed TLS |

### Best Setup for Auth Cookies (Strongly Recommended)
Route both frontend and backend through **one CloudFront distribution**:
- Default behavior (`/*`) → S3 bucket (React SPA)
- Additional behavior (`/api/*` and `/admin/*`) → Backend origin (`api.yourdomain.com` or ALB)

With same-domain routing, leave `VITE_API_URL` **empty** when building `frontend/`. All auth cookies (`shine_access`, `shine_refresh`) become **first-party**, avoiding Safari/browser third-party cookie restrictions.

If you host them on separate subdomains (`https://yourdomain.com` and `https://api.yourdomain.com`), set `VITE_API_URL=https://api.yourdomain.com` and `FRONTEND_URL=https://yourdomain.com`. Both must use **HTTPS** so `HttpOnly; Secure; SameSite=None` cookies are accepted.

---

## 2. Amazon RDS for PostgreSQL

1. Create an **RDS PostgreSQL** instance (`db.t4g.micro` is fine to start) in the same region as your backend (e.g., `ap-south-1` Mumbai).
2. Set **Public access: No** and attach a Security Group allowing inbound TCP **5432** **only** from your backend Security Group (EC2 / App Runner VPC connector / ECS).
3. Create database `shine_db` and a dedicated app user (or note the RDS master credentials).
4. SSL is enabled automatically in `backend/shine_backend/settings.py` when `DJANGO_DEBUG=False` (`DB_SSL_REQUIRE=true`).

---

## 3. Environment Variables

Set these in **AWS Systems Manager Parameter Store / Secrets Manager** (or App Runner env vars / `/etc/shine/backend.env` with `chmod 600` on EC2). Never commit `.env` files to Git.

### Backend (`backend/`)

| Variable | Value / Notes |
| --- | --- |
| `DJANGO_DEBUG` | `False` (required in production) |
| `DJANGO_SECRET_KEY` | Strong random value (`python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"`). Required when `DJANGO_DEBUG=False`. |
| `SESSION_SECRET` | Optional separate signing secret for `shine_access`/`shine_refresh` tokens (defaults to `DJANGO_SECRET_KEY`). |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated hostnames, e.g. `api.yourdomain.com,yourdomain.com` |
| `FRONTEND_URL` | Comma-separated exact HTTPS origins, e.g. `https://yourdomain.com,https://www.yourdomain.com` |
| `DATABASE_URL` | `postgresql://<user>:<password>@<rds-endpoint>:5432/shine_db` — **or** use `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` |
| `DB_SSL_REQUIRE` | `true` (default when `DJANGO_DEBUG=False`) |
| `DB_CONN_MAX_AGE` | `600` (default) |
| `DJANGO_SECURE_SSL_REDIRECT` | Leave `False` behind ALB / App Runner / Nginx (redirect HTTP → HTTPS at the load balancer/CDN so health checks succeed) |
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Your Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Your Cloudinary API secret |
| `RAZORPAY_KEY_ID` | Razorpay live or test key ID |
| `RAZORPAY_KEY_SECRET` | Razorpay live or test key secret |
| `GEMINI_API_KEY` | Optional (for `/api/chat/` assistant endpoint) |

### Frontend (`frontend/` — build-time only)

| Variable | Value / Notes |
| --- | --- |
| `VITE_API_URL` | Leave empty if CloudFront proxies `/api/*` on the same domain; otherwise set `https://api.yourdomain.com` (no trailing slash, no `/api`). |

---

## 4. Deploy the Backend

### Option A: EC2 (Ubuntu 22.04/24.04) + Gunicorn + Nginx

1. Install system dependencies:
   ```bash
   sudo apt update && sudo apt install -y python3-venv python3-pip nginx certbot python3-certbot-nginx
   ```
2. Clone the repo to `/opt/shine`, set up the venv, and install packages:
   ```bash
   cd /opt/shine/backend
   python3 -m venv venv
   source venv/bin/activate
   pip install --upgrade pip && pip install -r requirements.txt
   ```
3. Create `/etc/shine/backend.env` (`sudo chmod 600 /etc/shine/backend.env`) with all backend variables from Section 3.
4. Run migrations, static collection, and create your Django Admin superuser:
   ```bash
   set -a && source /etc/shine/backend.env && set +a
   python manage.py makemigrations
   python manage.py migrate
   python manage.py collectstatic --noinput
   python manage.py createsuperuser
   ```
   > **Important:** Make sure the `accounts` migration for `RevokedToken` and `CustomerProfile.tokens_valid_after` is generated/committed and applied before starting Gunicorn.
5. Create `/etc/systemd/system/shine-backend.service`:
   ```ini
   [Unit]
   Description=SHINE Django Gunicorn Service
   After=network.target

   [Service]
   User=ubuntu
   Group=www-data
   WorkingDirectory=/opt/shine/backend
   EnvironmentFile=/etc/shine/backend.env
   ExecStart=/opt/shine/backend/venv/bin/gunicorn shine_backend.wsgi:application \
     --bind 127.0.0.1:8000 \
     --workers 3 \
     --threads 2 \
     --timeout 120
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   ```
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now shine-backend
   ```
6. Configure Nginx (`/etc/nginx/sites-available/shine`):
   ```nginx
   server {
       listen 80;
       server_name api.yourdomain.com;

       # Matches Django DATA_UPLOAD_MAX_MEMORY_SIZE (15 MB) for hover preview videos/GIFs
       client_max_body_size 15M;

       location / {
           proxy_pass http://127.0.0.1:8000;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_read_timeout 120s;
       }
   }
   ```
   ```bash
   sudo ln -s /etc/nginx/sites-available/shine /etc/nginx/sites-enabled/shine
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d api.yourdomain.com
   ```
   In your EC2 Security Group, allow inbound **80** and **443** (from CloudFront/ALB or public), and **22** only from your IP. Keep port **8000** closed externally.

### Option B: AWS App Runner / ECS Fargate (Docker)

1. Build and push `backend/Dockerfile` to **Amazon ECR**:
   ```bash
   cd backend
   aws ecr create-repository --repository-name shine-backend --region ap-south-1
   aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.ap-south-1.amazonaws.com
   docker build -t shine-backend .
   docker tag shine-backend:latest <account-id>.dkr.ecr.ap-south-1.amazonaws.com/shine-backend:latest
   docker push <account-id>.dkr.ecr.ap-south-1.amazonaws.com/shine-backend:latest
   ```
2. Create an **App Runner** service (or ECS Fargate service behind ALB) pointing to that ECR image:
   - Port: `8000`
   - Health check path: `/api/health/` (returns `200 {"status": "ok"}` when RDS is reachable, `503` otherwise)
   - Attach a **VPC Connector** so it can reach RDS PostgreSQL
   - Add all backend environment variables from Section 3
3. Run migrations **once per release** from a secure admin shell / one-off ECS task (avoid running `migrate` concurrently in every replica's startup command):
   ```bash
   python manage.py migrate
   python manage.py createsuperuser
   ```
   For ECS behind ALB, ensure the ALB target group health check passes a `Host` header included in `DJANGO_ALLOWED_HOSTS` (or add the VPC/internal hostname) and allow the ALB to handle HTTP → HTTPS redirection.

---

## 5. Deploy the Frontend

### Build Locally or in CI
```bash
cd frontend
npm ci
# Omit VITE_API_URL if CloudFront proxies /api/* on the same domain:
VITE_API_URL=https://api.yourdomain.com npm run build
```
Output is generated in `frontend/dist/`.

### Option A: S3 + CloudFront
1. Create a private **S3 bucket** (Block all public access **ON**).
2. Upload the build output:
   ```bash
   aws s3 sync frontend/dist/ s3://<your-bucket-name>/ --delete
   ```
3. Create a **CloudFront distribution** with your S3 bucket as origin using **Origin Access Control (OAC)** and set **Default root object** to `index.html`.
4. **Required for clean URL routing** (`/product/<id>`, `/account/<tab>`, `/seller/<tab>`):
   In CloudFront → **Error pages**, add two custom error responses:
   - HTTP `403` → Response page `/index.html`, HTTP Response code `200`
   - HTTP `404` → Response page `/index.html`, HTTP Response code `200`
   *(If you proxy `/api/*` through the same CloudFront distribution, attach `/api/*` with caching disabled — policy `CachingDisabled` — and origin request policy `AllViewerExceptHostHeader` or forward `Cookie`, `Authorization`, `Origin`, `X-Requested-With`, and `X-Forwarded-Proto`.)*
5. Attach your **ACM certificate** (created in `us-east-1` for CloudFront) and point your domain in **Route 53**.

### Option B: AWS Amplify Hosting
1. Connect your Git repository and set the app root directory to `frontend`.
2. Build command: `npm ci && npm run build`, output directory: `dist`.
3. Add `VITE_API_URL` in Amplify Environment Variables.
4. Add a **Rewrite rule** (`200 Rewrite`) for SPA routing:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|webp|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target: `/index.html`

---

## 6. Post-Deploy Checklist

- [ ] `https://api.yourdomain.com/api/health/` returns `{"status": "ok"}`
- [ ] `DJANGO_DEBUG=False` and Django Admin works at `/admin/` over HTTPS
- [ ] Create at least one **Seller** account in Django Admin (**Accounts & Profiles → Customer profiles → Role: Seller**)
- [ ] Test **Customer Login → Logout → Seller Login** and hard refresh on `/product/<id>`, `/account/orders`, and `/seller/profile`
- [ ] Test uploading a product image and hover preview video (verifies Cloudinary credentials and Nginx `client_max_body_size 15M`)
- [ ] Confirm RDS port `5432` and Gunicorn port `8000` are **not** exposed publicly
- [ ] Rotate any test keys before switching Razorpay to Live Mode
- [ ] Schedule automated RDS snapshots (7-day retention recommended)
