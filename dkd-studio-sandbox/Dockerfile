# ============================================================================
# DKD STUDIO — IMAGE CONTENEUR OFFICIELLE @cloudflare/sandbox 1.0.3 (NODE 24)
# ============================================================================
# - Intègre `/usr/local/bin/sandbox-shim` depuis l'image officielle Cloudflare
#   `docker.io/cloudflare/sandbox:1.0.3` pour activer nativement `Files` et
#   `DirectoryBackup` (`tar+zstd/1` vérifié SHA-256 sur R2).
# - Pré-installe le socle du Template Doré dans `/opt/dkd-base` (0s npm install).
# ============================================================================

FROM node:24-trixie-slim

COPY --from=docker.io/cloudflare/sandbox:1.0.3 /usr/local/bin/sandbox-shim /usr/local/bin/sandbox-shim

ENV HOME=/root \
    TERM=xterm-256color \
    CI=false \
    NODE_ENV=development \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FUND=false

RUN chmod +x /usr/local/bin/sandbox-shim && \
    apt-get update && apt-get install -y --no-install-recommends \
      bash \
      ca-certificates \
      curl \
      git \
      python3 \
      tar \
      gzip \
      zstd \
      procps \
    && rm -rf /var/lib/apt/lists/*

# Pré-installer les dépendances du Template Doré dans /opt/dkd-base (0s npm install au démarrage)
WORKDIR /opt/dkd-base
RUN cat <<'EOF' > /opt/dkd-base/package.json
{
  "name": "dkd-studio-base-deps",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "dependencies": {
    "clsx": "^2.1.1",
    "framer-motion": "^11.15.0",
    "lucide-react": "^0.468.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "recharts": "^2.13.3",
    "tailwind-merge": "^2.5.4"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.15",
    "typescript": "^5.6.3",
    "vite": "^5.4.11"
  }
}
EOF

RUN npm install --no-audit --no-fund --prefer-offline && \
    node -e "const fs=require('fs'),c=require('crypto');const p=JSON.parse(fs.readFileSync('/opt/dkd-base/package.json','utf8'));const canon=(o)=>Object.keys(o||{}).sort().map(k=>k+'='+String(o[k])).join(';');const h=c.createHash('sha256').update(canon(p.dependencies)+'|'+canon(p.devDependencies)).digest('hex').slice(0,24);fs.writeFileSync('/opt/dkd-base/deps-hash.txt',h);" && \
    npm cache clean --force

RUN mkdir -p /workspace
WORKDIR /workspace
EXPOSE 5173 3001

CMD ["sleep", "infinity"]
