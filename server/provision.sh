#!/usr/bin/env bash
# Развёртывание API «Бездна Idle» на голом Ubuntu 20.04+ (1 CPU / 1 GB RAM).
#
#   sudo API_HOST=195.208.93.20.nip.io ./server/provision.sh
#
# Идемпотентен: можно запускать повторно. Секреты в репозиторий не пишутся —
# они попадают только в /var/www/game-project/server/.env (chmod 600).
#
# Переменные:
#   API_HOST      хост, по которому игра будет звать API (A-запись должна смотреть
#                 на этот сервер до запуска скрипта, иначе certbot не получит сертификат)
#   REPO_URL      git-репозиторий (по умолчанию публичный)
#   VK_APP_ID     id приложения VK
#   VK_APP_SECRET protective key приложения (после ротации!)
#   VK_SERVICE_TOKEN сервисный токен (после ротации!)
#   ADMIN_VK_IDS  VK ID через запятую, кому доступна админка
#   CORS_ORIGIN   дополнительные origin через запятую
#   DB_PASSWORD   пароль роли game_api; сгенерируем сами, если не задан
#   ACME_EMAIL    почта для Let's Encrypt (без неё сертификат выдаётся без e-mail)
set -euo pipefail

API_HOST="${API_HOST:-}"
REPO_URL="${REPO_URL:-https://github.com/Nolik305/bezdna-idle.git}"
APP_DIR="/var/www/game-project"
RUN_USER="${SUDO_USER:-ubuntu}"
VK_APP_ID="${VK_APP_ID:-54071751}"
ADMIN_VK_IDS="${ADMIN_VK_IDS:-}"
CORS_ORIGIN="${CORS_ORIGIN:-https://vk.com,https://vk.ru}"
NODE_MAJOR_MIN=20

if [ "$(id -u)" -ne 0 ]; then echo "Запусти через sudo" >&2; exit 1; fi
if [ -z "$API_HOST" ]; then echo "Задай API_HOST (например 195.208.93.20.nip.io или api.твойдомен.ru)" >&2; exit 1; fi

echo "=== 1. Пакеты ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git curl ca-certificates gnupg postgresql nginx ufw build-essential
# В разных релизах Ubuntu certbot есть в apt, а где-то только через snap.
# Ставим мягко: если пакета нет, сертификат получим отдельным шагом.
apt-get install -y python3-certbot-nginx || echo "   python3-certbot-nginx недоступен — сертификат получим вручную (snap install --classic certbot)"

# Node: сначала пробуем системный, при слишком старом — NodeSource LTS.
node_major() { node -v 2>/dev/null | sed 's/^v\([0-9]*\).*/\1/' || echo 0; }
if [ "$(node_major)" -lt "$NODE_MAJOR_MIN" ]; then
  echo "   системный node $(node_major) слишком старый, ставлю NodeSource 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "   node $(node -v), npm $(npm -v)"

command -v pm2 >/dev/null || npm install -g pm2

echo "=== 2. Swap (на 1 GB RAM без него npm/tsx падают) ==="
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "=== 3. Каталог приложения и код ==="
if [ -d "$APP_DIR/.git" ]; then
  ( cd "$APP_DIR" && git fetch --quiet origin && git checkout --quiet main && git reset --quiet --hard origin/main )
elif [ -d "$APP_DIR" ]; then
  echo "   $APP_DIR существует, но это не git-копия — разберись вручную" >&2; exit 1
else
  mkdir -p /var/www && git clone --quiet "$REPO_URL" "$APP_DIR"
fi
chown -R "$RUN_USER:$RUN_USER" "$APP_DIR"

echo "=== 4. База ==="
DB_PASSWORD="${DB_PASSWORD:-$(openssl rand -hex 16)}"
sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='game_api'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE ROLE game_api LOGIN PASSWORD '$DB_PASSWORD'"
sudo -u postgres psql -c "ALTER USER game_api WITH PASSWORD '$DB_PASSWORD'"
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='abyss_idle'" | grep -q 1; then
  sudo -u postgres psql -c "CREATE DATABASE abyss_idle OWNER game_api"
fi
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE abyss_idle TO game_api"
sudo -u postgres psql -c "ALTER DATABASE abyss_idle OWNER TO game_api"
# Схема идемпотентна только при повторном прогоне на пустой БД: применяем, если
# таблицы игроков ещё нет.
if ! sudo -u postgres psql -d abyss_idle -tAc "SELECT to_regclass('public.players')" | grep -q players; then
  sudo -u postgres psql -q -d abyss_idle -f "$APP_DIR/server/schema.sql"
  echo "   схема применена"
else
  echo "   схема уже есть — пропускаем"
fi
# Postgres не должен смотреть в интернет.
if grep -qE "^\s*listen_addresses\s*=\s*'(\*|0\.0\.0\.0)'" /etc/postgresql/*/main/postgresql.conf; then
  sed -i -E "s/^\s*listen_addresses.*/listen_addresses = 'localhost'/" /etc/postgresql/*/main/postgresql.conf
  systemctl reload postgresql
fi

echo "=== 5. Зависимости API ==="
( cd "$APP_DIR/server" && npm ci --no-audit --no-fund )
# npm из apt ставит глобальные пакеты в /usr/local/lib/node_modules с правами
# 700 — обычный пользователь не видит бинарь, и pm2/tsx «не найдены».
chmod 755 /usr/local/lib/node_modules 2>/dev/null || true
find /usr/local/lib/node_modules -maxdepth 2 -type d -exec chmod 755 {} + 2>/dev/null || true
# ecosystem.config.cjs указывает interpreter: "tsx", а tsx лежит в зависимостях
# сервера — ссылаем его в PATH, иначе PM2 падает с «Interpreter tsx is NOT AVAILABLE».
ln -sfn "$APP_DIR/server/node_modules/.bin/tsx" /usr/local/bin/tsx

echo "=== 6. server/.env (только на машине, 600) ==="
ENV_FILE="$APP_DIR/server/.env"
touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
# Точечно обновляем известные ключи: строки, которых нет в этом списке
# (например, подложенные вручную), сохраняются.
put() {
  local k="$1" v="$2"
  grep -v "^${k}=" "$ENV_FILE" > "${ENV_FILE}.new" || true
  printf '%s=%s\n' "$k" "$v" >> "${ENV_FILE}.new"
  mv "${ENV_FILE}.new" "$ENV_FILE"
}
put PORT 3001
put DATABASE_URL "postgresql://game_api:${DB_PASSWORD}@127.0.0.1:5432/abyss_idle"
put VK_APP_ID "$VK_APP_ID"
[ -n "${VK_APP_SECRET:-}" ] && put VK_APP_SECRET "$VK_APP_SECRET" || echo "   VK_APP_SECRET не передан — оставлен прежний"
[ -n "${VK_SERVICE_TOKEN:-}" ] && put VK_SERVICE_TOKEN "$VK_SERVICE_TOKEN" || echo "   VK_SERVICE_TOKEN не передан — оставлен прежний"
put CORS_ORIGIN "${CORS_ORIGIN},https://${API_HOST}"
put ADMIN_VK_IDS "$ADMIN_VK_IDS"
put TRUST_PROXY 1
put NODE_ENV production
chown "$RUN_USER:$RUN_USER" "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "=== 7. PM2 ==="
pm2 delete abyss-idle-api >/dev/null 2>&1 || true
pm2 start "$APP_DIR/server/ecosystem.config.cjs" >/dev/null
pm2 save >/dev/null
PM2startup="$(pm2 startup systemd -u "$RUN_USER" --hp "/home/$RUN_USER" 2>/dev/null | grep -m1 '^sudo env' || true)"
[ -n "$PM2startup" ] && eval "$PM2startup" >/dev/null

echo "=== 8. Nginx + TLS ==="
cat > /etc/nginx/sites-available/abyss-api <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name ${API_HOST};

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 30s;
    }
}
NGINX
ln -sf /etc/nginx/sites-available/abyss-api /etc/nginx/sites-enabled/abyss-api
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
# Сертификат пробуем получить сразу; если DNS ещё не настроен или LE отдал
# лимит — повторим этим же шагом отдельно, приложение работает и на 80.
if command -v certbot >/dev/null; then
  cb_args=(--nginx -d "$API_HOST" --non-interactive --agree-tos --redirect)
  if [ -n "${ACME_EMAIL:-}" ]; then cb_args+=(-m "$ACME_EMAIL"); else cb_args+=(--register-unsafely-without-email); fi
  certbot "${cb_args[@]}" || echo "   сертификат не выдан — проверь DNS для $API_HOST и повтори"
else
  echo "   certbot не установлен — TLS получим вручную"
fi

echo "=== 9. Firewall ==="
# Порт SSH берём фактический: на «OpenSSH» по умолчанию можно закрыть себя.
SSH_PORT="$(ss -ltnH 2>/dev/null | awk '/sshd/ {split($4,a,":"); print a[length(a)]; exit}')"
SSH_PORT="${SSH_PORT:-22}"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow "$SSH_PORT/tcp" comment 'SSH' >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
echo "   открыты $SSH_PORT (ssh), 80, 443; 3001 и 5432 снаружи недоступны"

echo "=== 10. Бэкапы, health-check, ротация логов ==="
mkdir -p /var/backups/abyss_idle
chown "$RUN_USER:$RUN_USER" /var/backups/abyss_idle
chmod 750 /var/backups/abyss_idle
install -m 644 "$APP_DIR/server/cron-abyss" /etc/cron.d/abyss-idle
touch /var/log/abyss-backup.log /var/log/pm2-health.log
chown "$RUN_USER:$RUN_USER" /var/log/abyss-backup.log /var/log/pm2-health.log
# /var/log группы-записываемый — logrotate без su отказывается крутить наши логи.
cat > /etc/logrotate.d/abyss-idle <<LOGROTATE
/var/log/abyss-backup.log /var/log/pm2-health.log {
    su ${RUN_USER} ${RUN_USER}
    weekly
    rotate 4
    compress
    missingok
    notifempty
    create 0640 ${RUN_USER} ${RUN_USER}
}
LOGROTATE
# Команды `pm2 rotate` не существует; логи крутит модуль под тем же пользователем,
# под которым висит демон.
su - "$RUN_USER" -c 'pm2 install pm2-logrotate >/dev/null 2>&1
  pm2 set pm2-logrotate:max_size 10M >/dev/null 2>&1
  pm2 set pm2-logrotate:retain 7 >/dev/null 2>&1
  pm2 set pm2-logrotate:compress true >/dev/null 2>&1' \
  || echo "   pm2-logrotate не поднялся — следи за размером логов вручную"

echo "=== 11. Проверка ==="
sleep 2
curl -sf http://127.0.0.1:3001/health && echo
curl -sf "https://${API_HOST}/api/balance" -o /dev/null -w "balance через nginx+TLS: %{http_code}\n" || \
  curl -sf "http://${API_HOST}/api/balance" -o /dev/null -w "balance через nginx (без TLS): %{http_code}\n"
pm2 status

cat <<DONE

Готово. Дальше:
  1. В панели VK укажи домен приложения: https://${API_HOST}
  2. В репозитории заведи переменную (не секрет):
     Settings → Secrets and variables → Actions → Variables → VITE_API_URL = https://${API_HOST}
     deploy-pages.yml передаёт её в сборку; без неё клиент возьмёт фолбэк из src/platform/vk.tsx
  3. На сервере CORS уже включает https://${API_HOST}
  4. Бэкапы: /etc/cron.d/abyss-idle уже поставлен (03:00, /var/backups/abyss_idle)
     (пароль БД backup.sh берёт из server/.env)
DONE
