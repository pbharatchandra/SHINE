# SHINE — PostgreSQL & Django REST Backend Setup Guide

This folder contains the complete **Django REST Framework + PostgreSQL + Razorpay Test Mode + Django Admin** backend matching the live React JSX storefront.

## Step 1: Create the PostgreSQL Database

Since PostgreSQL is already installed on your machine, open **psql** (SQL Shell) or **pgAdmin 4 Query Tool** and run:

```sql
-- 1. Create database for SHINE
CREATE DATABASE shine_db;

-- 2. Create a dedicated user (replace with a strong password)
CREATE USER shine_user WITH PASSWORD 'shine_strong_password';

-- 3. Configure recommended defaults for Django
ALTER ROLE shine_user SET client_encoding TO 'utf8';
ALTER ROLE shine_user SET default_transaction_isolation TO 'read committed';
ALTER ROLE shine_user SET timezone TO 'Asia/Kolkata';

-- 4. Grant privileges
GRANT ALL PRIVILEGES ON DATABASE shine_db TO shine_user;

-- PostgreSQL 15+ schema permission:
\c shine_db
GRANT ALL ON SCHEMA public TO shine_user;
```

## Step 2: Configure Environment Variables

Inside `backend/`:

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env` with your PostgreSQL credentials and optional Razorpay Test keys:

```env
DB_NAME=shine_db
DB_USER=shine_user
DB_PASSWORD=shine_strong_password
DB_HOST=127.0.0.1
DB_PORT=5432

RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxx
```

## Step 3: Install Python Dependencies & Migrate

### macOS / Linux
```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python manage.py makemigrations store
python manage.py migrate
python manage.py seed_shine
```

### Windows (PowerShell)
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py makemigrations store
python manage.py migrate
python manage.py seed_shine
```

## Step 4: Create Django Admin Superuser & Launch

```bash
python manage.py createsuperuser
python manage.py runserver 8000
```

- **Django Admin Dashboard**: `http://localhost:8000/admin/`
  - Edit product prices, stock counts, and trending flags inline.
  - Select any confirmed/shipped order → Action: **"Cancel selected orders, mark REFUNDED & auto-restore stock"**.
  - Inspect every stock change in **Inventory Logs**.
- **REST API Root**: `http://localhost:8000/api/products/`

## Connecting Your Pulled Frontend to Django

When running both locally after pulling from GitHub, configure Vite proxy in `vite.config.ts` to forward `/api` requests to `http://127.0.0.1:8000` (instead of Express).
