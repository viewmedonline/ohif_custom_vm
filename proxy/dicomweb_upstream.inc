proxy_pass https://viewmed_pacs;
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host pacs.viewmed-services.com;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $http_host;
# La clave del PACS se genera al arrancar desde la variable de entorno PACS_API_KEY.
include /etc/nginx/pacs_api_key.inc;
proxy_set_header Authorization "";
proxy_set_header Cookie "";
proxy_set_header Accept $http_accept;
proxy_set_header Accept-Encoding "";

sub_filter_once off;
sub_filter_types application/dicom+json application/json;
sub_filter "/pacs-interfaz/api/external/dicomweb" "/pacs/aets/VIEWMED/rs";