# ---------- build ----------
FROM node:24-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig*.json vite.config.ts security-headers.ts index.html ./
COPY scripts ./scripts
COPY public ./public
COPY src ./src

RUN npm run build
# The same headers the E2E suite runs under, as nginx config.
RUN node scripts/nginx-headers.ts > security-headers.conf

# ---------- runtime ----------
FROM nginx:alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
