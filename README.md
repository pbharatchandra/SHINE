# SHINE — Full-Stack Fashion E-Commerce

SHINE is organized into two standalone workspaces so the frontend, Django backend, and PostgreSQL database can be developed and deployed independently (for example, as separate Render services).

## Project Structure

- **`frontend/`** — Standalone React (JSX) + Vite + Tailwind CSS v4 storefront and Seller Portal. Includes its own `package.json`, `vite.config.ts`, local fashion photography, transparent SHINE logo (`frontend/public/assets/shine-logo.png`), and animated loading GIF (`frontend/public/assets/shine-loader.gif`).
- **`backend/`** — Standalone Django REST Framework + PostgreSQL backend (with Razorpay Test Mode, Django Admin, and Render deployment support). Also contains `backend/preview-server/` (the Node/Express live preview API bridge and Gemini proxy used by the interactive preview environment).
- **Root files** — `.gitignore`, `render.yaml`, `README.md`, `.env.example`, and the minimal root preview launcher (`package.json`, `tsconfig.json`, `metadata.json`).

## Local Development

### 1. Django Backend + PostgreSQL (`backend/`)

Follow `backend/POSTGRES_SETUP_GUIDE.md` to create your local PostgreSQL database, then:

```bash
cd backend
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env      # Fill in DB_*, Razorpay, and Gemini keys
python manage.py makemigrations store
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 8000
```

- Django API: `http://127.0.0.1:8000/api/`
- Django Admin: `http://127.0.0.1:8000/admin/`

PostgreSQL starts empty — add categories, brands, products, coupons, and seller profiles manually via Django Admin, the Seller Portal, or `python manage.py shell`.

### 2. React Frontend (`frontend/`)

```bash
cd frontend
npm install
cp .env.example .env      # Leave VITE_API_URL blank to use the local /api proxy
npm run dev
```

- Storefront: `http://localhost:3000` (proxies `/api` and `/uploads` to Django on port `8000`)

## Deploying Separately on Render

You can import `render.yaml` as a Render Blueprint, or create three services manually:

1. **PostgreSQL Database (`shine-db`)**
   - Create a Render PostgreSQL instance and copy its **Internal Database URL**.
2. **Django Web Service (`shine-backend`)**
   - **Root Directory:** `backend`
   - **Build Command:** `./build.sh`
   - **Start Command:** `gunicorn shine_backend.wsgi:application`
   - **Environment Variables:** `DATABASE_URL`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=False`, `FRONTEND_URL` (your deployed frontend URL), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `GEMINI_API_KEY`.
3. **Static Site (`shine-frontend`)**
   - **Root Directory:** `frontend`
   - **Build Command:** `npm install && npm run build`
   - **Publish Directory:** `dist`
   - **Rewrite Rule:** `/*` → `/index.html`
   - **Environment Variable:** `VITE_API_URL` (your deployed `shine-backend` URL, e.g. `https://shine-backend.onrender.com`).

## Authentication

- **Managed by Django + PostgreSQL (no Firebase, no mobile OTP).**
- **Customer Registration & Login:** Email + password via `/api/auth/register/` and `/api/auth/login/` (passwords hashed with Django's built-in salted password hashers). Mobile number is an optional delivery field only.
- **Seller Accounts:** Created and managed directly in **Django Admin** (`/admin/` → **Customer profiles** → **Add**, choose **Role = Seller**, and set a password). Seller login uses email + password at `/api/auth/login/` with `role: "seller"`.
