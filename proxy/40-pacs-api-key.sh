#!/bin/sh
# Escribe la cabecera X-API-Key del PACS a partir de la variable PACS_API_KEY.
# En Docker se ejecuta desde /docker-entrypoint.d/; en Replit, desde .scripts/dev-replit.sh.
set -eu

target="${1:-/etc/nginx/pacs_api_key.inc}"

if [ -z "${PACS_API_KEY:-}" ]; then
  echo "Falta la variable de entorno PACS_API_KEY (clave del PACS)." >&2
  exit 1
fi

# Solo caracteres seguros para no romper (ni inyectar) la configuración de Nginx.
case "$PACS_API_KEY" in
  *[!A-Za-z0-9._~+/=-]*)
    echo "PACS_API_KEY contiene caracteres no permitidos." >&2
    exit 1
    ;;
esac

umask 077
printf 'proxy_set_header X-API-Key "%s";\n' "$PACS_API_KEY" > "$target"
