# Use the official Red Hat UBI 9 Python 3.12 image as the base
FROM registry.access.redhat.com/ubi9/python-312:latest

# Enforce immediate stdout/stderr log flushing and disable .pyc writes
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Install pinned Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source only (.env* and venv/ excluded via .dockerignore)
COPY . .

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
