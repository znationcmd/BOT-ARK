FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY src/build-save-parser.py .
CMD ["python", "-c", "from arkparser import WorldSave; print('ARK parser import OK', flush=True); import time; time.sleep(3600)"]
