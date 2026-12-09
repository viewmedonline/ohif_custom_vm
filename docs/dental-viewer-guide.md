# Uso del visor odontológico

## Abrir y volver

Seleccione una serie de cortes en el visor general y pulse **Visor odontológico**,
a la izquierda de Undo. Si no hay volumen compatible o WebGL, el acceso explica
la limitación. La carga valida la geometría y permite cancelar o reintentar.

**Volver al visor general** cierra el espacio dental sin desmontar las ventanas
generales. Las anotaciones dentales se conservan durante la sesión de ese visor.
No se guardan automáticamente en PACS.

## Arcos y cortes

1. Pulse **Nuevo arco** e introduzca un nombre, por ejemplo «Mandíbula».
2. Seleccione el corte de referencia en el plano de adquisición.
3. Con **Añadir puntos**, marque la trayectoria. El arco es poligonal: añada
   suficientes puntos para seguir la anatomía; no se infiere automáticamente.
4. Use **Mover puntos** para ajustar los vértices. Puede renombrar, seleccionar
   o eliminar arcos y utilizar Undo/Redo.
5. Consulte la panorámica CPR y el corte perpendicular. La posición sobre el
   arco y **Corte anterior / siguiente** permiten recorrer cortes secuenciales,
   uno a la vez, con el intervalo indicado en mm.

La primera vista se etiqueta **plano de adquisición**: en series oblicuas no debe
confundirse con un plano axial anatómico. Las etiquetas de orientación se derivan
de la geometría DICOM. La referencia 3D admite giro y ampliación; su cámara sigue
la posición seleccionada, no representa un marcador quirúrgico.

## Mediciones

Seleccione **Distancia** y marque dos puntos, o **Ángulo** y marque tres, en el
plano de adquisición o un corte transversal válido. La lista permite localizar,
renombrar, redibujar y eliminar las mediciones.

La panorámica tiene la medición bloqueada porque es una reconstitución curva,
no un plano físico convencional. Para no desplazar medidas existentes a otra
anatomía, la edición de un arco con mediciones transversales dependientes requiere
eliminar primero dichas mediciones.

## Guardado explícito

**Exportar anotaciones** descarga un archivo JSON versionado. **Restaurar archivo**
permite recuperarlo después de recargar y volver a abrir la misma serie. El archivo
se valida contra estudio, serie, geometría y unidades; no se debe aplicar a otro
estudio ni editar manualmente para forzar su aceptación.

El archivo no contiene píxeles ni datos demográficos, pero sus identificadores
DICOM son sensibles. Guárdelo según las normas de su organización. Descargarlo no
significa haberlo enviado al PACS.

Antes de cerrar, recargar o salir del estudio, exporte las anotaciones que quiera
conservar. La sesión mantiene hasta ocho series sin expulsar silenciosamente las
anteriores; al alcanzar el límite se requiere exportar y reabrir el visor.

## Límites de la primera entrega

- CT DICOM clásico **MONOCHROME2** de un cuadro por instancia y geometría regular.
- **MONOCHROME1 no se admite** en el espacio dental porque requiere inversión de
  contraste validada; se rechaza antes de cargar píxeles con una explicación.
  Puede continuar utilizando el visor general.
- Sin soporte dental comprobado para Enhanced CT, multiframe, todos los codecs
  comprimidos o todos los modelos CBCT.
- Sin planificación de implantes, guías, cefalometría ni segmentación automática.
- No interpretar la intensidad CBCT como densidad ósea calibrada.
- Herramientas en evaluación: la validación sintética no establece aptitud clínica.

Véanse también `dental-viewer-roadmap.md` y `dental-validation.md`.