FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    DATA_DIR=/data \
    PORT=8102

WORKDIR /app
COPY server.py /app/server.py
COPY mobi_convert.py /app/mobi_convert.py

RUN pip install --no-cache-dir mobi && mkdir -p /data/covers

EXPOSE 8102
CMD ["python", "-u", "server.py"]
