FROM node:22.23.4-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22.23.4-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* is written into the pages during the build. After changing one,
# run `docker compose up --build`.
ARG NEXT_PUBLIC_CARTO_BASEMAP_API_KEY
ARG NEXT_PUBLIC_RESEARCH
ENV NEXT_PUBLIC_CARTO_BASEMAP_API_KEY=$NEXT_PUBLIC_CARTO_BASEMAP_API_KEY
ENV NEXT_PUBLIC_RESEARCH=$NEXT_PUBLIC_RESEARCH
RUN npm run build

FROM node:22.23.4-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
