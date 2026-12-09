FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY src ./src
ENV NODE_ENV=production
EXPOSE 8000
CMD ["node", "server.js"]
