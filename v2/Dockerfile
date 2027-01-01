# --- build both React apps ---------------------------------------------------
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/packages ./packages
COPY frontend/apps ./apps
COPY frontend/tsconfig.base.json ./
RUN npm ci --no-audit --no-fund && npm run build

# --- API + static frontends --------------------------------------------------
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 APP_ENV=production
WORKDIR /srv
COPY backend/requirements.txt ./backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend ./backend
COPY --from=web /web/apps/portal/dist ./frontend/apps/portal/dist
COPY --from=web /web/apps/console/dist ./frontend/apps/console/dist
RUN useradd -r -u 10001 app && chown -R app /srv
USER app
WORKDIR /srv/backend
EXPOSE 8000
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
