#!/bin/sh
# Escribe la cabecera X-API-Key del PACS a partir de la variable PACS_API_KEY.
# En Docker se ejecuta desde /docker-entrypoint.d/; en Replit, desde .scripts/dev-replit.sh.
set -eu

target="${1:-/etc/nginx/pacs_api_key.inc}"

# Cada cliente usa su propia clave. Sin PACS_API_KEY se usa un texto genérico
# y el PACS rechazará las peticiones hasta configurar la clave del cliente.
PLACEHOLDER="API_KEY_DEL_CLIENTE"
if [ -z "${PACS_API_KEY:-}" ]; then
  echo "Aviso: PACS_API_KEY no está definida; se usa el texto genérico $PLACEHOLDER." >&2
  PACS_API_KEY="$PLACEHOLDER"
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
