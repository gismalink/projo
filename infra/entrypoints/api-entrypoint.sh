#!/usr/bin/env sh
set -e

# Expect DATABASE_URL to be provided via env_file.
# Run migrations on container start (safe for deploy) then start compiled NestJS app.

cd /app

# Prisma CLI is used for migrate deploy.
npm run prisma:deploy -w @projo/api

exec node apps/api/dist/main.js
