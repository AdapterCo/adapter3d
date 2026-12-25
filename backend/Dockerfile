FROM node:22-alpine

# Sem detalhes internos nas respostas de erro e dependências em modo otimizado.
ENV NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Sem privilégio de root dentro do contêiner.
USER node

EXPOSE 5000

CMD ["node", "server.js"]
