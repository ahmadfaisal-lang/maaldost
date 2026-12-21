# Deploying to a VPS

Target: one Ubuntu 22.04/24.04 VPS (2 vCPU / 4 GB RAM minimum, 8 GB comfortable), Docker Compose, Caddy for HTTPS.

## 1. DNS
Point three A records at the server: `app.example.com` (MaalDost), `chat.example.com` (Chatwoot), `n8n.example.com` (n8n). WAHA stays private.

## 2. Server
```bash
sudo apt update && sudo apt install -y ca-certificates curl git ufw
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER   # log out/in
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
git clone <your repo> maaldost && cd maaldost
corepack enable && (command -v node || (curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt install -y nodejs))
```

## 3. Configure
`cp .env.example .env`, generate every secret (`openssl rand -hex 32`), add the LLM key, and set:
```
APP_DOMAIN=app.example.com
CHATWOOT_DOMAIN=chat.example.com
N8N_DOMAIN=n8n.example.com
ACME_EMAIL=you@example.com
APP_URL=https://app.example.com
CHATWOOT_PUBLIC_URL=https://chat.example.com
WAHA_IMAGE=devlikeapro/waha:latest      # amd64 VPS
```

## 4. Start
```bash
alias dc='docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml --env-file .env'
dc up -d --build
pnpm install && pnpm db:sync && pnpm seed          # host scripts reach MongoDB on 127.0.0.1:27018
bash scripts/bootstrap-chatwoot.sh && pnpm setup:chatwoot
dc up -d web n8n && pnpm setup:waha && bash scripts/import-n8n.sh
```
(`scripts/*.sh` call plain `docker compose`; on the server run them with `COMPOSE_FILE=infra/docker-compose.yml:infra/docker-compose.prod.yml` exported so they hit the same project.)

Scan the WhatsApp QR at `https://app.example.com/settings/whatsapp`. The WAHA dashboard is only on 127.0.0.1: `ssh -L 3002:localhost:3002 user@server` then http://localhost:3002/dashboard.

## 5. Backups (cron)
```bash
# /etc/cron.d/maaldost : nightly MongoDB dump (app data) + Postgres dump (Chatwoot, n8n) + WAHA session volume, keep 14 days
0 2 * * * root cd /home/ubuntu/maaldost && docker compose -f infra/docker-compose.yml exec -T mongo mongodump --archive --gzip --db maaldost > /var/backups/maaldost-mongo-$(date +\%F).archive.gz
5 2 * * * root cd /home/ubuntu/maaldost && docker compose -f infra/docker-compose.yml exec -T postgres pg_dumpall -U postgres | gzip > /var/backups/maaldost-db-$(date +\%F).sql.gz
15 2 * * * root docker run --rm -v maaldost_waha_sessions:/s -v /var/backups:/b alpine tar czf /b/maaldost-waha-$(date +\%F).tgz -C /s .
30 2 * * * root find /var/backups -name 'maaldost-*' -mtime +14 -delete
```
Restore: `docker compose exec -T mongo mongorestore --archive --gzip --drop < maaldost-mongo-….archive.gz` for the app, `gunzip -c dump.sql.gz | docker compose exec -T postgres psql -U postgres` for Chatwoot/n8n; untar the WAHA archive into the `maaldost_waha_sessions` volume while WAHA is stopped (keeps the WhatsApp link, no re-scan). Copy backups off the server (e.g. `rclone` to cloud storage).

## 6. Updating
`git pull && dc up -d --build web && bash scripts/import-n8n.sh` (the web container creates MongoDB indexes on start). Pin `CHATWOOT_VERSION` / `N8N_VERSION` in `.env` once you are happy with a version.

## Optional: web app on Vercel
Possible (it is a plain Node/Express app; `pnpm build && pnpm start`, with MongoDB Atlas as `MONGODB_URI`), but n8n must reach the app over HTTPS (`MAALDOST_API_URL=https://…`), and the app must reach MongoDB, Chatwoot and WAHA over the internet. Keeping everything on one VPS is simpler and keeps WAHA private.
