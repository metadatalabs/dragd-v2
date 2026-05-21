# 1. Install dependencies
FROM node:lts-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install

# 2. Build the app
FROM node:lts-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Accept build-time arguments
ARG MONGO_STRING
ARG WEB3_STORAGE_KEY
ARG BASE_SITE

# Use the arguments during the build
RUN MONGO_STRING=${MONGO_STRING} WEB3_STORAGE_KEY=${WEB3_STORAGE_KEY} BASE_SITE=${BASE_SITE} npm run build

# 3. Run the app
FROM node:lts-alpine AS runner
WORKDIR /app
ENV NODE_ENV production

# Add a non-root user
RUN addgroup -g 1001 -S nodejs
RUN adduser -S nextjs -u 1001

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.js ./next.config.js

USER nextjs

EXPOSE 3000

# Runtime environment variables will be passed in via docker-compose
CMD ["npm", "start"]
