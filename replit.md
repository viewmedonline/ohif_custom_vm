# Ejecutar ViewMed en Replit

El proyecto tiene dos procesos necesarios: el visor OHIF y el proxy Nginx de caché
DICOM. Iniciar el workflow web con `bash .scripts/dev-replit.sh`: prepara y arranca
Nginx en el puerto 8080, espera su respuesta y luego arranca el visor en el puerto
5000. Al detener el workflow se detiene también el proxy.

Flujo de peticiones: navegador → `/pacs` en el mismo origen del visor →
proxy Nginx → PACS de desarrollo `https://pacs.viewmed-services.com`
(`/pacs-interfaz/api/external/dicomweb`). El proxy reescribe la ruta, añade la
cabecera `X-API-Key` (tomada de `PACS_API_KEY`, distinta para cada cliente; sin
ella se envía el texto genérico `API_KEY_DEL_CLIENTE`) y reescribe en las respuestas JSON la ruta del PACS a
`/pacs/aets/VIEWMED/rs`. La configuración del visor está en
`platform/app/public/config/viewmed.js`; el proxy y sus reglas de caché están en
`proxy/nginx.conf`, y la conexión común al PACS en `proxy/dicomweb_upstream.inc`
(incluido por cada `location`; la imagen Docker lo copia y docker-compose lo monta). El script adapta esa misma configuración de Nginx a las rutas
locales de Replit; no usa Docker.
Solo los frames de imagen se guardan en caché durante un día. El proxy ignora
el `no-cache` del PACS únicamente para esos frames; las consultas de estudios,
series y metadatos siempre llegan al PACS. No se reenvían las cookies del visor
en las peticiones de frames; las peticiones con autorización o rangos parciales
no utilizan esa caché.

Para ejecutar localmente con Docker, `docker compose up --build` inicia ambos
servicios. El contenedor del visor reenvía `/pacs` al contenedor del proxy.
El volumen `nginx-cache` conserva la caché entre reinicios de Docker; en Replit,
la caché se guarda en `.cache/nginx/` (sin garantía de persistencia al recrear
el entorno). Se necesitan Node.js 24, pnpm 12 y Nginx. Para instalar las dependencias en Replit, ejecuta `bash .scripts/post-merge.sh`.

`curl http://127.0.0.1:8080/health` confirma solo que el proxy está activo.
`curl -i 'http://127.0.0.1:5000/pacs/aets/VIEWMED/rs/studies?limit=1'`
comprueba la cadena completa; para verificar la caché hay que repetir una
petición de un frame DICOM y comprobar `X-Cache-Status: HIT`.
No cargues datos clínicos reales en una vista previa pública sin controlar antes
el acceso al PACS y al proyecto.