# syntax=docker/dockerfile:1.7
#
# Tyutor ERP — production image (O1, ARCHITECTURE §2, §11).
# Bitta Dockerfile, ikki yakuniy target:
#   --target app    → Next.js `output: standalone` (kichik image, `node server.js`, :3200, HEALTHCHECK /api/health)
#   --target tools  → worker (`src/worker.ts`) + migratsiya (`src/db/migrate.ts`) + seed — tsx orqali, xuddi shu kod bazasi
# Ikkalasi ham non-root (`node`, uid 1000), Node 22 (alpine, musl — package-lock'da *-linux-x64-musl binarlari bor).
# Sirlar image'ga KIRMAYDI: .env* — .dockerignore'da; barcha sozlamalar runtime'da env orqali.

ARG NODE_IMAGE=node:22-alpine

# ---------------------------------------------------------------------------------------------
# 1) deps — to'liq bog'liqliklar (build va tools uchun). Lockfile'dan aniq: `npm ci`.
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# libc6-compat: ba'zi prebuilt binarlar (glibc kutadigan) uchun xavfsizlik to'ri
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund

# ---------------------------------------------------------------------------------------------
# 2) builder — `next build` (standalone)
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `public/` hali yo'q bo'lishi mumkin — COPY yiqilmasligi uchun bo'sh papka kafolatlanadi.
RUN mkdir -p public && npm run build

# ---------------------------------------------------------------------------------------------
# 3) app — yakuniy web image (faqat standalone server + statik fayllar)
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS app
WORKDIR /app
RUN apk add --no-cache tzdata \
 && mkdir -p /data/uploads /app/.next/cache \
 && chown -R node:node /data /app/.next
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Asia/Tashkent \
    PORT=3200 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads

COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3200
# Liveness: B3 `src/app/api/health/route.ts` (middleware'da ochiq yo'l). wget/curl'siz — Node 22 global fetch.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3200)+'/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]

# ---------------------------------------------------------------------------------------------
# 4) tools — worker / migrate / seed. `tsx` hozircha devDependency (package.json, B1) — shuning uchun
#    to'liq node_modules. B1 `tsx` ni dependencies'ga o'tkazsa → `npm ci --omit=dev` (QUESTIONS @B1).
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS tools
WORKDIR /app
RUN apk add --no-cache tzdata \
 && mkdir -p /data/uploads \
 && chown -R node:node /data
ENV NODE_ENV=production \
    TZ=Asia/Tashkent \
    UPLOAD_DIR=/data/uploads
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json tsconfig.json drizzle.config.ts ./
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node src ./src
USER node
# npm'siz to'g'ridan-to'g'ri (SIGTERM jarayonga yetib boradi). = `npm run worker`.
CMD ["node_modules/.bin/tsx", "--conditions=react-server", "src/worker.ts"]
