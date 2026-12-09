# Visor odontológico: alcance y evolución

## Propósito

Un espacio dental dentro de ViewMed, no un reemplazo del visor radiológico.
La base compartida es el volumen DICOM, sus coordenadas físicas, los arcos,
las reconstrucciones y las anotaciones ligadas a estudio y serie.

Este documento es una hoja de ruta, no una declaración de que todas las funciones
estén implementadas ni una certificación para diagnóstico o cirugía. Consultar el
informe de pruebas de la entrega para conocer capacidades y formatos verificados.

## Primer recorrido funcional

Seleccionar una serie compatible → Visor odontológico → definir un arco en la
vista axial → consultar la panorámica reconstruida y los cortes perpendiculares
→ medir en planos físicos → guardar explícitamente las anotaciones.

El acceso se sitúa inmediatamente a la izquierda de Undo, sin separar Undo/Redo.
El retorno al visor general debe conservar su contexto. No se identifica un
estudio dental únicamente por la modalidad CT ni se cambia de modo sin acción
del usuario.

## Principios compartidos

- Coordenadas físicas del paciente y lateralidad explícitas, no medidas basadas
  exclusivamente en píxeles de pantalla.
- Las distancias sobre una panorámica curva no son intercambiables con distancias
  rectas del volumen. No habilitar una regla convencional allí sin definir y
  validar su interpretación.
- Un CBCT no aporta necesariamente unidades Hounsfield calibradas. No convertir
  intensidad en densidad ósea cuantitativa por defecto.
- No prometer precisión inferior al tamaño de vóxel ni corrección automática de
  movimiento, metal, cortes ausentes o geometrías inválidas.
- Separar «guardado en archivo», «estado en sesión» y «guardado en PACS». Los
  identificadores DICOM en una exportación siguen siendo datos sensibles aunque
  no contenga nombre del paciente ni imágenes.
- Cada módulo nuevo declara requisitos, herramientas, estado serializable y
  validaciones. No añadir controles de funciones inexistentes al visor.

## Evolución por especialidad

| Especialidad | Base compartida | Ampliación propuesta | Condición para considerarla lista |
| --- | --- | --- | --- |
| Radiología oral y maxilofacial | MPR, CPR, cortes transversales, referencia 3D y medidas físicas | Protocolos de lectura, informes estructurados y exportación interoperable | Concordancia geométrica y exportaciones reabiertas en un visor independiente |
| Implantología | Evaluación dimensional en cortes | Trazado del canal mandibular, márgenes de seguridad, implantes y registro intraoral | Distancias 3D verificadas, unidades de catálogos, incertidumbre del registro y revisión especializada |
| Endodoncia | Navegación multiplanar y oblicua | Orientación por eje dental y seguimiento de conductos | Resolución suficiente, pruebas de curvatura y límites explícitos ante metal o movimiento |
| Ortodoncia | Referencia volumétrica y mediciones básicas | Puntos cefalométricos, análisis configurables, vías aéreas y comparación temporal | Definiciones de puntos/análisis documentadas, reproducibilidad y registro longitudinal validado |
| Periodoncia | Cortes y distancias | Referencias dentarias, altura ósea y seguimiento de defectos | Convenciones anatómicas y repetibilidad entre operadores |
| Cirugía maxilofacial | Anatomía volumétrica y medidas | Segmentación avanzada, asimetría, registro y planificación | Validación independiente del registro y transformaciones; separación entre simulación y plan aprobado |
| Rehabilitación y prostodoncia | Revisión de anatomía | Importación STL/PLY y alineación con escaneos intraorales | Control de unidades, lateralidad y error de alineación; gestión de procedencia |

Los módulos avanzados anteriores no forman parte de la base inicial.

## Orden recomendado

1. **Geometría y usabilidad verificadas:** validar el núcleo con fantomas sintéticos
   y CBCT anonimizados autorizados de los equipos que se usarán.
2. **Lectura dental e interoperabilidad:** navegación por diente, informes y
   guardado interoperable sin pérdida de geometría.
3. **Módulos especializados:** priorizar con los profesionales las necesidades
   reales; implantología, endodoncia y ortodoncia requieren validaciones distintas.
4. **Planificación avanzada:** abordar registros, implantes y guías solo después
   de validar los módulos de los que dependen.

## Puertas de validación

### Técnica

Usar volúmenes de geometría conocida, incluidos vóxeles anisótropos y orientaciones
oblicuas. Definir tolerancias antes de ejecutar pruebas, comparar contra un cálculo
independiente y registrar errores en mm y grados. Verificar cancelación, resultados
obsoletos, límites de memoria, recarga, aislamiento entre series y restauración.

### Compatibilidad

Registrar proveedor/equipo, forma de exportación DICOM, SOP Class, sintaxis de
transferencia, dimensiones y navegador/GPU realmente probados. Una prueba de CT
sintética sin compresión no demuestra compatibilidad con Enhanced CT o todos los
codecs CBCT.

### Clínica

Revisión por especialistas con datos anonimizados autorizados y protocolos
definidos. Documentar concordancia, incertidumbre y limitaciones, y revisar los
requisitos regulatorios correspondientes al uso previsto. No sustituir esta etapa
por capturas de una interfaz que parece correcta.

## Referencias de arquitectura

- OHIF admite varios modos y distribuciones en una misma aplicación:
  https://docs.ohif.org/platform/modes/
- Ejemplo de integración CPR en Cornerstone, no un módulo odontológico completo:
  https://github.com/cornerstonejs/cornerstone3D/pull/2665
- Ejemplo del muestreador CPR de VTK.js:
  https://kitware.github.io/vtk-js/examples/ImageCPRMapper.html