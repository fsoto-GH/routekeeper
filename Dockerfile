FROM node:22-slim AS page
WORKDIR /page
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 STATIC_DIR=/app/static
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/routekeeper ./routekeeper
COPY --from=page /page/dist ./static
RUN useradd --no-create-home app
USER app
# One process: the request limits are kept in memory.
CMD ["sh", "-c", "exec uvicorn routekeeper.web.app:create_app --factory --host 0.0.0.0 --port ${PORT:-8000}"]
