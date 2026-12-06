FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY *.js ./
COPY ui ./ui
USER node
ENV NODE_ENV=production
CMD ["node","server.js"]
