FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core tzdata && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY src/build-save-parser.py src/build-worker.py src/admin_log_formatter.py src/admin_card.py src/admin-server-logo.webp src/admin-bot-logo.webp ./
CMD ["python", "-u", "build-worker.py"]
