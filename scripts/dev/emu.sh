#!/usr/bin/env bash
# Emuladores de Firebase (auth, firestore, storage) para desarrollo local, sin tocar producción.
#
#   emu.sh start   levanta los emuladores (npm run emu)
#   emu.sh seed    siembra datos sintéticos en el emulador ya levantado (npm run emu:seed)
#   emu.sh dev     Next contra los emuladores (npm run dev:emu)
#
# Puertos: los de .env.development.local si existe (lo genera scripts/dev/carril.sh en cada carril, junto con
# firebase.carril.json); si no, los de firebase.json. Una variable ya exportada en el entorno manda sobre el archivo.
# El projectId es siempre demo-*: el emulador y los SDK nunca hablan con la nube con ese id.
set -euo pipefail

cd "$(dirname "$0")/../.."

falla() { echo "emu.sh: $*" >&2; exit 1; }

if [ -f .env.development.local ]; then
  while IFS= read -r linea || [ -n "$linea" ]; do
    case "$linea" in '' | \#*) continue ;; esac
    linea=${linea#export }
    clave=${linea%%=*}
    valor=${linea#*=}
    case "$valor" in \"*\" | \'*\') valor=${valor:1:${#valor}-2} ;; esac
    [[ $clave =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [ -n "${!clave+x}" ] || export "$clave=$valor"
  done < .env.development.local
fi

: "${NEXT_PUBLIC_EMU_HOST:=127.0.0.1}"
: "${NEXT_PUBLIC_EMU_PROJECT_ID:=demo-ranoro}"
: "${NEXT_PUBLIC_EMU_AUTH_PORT:=9100}"
: "${NEXT_PUBLIC_EMU_FIRESTORE_PORT:=8181}"
: "${NEXT_PUBLIC_EMU_STORAGE_PORT:=9299}"
: "${PORT:=3000}"
: "${GCLOUD_PROJECT:=$NEXT_PUBLIC_EMU_PROJECT_ID}"
: "${FIRESTORE_EMULATOR_HOST:=$NEXT_PUBLIC_EMU_HOST:$NEXT_PUBLIC_EMU_FIRESTORE_PORT}"
: "${FIREBASE_AUTH_EMULATOR_HOST:=$NEXT_PUBLIC_EMU_HOST:$NEXT_PUBLIC_EMU_AUTH_PORT}"
: "${FIREBASE_STORAGE_EMULATOR_HOST:=$NEXT_PUBLIC_EMU_HOST:$NEXT_PUBLIC_EMU_STORAGE_PORT}"
export NEXT_PUBLIC_EMU_HOST NEXT_PUBLIC_EMU_PROJECT_ID NEXT_PUBLIC_EMU_AUTH_PORT NEXT_PUBLIC_EMU_FIRESTORE_PORT \
  NEXT_PUBLIC_EMU_STORAGE_PORT PORT GCLOUD_PROJECT FIRESTORE_EMULATOR_HOST FIREBASE_AUTH_EMULATOR_HOST \
  FIREBASE_STORAGE_EMULATOR_HOST

case "$NEXT_PUBLIC_EMU_PROJECT_ID" in demo-*) ;; *) falla "NEXT_PUBLIC_EMU_PROJECT_ID debe empezar con demo- (es $NEXT_PUBLIC_EMU_PROJECT_ID)" ;; esac
[ "$GCLOUD_PROJECT" = "$NEXT_PUBLIC_EMU_PROJECT_ID" ] || falla "GCLOUD_PROJECT ($GCLOUD_PROJECT) no coincide con NEXT_PUBLIC_EMU_PROJECT_ID ($NEXT_PUBLIC_EMU_PROJECT_ID)"

case "${1:-}" in
  start)
    command -v firebase > /dev/null || falla "no encuentro el CLI de Firebase (npm i -g firebase-tools)"
    config=()
    [ -f firebase.carril.json ] && config=(--config firebase.carril.json)
    echo "emuladores: auth $FIREBASE_AUTH_EMULATOR_HOST · firestore $FIRESTORE_EMULATOR_HOST · storage $FIREBASE_STORAGE_EMULATOR_HOST · proyecto $NEXT_PUBLIC_EMU_PROJECT_ID${config[*]:+ · ${config[*]}}"
    # El emulador de Storage guarda los blobs en ${os.tmpdir()}/firebase/storage y borra esa carpeta al apagarse: con un
    # TMPDIR común, apagar el de un carril dejaba sin blobs al de otro (ENOENT en storage-rules.test.ts, acta 015 H5).
    export TMPDIR="${TMPDIR:-/tmp}/ranoro-emu-$NEXT_PUBLIC_EMU_PROJECT_ID"
    mkdir -p "$TMPDIR"
    exec firebase emulators:start --only auth,firestore,storage --project "$NEXT_PUBLIC_EMU_PROJECT_ID" ${config[@]+"${config[@]}"}
    ;;
  seed)
    exec node scripts/dev/seed-emulador.ts
    ;;
  dev)
    export NEXT_PUBLIC_USE_EMULATORS=1
    exec npx next dev --turbopack -p "$PORT"
    ;;
  *)
    sed -n '4,6p' "$0" >&2
    exit 2
    ;;
esac
