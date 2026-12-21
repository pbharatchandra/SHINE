# SHINE — React + Django + PostgreSQL Setup Guide

Run the app locally with **React (Vite)** talking directly to **Django REST Framework + PostgreSQL** (no Express needed).

## Step 1: Create the PostgreSQL Database

Open **psql** (SQL Shell) or **pgAdmin 4 Query Tool** and run:

```sql
CREATE DATABASE shine_db;
CREATE USER shine_user WITH PASSWORD 'shine_strong_password';

ALTER ROLE shine_user SET client_encoding TO 'utf8';
ALTER ROLE shine_user SET default_transaction_isolation TO 'read committed';
ALTER ROLE shine_user SET timezone TO 'Asia/Kolkata';

GRANT ALL PRIVILEGES ON DATABASE shine_db TO shine_user;

-- PostgreSQL 15+ schema permission:
\c shine_db
GRANT ALL ON SCHEMA public TO shine_user;
```

## Step 2: Configure Environment Variables

Inside `backend/`, create `.env` (copy from `.env.example`):

```env
DB_NAME=shine_db
DB_USER=shine_user
DB_PASSWORD=shine_strong_password
DB_HOST=127.0.0.1
DB_PORT=5432

DJANGO_SECRET_KEY=replace-with-a-strong-random-secret
DJANGO_DEBUG=True
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
FRONTEND_URL=http://localhost:3000

# Optional (Payments & Media)
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

## Step 3: Install Python Dependencies & Migrate (Empty Database)

### macOS / Linux
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python manage.py makemigrations store
python manage.py migrate
python manage.py createsuperuser
```

### Windows (PowerShell)
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py makemigrations store
python manage.py migrate
python manage.py createsuperuser
```

No seed data is required — your PostgreSQL tables start completely empty so you can add categories, brands, products, coupons, customers, and sellers manually via **Django Admin** (`http://127.0.0.1:8000/admin/`), the **Seller Portal**, or your terminal (`python manage.py shell`).

To create a **Seller account** with email & password:
1. Open Django Admin (`http://127.0.0.1:8000/admin/`) and sign in with your superuser.
2. Go to **Customer profiles** → **Add customer profile**.
3. Enter the seller's **Email**, set **Role** to **Seller**, enter **Password** + **Confirm password** (min 8 characters), and optionally fill in **Store name**.
4. Save and sign in on the storefront's **Seller Login** page.

## Step 4: Start Django (Terminal 1)

```bash
cd backend
python manage.py runserver 8000
```

- **Django Admin:** `http://127.0.0.1:8000/admin/`
- **REST API:** `http://127.0.0.1:8000/api/products/`

## Step 5: Start React Frontend (Terminal 2 — No Express)

```bash
cd frontend
npm install
npm run dev
```

`frontend/vite.config.ts` automatically proxies `/api` and `/uploads` to `http://127.0.0.1:8000` (Django). Open `http://localhost:3000`.
