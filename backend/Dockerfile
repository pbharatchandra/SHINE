FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Collect static assets without embedding any production secrets in the image.
RUN DJANGO_DEBUG=True python manage.py collectstatic --noinput

# Run as a non-root user for container hardening.
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser \
    && chown -R appuser:appgroup /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; host = os.getenv('DJANGO_ALLOWED_HOSTS', '127.0.0.1').split(',')[0].strip() or '127.0.0.1'; req = urllib.request.Request(f'http://127.0.0.1:{os.getenv(\"PORT\", \"8000\")}/api/health/', headers={'Host': host}); urllib.request.urlopen(req, timeout=3)"

CMD ["sh", "-c", "gunicorn shine_backend.wsgi:application --bind 0.0.0.0:${PORT:-8000} --workers ${GUNICORN_WORKERS:-3} --threads ${GUNICORN_THREADS:-2} --timeout 120 --access-logfile - --error-logfile -"]
