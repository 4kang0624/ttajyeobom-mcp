# 따져봄 계산 MCP 서버. 외부 패키지가 없어서 설치 단계가 없다.
FROM node:22-alpine
# OS 패키지를 최신 보안 패치로 올리고, 실행에 쓰지 않는 npm·yarn·corepack은 지운다.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn* /root/.npm /tmp/*
WORKDIR /app
COPY package.json server.js ./
COPY src ./src
ENV NODE_ENV=production
USER node
EXPOSE 8000
CMD ["node", "server.js"]
