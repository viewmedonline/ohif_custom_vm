# Registro de ejecución — 2026-09-30

Ejecutados satisfactoriamente en este entorno:

- `node .scripts/test-dental-geometry.cjs`
- `node .scripts/test-dental-state.cjs`
- `node .scripts/test-dental-viewer.cjs` (rechazo CPU)
- `VIEWER_TEST_GPU=1 node .scripts/test-dental-viewer.cjs` (DICOMweb)
- `VIEWER_TEST_GPU=1 VIEWER_TEST_LOCAL=1 node .scripts/test-dental-viewer.cjs`
- `VIEWER_TEST_GPU=1 VIEWER_TEST_GEOMETRY=1 node .scripts/test-dental-viewer.cjs`
- `node .scripts/test-dicomweb-viewer.cjs` (visor general CPU)
- `VIEWER_TEST_GPU=1 node .scripts/test-dicomweb-viewer.cjs` (visor general WebGL)
- `node .scripts/test-unified-viewer.cjs`
- `node .scripts/benchmark-dental.cjs`
- `git diff --check`
- `node .scripts/test-dental-3d-cleanup.cjs` (salida, fallo parcial y finalización asíncrona)
- `VIEWER_TEST_GPU=1 VIEWER_TEST_MONOCHROME1=1 node .scripts/test-dental-viewer.cjs`

Tras corregir la liberación de imágenes locales 3D, se repitió satisfactoriamente
el recorrido DICOMweb dental completo con tres ciclos adicionales de entrada/salida:
los identificadores de imágenes generados por cada volumen dejan de estar en caché,
sin eliminar las imágenes del visor general. MONOCHROME1 se rechaza explícitamente
antes de cargar píxeles dentales; su visualización en el visor general no se altera.

El navegador utilizó SwiftShader (WebGL por software), no una GPU física.
Las pruebas de navegador cubrieron imágenes reales del fantoma en canvas,
arcos, medidas, archivo/restauración, aislamiento por serie, retorno de cámara,
geometría irregular y reintento; no se consultó un PACS clínico.

Muestreador numérico CPU, tres ejecuciones por tamaño:

| Volumen | Datos escalares | CPR + transversal | Error máximo de intensidad |
| --- | --- | --- | --- |
| 64 × 64 × 48 | 0,75 MiB | 28,438–73,467 ms | 0,000003052 |
| 128 × 128 × 96 | 6 MiB | 93,533–104,621 ms | 0,000012208 |

Estos tiempos excluyen red, decodificación DICOM y renderizado 3D; incluyen
cesiones cooperativas del bucle de eventos. No representan latencia clínica
ni establecen rendimiento para volúmenes de 384 MiB.

# Verificación técnica del visor odontológico

## Alcance del informe

Las verificaciones usan exclusivamente datos sintéticos. No certifican precisión
diagnóstica, planificación quirúrgica, detección anatómica ni compatibilidad con
todos los CBCT comerciales. Debe completarse validación con estudios anonimizados
autorizados y especialistas antes de atribuir aptitud clínica.

## Pruebas reproducibles

- `node .scripts/test-dental-geometry.cjs`: fantoma analítico, interpolación,
  unidades físicas, coordenadas oblicuas, CPR, corte perpendicular y rechazo de
  geometrías inválidas/cancelación.
- `node .scripts/benchmark-dental.cjs`: dos volúmenes analíticos de 64×64×48 y
  128×128×96, espaciado 0,5×0,5×0,75 mm. Ejecuta tres reconstrucciones de cada
  tamaño, arco poligonal de tres puntos y proyección promedio de grosor 2 mm;
  comprueba cada píxel contra el campo escalar analítico.
- Las pruebas de estado y navegador se encuentran en
  `.scripts/test-dental-state.cjs` y `.scripts/test-dental-viewer.cjs`.
  Las regresiones generales son `.scripts/test-unified-viewer.cjs` y
  `.scripts/test-dicomweb-viewer.cjs`.

El agente principal comunicó resultados satisfactorios de las pruebas de navegador
en carga local y DICOMweb con WebGL, rechazo de CPU, error geométrico/reintento y
regresiones generales. Esto no equivale a una prueba sobre el equipo físico del
usuario ni incluye todos los codecs.

## Tolerancias, definición y significado

El test geométrico utiliza el campo independiente
`f(L,P,S) = L + 2P + 3S`, con coordenadas DICOM LPS en milímetros.
El volumen contiene 10×8×5 muestras con espaciado 0,5×1,5×2 mm. Una función
lineal se reproduce exactamente en aritmética real mediante interpolación
trilineal, lo que permite detectar errores de ejes, escala y orden de cortes sin
usar una segunda implementación de la misma interpolación como referencia.

- Interpolación y píxeles de reconstrucción: error absoluto menor que **1e-5
  unidades de intensidad** para los puntos comprobados en el test geométrico.
- Longitud conocida: triángulo 3–4–5, error absoluto menor que **1e-5 mm**.
- Ángulo conocido: 90°, error absoluto menor que **1e-5 grados**.
- Transformación oblicua: rotación de 45° alrededor de z con referencia
  calculada independientemente; error menor que **1e-5 unidades de índice**
  en cada componente de la transformación inversa. Las transformaciones
  ortogonales con valores representables se comparan exactamente.
- Benchmark: error máximo admitido **5e-5 unidades de intensidad** en todos los
  píxeles CPR/transversales. Esta tolerancia cubre redondeo Float32 en el rango
  de magnitudes del fantoma (inferior a 300), incluida su proyección promedio.
  El programa imprime el error máximo observado, no solo aprobado/rechazado.

Estas tolerancias numéricas fueron fijadas antes de ejecutar el benchmark.
**No representan precisión anatómica submicrométrica**: el muestreo, el tamaño de
vóxel, el movimiento, los artefactos y la selección del usuario limitan las
medidas clínicas. Una pantalla con más decimales no supera la resolución original.

El control de metadatos, distinto de las tolerancias de los tests, exige ejes
ortonormales dentro de 1e-4, espaciado en plano consistente dentro de 1e-5 mm y
posiciones esperadas dentro de `max(0,001 mm, 1 % del espaciado entre cortes)`.
No hay corrección silenciosa de tilt/shear, cortes duplicados o saltos detectados.
Una secuencia uniformemente submuestreada no permite inferir por geometría sola
si faltaron cortes; se comprueba también el recuento declarado cuando está disponible.

## Rendimiento y memoria

El benchmark informa tiempo de generación, tiempos individuales de CPR y
transversal en milisegundos, dimensiones de salida y memoria de los arrays.
Los volúmenes escalares ocupan exactamente:

| Volumen | Datos Float32 |
| --- | --- |
| 64×64×48 | 786.432 bytes, 0,75 MiB |
| 128×128×96 | 6.291.456 bytes, 6 MiB |

Los tiempos deben obtenerse ejecutando el comando en el entorno de destino.
Incluyen las pausas de cooperación con el event loop cada ocho filas y el
calentamiento inicial. **No miden GPU física**, decodificación DICOM, acceso al
PACS ni interacción en el navegador. No se establecen umbrales universales de
latencia a partir de un servidor compartido.

RSS, heap y ArrayBuffers son instantáneas del proceso, no un máximo de memoria;
incluyen el compilador TypeScript, arrays previos y efectos del recolector.
El límite de 384 MiB corresponde únicamente al array escalar dental de Float32:
la caché compartida, texturas 3D, reconstrucciones y navegador consumen memoria
adicional. No implica soporte garantizado de cualquier serie bajo ese límite.

## Compatibilidad y límites conocidos

- Admisión inicial: CT clásico **MONOCHROME2**, un cuadro por archivo, SOP Class
  `1.2.840.10008.5.1.4.1.1.2`. **Enhanced CT y multiframe se rechazan** en esta
  entrega; no se convierten silenciosamente. MR no está incluido.
- **MONOCHROME1 se rechaza antes de cargar píxeles**, también si aparece en una
  sola instancia de una serie mixta: la inversión de contraste no está validada
  en las reconstrucciones dentales. El usuario recibe una explicación y puede
  continuar en el visor general. El test del loader verifica cero cargas de imagen.
- Las pruebas de integración sintéticas no validan todos los codecs comprimidos
  ni metadatos privados de fabricantes dentales.
- Se ordenan cortes por posición física y se exige geometría ortogonal,
  espaciado uniforme y referencia DICOM consistente.
- El arco es una **polilínea** remuestreada, no una spline anatómica automática.
  Puede haber cambios de tangente en vértices. No se ha validado como localizador
  automático de dientes o nervios.
- Las vistas denominadas axial y vertical de CPR se basan en los **ejes de
  adquisición**. Si el volumen original es oblicuo, no equivalen automáticamente
  a axial anatómico del paciente; revisar orientación y referencias.
- La proyección de grosor usa promedio de muestras válidas, no densidad calibrada
  ni unidades Hounsfield garantizadas para CBCT. Fuera del volumen se marca
  ausencia de muestra; no se inventa intensidad anatómica.
- Máximo de raster: 4096 por eje y 4 millones de píxeles; grosor hasta 50 mm,
  proyección limitada a 101 muestras. La resolución del slab puede ser más
  gruesa que el vóxel si se alcanza ese límite.
- CPR y transversal se muestrean en CPU cooperativamente; la referencia volumétrica
  y la entrada al espacio dental requieren soporte gráfico. Las pruebas con
  WebGL software no certifican una GPU física.
- La cancelación impide copiar/publicar resultados después de cancelar, pero no
  aborta una petición compartida ya iniciada por otros viewports.

## Validación pendiente fuera del entorno sintético

Comprobar fantomas de medición con CBCT reales autorizados, orientaciones extremas,
metal y movimiento; registrar modelos de equipo, sintaxis de transferencia,
dimensiones, navegador/GPU y memoria pico. Medir reproducibilidad entre
observadores y confirmar los límites de cada herramienta por especialidad.