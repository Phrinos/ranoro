#!/usr/bin/env bash
# Gancho de carril para planes en paralelo («**Preparar carril:** `bash scripts/dev/carril.sh`»). Lo invoca
# preparar-carril.sh del skill orquestar-cortes con el cwd en el worktree del carril y en el entorno CARRIL,
# CARRIL_IDX (1, 2, 3…), CARRIL_WT y REPO_PRINCIPAL.
#
#   carril.sh crear        npm ci (raíz y functions/) si node_modules falta o no coincide con su lock, y genera
#   carril.sh sincronizar  firebase.carril.json, .env.development.local y .env.production.local del carril
#   carril.sh quitar       borra solo esos tres archivos generados (nada fuera del worktree)
#
# Carril N: Next en 3000+N; emuladores = puertos de firebase.json + 10*N (auth 9100, firestore 8181, storage 9299,
# functions 5101, hub 4400, logging 4500, websocket de firestore 9151), UI apagada y projectId demo-ranoro-cN propio.
# El mismo env va a .env.production.local para que un next build/start dentro del carril tampoco toque producción.
# Idempotente: correrlo dos veces deja lo mismo.
set -euo pipefail

falla() { echo "carril.sh: $*" >&2; exit 1; }

modo=${1:-}
case "$modo" in crear | sincronizar | quitar) ;; *) sed -n '6,8p' "$0" >&2; exit 2 ;; esac

idx=${CARRIL_IDX:-}
# Del 5 en adelante el auth del carril (9100+10N) cae en el websocket por defecto del árbol principal (9150).
[[ $idx =~ ^[1-4]$ ]] || falla "CARRIL_IDX debe ser 1, 2, 3 o 4 (llegó '${idx}'); con 5 o más carriles los puertos chocan con los del árbol principal"

raiz=$(git rev-parse --show-toplevel 2> /dev/null) || falla "no estoy dentro de un repo de git ($(pwd))"
cd "$raiz"
git_dir=$(git rev-parse --absolute-git-dir)
comun=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
# En el árbol principal pisaría sus .env.*.local: el gancho solo corre en un worktree enlazado.
[ "$(cd "$git_dir" && pwd -P)" != "$comun" ] || falla "$raiz es el árbol principal, no el worktree de un carril"
if [ -n "${REPO_PRINCIPAL:-}" ] && [ -d "$REPO_PRINCIPAL" ]; then
  [ "$(cd "$REPO_PRINCIPAL" && pwd -P)" != "$(pwd -P)" ] || falla "el cwd es REPO_PRINCIPAL, no el worktree del carril"
fi

generados=(firebase.carril.json .env.development.local .env.production.local)

if [ "$modo" = quitar ]; then
  for f in "${generados[@]}"; do
    if [ -e "$f" ]; then rm -f -- "$f" && echo "borrado: $f"; fi
  done
  echo "carril ${CARRIL:-$idx}: archivos generados quitados"
  exit 0
fi

command -v node > /dev/null || falla "falta node en el PATH"
[ -f firebase.json ] || falla "no hay firebase.json en $raiz"
for f in "${generados[@]}"; do
  git check-ignore -q "$f" || falla "$f no está en .gitignore: se colaría en un commit (no escribí nada)"
done

al_dia() { # <dir>: 0 si cada paquete del package-lock.json está instalado en su versión (los opcionales pueden faltar)
  node - "$1" << 'NODE'
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const leer = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).packages ?? {};
let pedido, instalado;
try {
  pedido = leer('package-lock.json');
  instalado = leer('node_modules/.package-lock.json');
} catch {
  process.exit(1);
}
for (const [ruta, pkg] of Object.entries(pedido)) {
  if (ruta === '' || pkg.link) continue;
  const hay = instalado[ruta];
  if (!hay ? !pkg.optional : hay.version !== pkg.version) process.exit(1);
}
NODE
}

instalar() { # <dir>
  local dir=$1
  [ -f "$dir/package-lock.json" ] || return 0
  if [ -d "$dir/node_modules" ] && al_dia "$dir"; then
    echo "node_modules de $dir: al día con su lock"
    return 0
  fi
  echo "npm ci en $dir"
  (cd "$dir" && npm ci --no-audit --no-fund > /dev/null) || falla "npm ci falló en $dir"
  al_dia "$dir" || echo "aviso: tras npm ci, node_modules de $dir no coincide del todo con su lock" >&2
}

instalar .
instalar functions

tmp_json=$(mktemp "${TMPDIR:-/tmp}/carril-json.XXXXXX")
tmp_env=$(mktemp "${TMPDIR:-/tmp}/carril-env.XXXXXX")
trap 'rm -f "$tmp_json" "$tmp_env"' EXIT

CARRIL_IDX=$idx node - "$tmp_json" "$tmp_env" << 'NODE' || falla "no pude generar la configuración del carril"
const fs = require('fs');
const [jsonOut, envOut] = process.argv.slice(2);
const n = Number(process.env.CARRIL_IDX);
const base = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
const emu = base.emulators ?? {};
const puerto = (nombre, defecto) => (emu[nombre]?.port ?? defecto) + 10 * n;
const ports = {
  auth: puerto('auth', 9099),
  firestore: puerto('firestore', 8080),
  storage: puerto('storage', 9199),
  functions: puerto('functions', 5001),
  hub: puerto('hub', 4400),
  logging: puerto('logging', 4500),
  websocket: (emu.firestore?.websocketPort ?? 9151) + 10 * n,
};
base.emulators = {
  ...emu,
  auth: { ...emu.auth, port: ports.auth },
  firestore: { ...emu.firestore, port: ports.firestore, websocketPort: ports.websocket },
  storage: { ...emu.storage, port: ports.storage },
  functions: { ...emu.functions, port: ports.functions },
  hub: { port: ports.hub },
  logging: { port: ports.logging },
  ui: { enabled: false },
  singleProjectMode: true,
};
fs.writeFileSync(jsonOut, JSON.stringify(base, null, 2) + '\n');
const host = '127.0.0.1';
// projectId propio: el hub del emulador se registra por proyecto y emulators:export tomaría el de otro carril.
const proyecto = `demo-ranoro-c${n}`;
const env = [
  '# Generado por scripts/dev/carril.sh: no editar (se regenera en cada crear/sincronizar).',
  `PORT=${3000 + n}`,
  'NEXT_PUBLIC_USE_EMULATORS=1',
  `NEXT_PUBLIC_EMU_HOST=${host}`,
  `NEXT_PUBLIC_EMU_PROJECT_ID=${proyecto}`,
  `NEXT_PUBLIC_EMU_AUTH_PORT=${ports.auth}`,
  `NEXT_PUBLIC_EMU_FIRESTORE_PORT=${ports.firestore}`,
  `NEXT_PUBLIC_EMU_STORAGE_PORT=${ports.storage}`,
  `GCLOUD_PROJECT=${proyecto}`,
  `FIRESTORE_EMULATOR_HOST=${host}:${ports.firestore}`,
  `FIREBASE_AUTH_EMULATOR_HOST=${host}:${ports.auth}`,
  `FIREBASE_STORAGE_EMULATOR_HOST=${host}:${ports.storage}`,
];
fs.writeFileSync(envOut, env.join('\n') + '\n');
NODE

mv -f "$tmp_json" firebase.carril.json
cp "$tmp_env" .env.production.local
mv -f "$tmp_env" .env.development.local

valor() { sed -nE "s/^$1=(.*)$/\\1/p" .env.development.local; }
echo "carril ${CARRIL:-$idx} ($modo): Next :$(valor PORT) · proyecto $(valor GCLOUD_PROJECT) · auth $(valor FIREBASE_AUTH_EMULATOR_HOST) · firestore $(valor FIRESTORE_EMULATOR_HOST) · storage $(valor FIREBASE_STORAGE_EMULATOR_HOST)"
