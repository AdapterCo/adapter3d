FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

RUN rm -f .env.development

RUN npm run build

FROM nginx:1.27-alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/security-headers.conf

# Configuração com erro derruba o build, não o site no ar.
RUN nginx -t

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
