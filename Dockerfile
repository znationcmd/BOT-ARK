FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY src/build-save-parser.py src/build-worker.py src/admin_log_formatter.py ./
CMD ["python", "-u", "build-worker.py"]
