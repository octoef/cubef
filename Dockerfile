FROM node:22-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 make g++ && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && rm -rf /root/.npm

COPY src/ ./src/
COPY public/ ./public/

EXPOSE 4001

ENV PORT=4001
ENV HOST=0.0.0.0
ENV CUBEF_DB=/cubef/cube.db

CMD ["node", "src/server.js"]
