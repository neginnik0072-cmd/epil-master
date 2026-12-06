FROM node:24-bookworm-slim
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server/app.js ./
COPY src/quiz-model.js ../src/
USER node
CMD ["node","app.js"]
