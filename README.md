# Adapter Cards

Páginas digitais abertas por tag NFC, QR Code ou link, em
[cards.adapterco.com.br](https://cards.adapterco.com.br).

| Produto | O que faz | Cobrança |
|---|---|---|
| Cardápio | Produtos, carrinho e pedido no WhatsApp, com pedido na mesa | Mensal, por quantidade de produtos |
| Vitrine | Catálogo de loja com carrinho e pedido no WhatsApp | Mensal, por quantidade de produtos |
| Cartão de visita | Contatos, redes sociais e links | Sem mensalidade |
| Etiqueta pet | Contato do tutor, saúde e modo perdido | Sem mensalidade |

## Como o projeto é dividido

| Pasta | Conteúdo |
|---|---|
| `frontend/` | Site em React (Vite e Tailwind), servido por nginx |
| `backend/` | API em Express com MongoDB |
| `scripts/` | Backup do banco |
| `docker-compose.yml` | Os quatro contêineres de produção: site, API, banco e backup |

Também são usados o MinIO (fotos), o Mercado Pago (Pix e assinatura no cartão),
um serviço de e-mail por SMTP e o Traefik, que recebe os acessos e cuida do HTTPS.

Endereços do site:

- `/`: página de vendas
- `/assinar`: cadastro e pagamento
- `/login` e `/admin`: entrada e painel do cliente
- `/gestao`: tags e assinantes, só com a `ADMIN_KEY`
- `/<link>`: página pública de cada cliente
- `/tag/<código>`: endereço gravado na tag, que leva à página do cliente

## Rodar no computador

Precisa do Node.js 22 e de um MongoDB.

1. Crie `backend/.env` com pelo menos `MONGO_URI`, `JWT_SECRET` e `ADMIN_KEY`.
   As outras variáveis estão explicadas em [.env.example](.env.example). Use
   credenciais de teste do Mercado Pago, nunca as de produção.
2. Suba a API:

   ```bash
   cd backend
   npm ci
   npm start
   ```

3. Em outro terminal, suba o site:

   ```bash
   cd frontend
   npm ci
   VITE_API_URL=http://localhost:5000/api npm run dev
   ```

## Testes

```bash
cd backend && npm test
cd frontend && npm test && npm run lint && npm run build
```

Os testes do backend usam as rotas reais com banco e Mercado Pago simulados: não
precisam de internet e não cobram nada. Eles não cobrem o nginx, o Traefik nem o
Mercado Pago de verdade.

## Publicar

Na VPS, com o `.env` preenchido a partir do `.env.example`:

```bash
git pull --ff-only origin main
docker compose build
docker compose up -d
docker compose logs --tail=20 backend
```

Se o `build` falhar, a versão que está no ar continua funcionando. Para voltar a
uma versão anterior, use `git checkout <commit>` e repita os dois últimos passos
do Docker.

`GET /api/health` mostra se a API e o banco estão funcionando.

## Backup

Um backup por dia fica em `backups/`, por 14 dias. Com `ALERT_EMAIL`, o
administrador recebe um aviso se eles pararem. Com `BACKUP_S3_*`, cada backup
também é copiado para fora da VPS.

Restaurar **substitui os dados atuais** pelos do arquivo:

```bash
docker exec -i adapter3d-mongo mongorestore --archive --gzip --drop < backups/ARQUIVO.archive.gz
```

## Cuidados

- `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` e `JWT_SECRET` são secretos e só existem
  no `.env` do servidor. A `MP_PUBLIC_KEY` é a única chave que vai ao navegador.
- A conta só é criada depois que o Mercado Pago confirma o pagamento.
- Página nova no site precisa entrar em `frontend/src/App.jsx`, na lista de links
  reservados de `backend/utils/validation.js` e na regra de prévia de
  `frontend/nginx.conf`.
