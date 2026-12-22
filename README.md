# SHINE — Full-Stack Fashion E-Commerce

A minimalist, responsive fashion e-commerce platform built with **React (Vite + Tailwind CSS v4)**, a modular **Django REST Framework** backend, and **PostgreSQL**.

## Project Structure

```text
├── frontend/                   # Standalone React (JSX) + Vite + Tailwind CSS v4 storefront & Seller Portal
│   ├── public/assets/
│   │   ├── payments/           # Replaceable payment PNG icons (visa, mastercard, rupay, upi, netbanking, cod)
│   │   ├── shine-logo.png
│   │   └── shine-loader.gif
│   └── src/
├── backend/                    # Standalone Django 5 + DRF + PostgreSQL backend
│   ├── shine_backend/          # Django settings, root URLs, WSGI/ASGI
│   ├── accounts/               # Email/password auth, sessions, profiles, addresses, saved cards & admin
│   ├── products/               # Categories, brands, products, inventory logs & Cloudinary helpers
│   ├── cart/                   # Persistent shopping bag & live stock validation
│   ├── wishlist/               # Saved wishlist items
│   ├── orders/                 # Coupons, Razorpay Test Mode / COD orders & atomic cancel/refund
│   ├── reviews/                # Verified-buyer reviews, photo uploads & helpful voting
│   ├── seller/                 # Seller Portal APIs (summary, products, orders, stock logs)
│   ├── assistant/              # Style assistant chat endpoint
│   ├── preview-server/         # Node/Express live preview API bridge (used by AI Studio preview only)
│   ├── POSTGRES_SETUP_GUIDE.md # Step-by-step PostgreSQL setup (psql / pgAdmin / Windows / macOS)
│   ├── build.sh
│   └── requirements.txt
├── render.yaml                 # Render Blueprint (PostgreSQL + Django + Static React)
├── .env.example
└── README.md
```

## Features

- **Storefront (Desktop & Mobile):** Category browser, live search & multi-filter catalog, color/size variants, persistent cart with live stock checks, wishlist, coupons, order tracking, and mobile bottom navigation.
- **Email & Password Auth (Django-Managed):** No Firebase or mobile OTP required. Passwords are stored using Django's salted password hashers, with strict customer/seller role checks and `HttpOnly` signed session cookies.
- **Django Admin User & Seller Management:** Create, edit, activate/deactivate customers and sellers with hashed passwords directly from `/admin/`.
- **Orders, Payments & Refunds:** Supports Razorpay Test Mode and Cash on Delivery. Cancelling an unshipped order automatically marks payment refunded, credits the customer wallet, and restores variant stock atomically.
- **Seller Portal:** Manage brands, products, color variants, hover preview media, orders, and inventory logs.
- **Custom Payment Icons:** Replace the PNGs in `frontend/public/assets/payments/` with your own brand logos at any time without editing code.

## Local Development

### 1. Django Backend + PostgreSQL (`backend/`)

Follow `backend/POSTGRES_SETUP_GUIDE.md` to create your PostgreSQL database (`shine_db`), then:

```bash
cd backend
python -m venv venv
source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env          # Fill in DB_*, DJANGO_SECRET_KEY, and optional Razorpay/Cloudinary/Gemini keys
python manage.py makemigrations
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 8000
```

- **REST API:** `http://127.0.0.1:8000/api/`
- **Django Admin:** `http://127.0.0.1:8000/admin/`

> Note: Remove any old `FIREBASE_WEB_API_KEY` entry from your local `backend/.env` if present—it is no longer used.

The PostgreSQL database starts **empty** so you can add categories, brands, products, coupons, customers, and sellers manually via Django Admin, the Seller Portal, or `python manage.py shell`.

### 2. React Frontend (`frontend/`)

```bash
cd frontend
npm install
cp .env.example .env          # Leave VITE_API_URL blank to proxy /api and /uploads to Django
npm run dev
```

- **Storefront:** `http://localhost:3000` (proxies `/api` and `/uploads` to `http://127.0.0.1:8000`)

## Authentication & Creating Sellers

- **Customers:** Register at `/api/auth/register/` and sign in at `/api/auth/login/` using email and password (mobile number is optional for delivery updates).
- **Sellers:** Open Django Admin (`http://127.0.0.1:8000/admin/`) → **Accounts & Profiles** → **Customer profiles** → **Add customer profile**. Enter the email, set **Role** to **Seller**, set a password (minimum 8 characters), save, and sign in on the storefront's **Seller Login** page.

## API Overview

| App | Endpoints |
| --- | --- |
| `accounts` | `/api/auth/login/`, `/api/auth/register/`, `/api/auth/session/`, `/api/auth/logout/`, `/api/profile/<id>/`, `/api/addresses/`, `/api/saved-cards/` |
| `products` | `/api/meta/`, `/api/categories/`, `/api/brands/`, `/api/products/`, `/api/products/<id>/` |
| `cart` | `/api/cart/`, `/api/cart/merge/`, `/api/cart/validate/` |
| `wishlist` | `/api/wishlist/`, `/api/wishlist/toggle/`, `/api/wishlist/merge/` |
| `orders` | `/api/coupons/`, `/api/coupons/validate/`, `/api/payments/razorpay/order/`, `/api/payments/razorpay/verify/`, `/api/orders/`, `/api/orders/<id>/cancel-refund/` |
| `reviews` | `/api/products/<id>/reviews/`, `/api/reviews/upload-image/`, `/api/reviews/<id>/vote/` |
| `seller` | `/api/seller/summary/`, `/api/seller/products/`, `/api/seller/upload-media/`, `/api/seller/orders/`, `/api/seller/inventory-logs/` |
| `assistant` | `/api/chat/` |

## Deploying on AWS

See [`AWS_DEPLOYMENT_GUIDE.md`](./AWS_DEPLOYMENT_GUIDE.md) for the full production guide covering **Amazon RDS PostgreSQL**, **EC2 (Nginx + Gunicorn)** or **App Runner / ECS Fargate (`backend/Dockerfile`)**, and **S3 + CloudFront** or **AWS Amplify** for the React SPA.

## Deploying on Render

Import `render.yaml` as a Render Blueprint, or configure three services manually:

1. **PostgreSQL (`shine-db`)** — copy its **Internal Database URL**.
2. **Django Web Service (`shine-backend`)** — Root: `backend`, Build: `./build.sh`, Start: `gunicorn shine_backend.wsgi:application`, Env: `DATABASE_URL`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=False`, `FRONTEND_URL`, and optional `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `GEMINI_API_KEY`.
3. **Static Site (`shine-frontend`)** — Root: `frontend`, Build: `npm install && npm run build`, Publish: `dist`, Rewrite: `/*` → `/index.html`, Env: `VITE_API_URL`.
