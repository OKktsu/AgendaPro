FROM node:24-alpine AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json

RUN npm ci

FROM dependencies AS build

COPY backend ./backend

# Dependências que o npm não eleva para a raiz (ex.: ioredis) ficam em backend/node_modules.
RUN mkdir -p backend/node_modules

RUN npm run db:generate -w @agendapro/backend && npm run build -w @agendapro/backend

FROM node:24-alpine AS production

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/backend/node_modules ./backend/node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/package.json ./backend/package.json
# Permite aplicar as migrations com esta mesma imagem antes de iniciar a versão nova.
COPY --from=build /app/backend/prisma ./backend/prisma

USER node

EXPOSE 3000

CMD ["node", "backend/dist/server.js"]
