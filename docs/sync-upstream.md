# Sincronizar con OHIF upstream

Guía para traer cambios de `OHIF/Viewers` (remoto `upstream`) a este fork sin perder la personalización de Visor.

## Remotos

| Remoto     | URL                                          | Uso                          |
| ---------- | -------------------------------------------- | ---------------------------- |
| `origin`   | `https://github.com/viewmedonline/ohif_custom_vm.git` | Tu fork. Aquí se hace push. |
| `upstream` | `https://github.com/OHIF/Viewers.git`        | Solo lectura. Nunca push.    |

Verificar:

```bash
git remote -v
```

Si falta `upstream`:

```bash
git remote add upstream https://github.com/OHIF/Viewers.git
```

## Principios

1. **Nunca mergear upstream directo en la rama estable.** Siempre en una rama `sync/upstream-<version>`.
2. **Nunca reescribir historia publicada.** Sin `rebase` ni `push --force` sobre `master`/`develop`.
3. **Sincronizar seguido** (por release beta de OHIF), no cada varios meses. Los conflictos crecen con el tiempo.
4. **Mantener la personalización fuera de `platform/`.** Lo propio va en `extensions/` y `modes/` propios. Cada archivo de `platform/` tocado es un posible conflicto futuro.

## Flujo

Base de referencia: la rama estable (hoy `master`). Ajustar `BASE` si cambia la regla de ramas del equipo.

```bash
BASE=master
VERSION=3.14            # versión de OHIF que vas a integrar
```

### 1. Traer upstream sin tocar tu rama

```bash
git fetch upstream
git log --oneline $BASE..upstream/master | wc -l          # commits nuevos en upstream
git show upstream/master:platform/app/package.json | rg '"version"'
```

### 2. Actualizar la base

Antes de sincronizar, tu base debe tener lo que ya se publicó en `origin`:

```bash
git switch $BASE
git pull origin $BASE
```

### 3. Crear la rama de sincronización

```bash
git switch -c sync/upstream-$VERSION $BASE
```

### 4. Previsualizar conflictos (opcional, no toca el árbol)

```bash
git merge-tree --write-tree $BASE upstream/master > /tmp/mt.txt; echo $?
rg '^CONFLICT' /tmp/mt.txt | wc -l
rm -f /tmp/mt.txt
```

Exit `0` = merge limpio. Exit `1` = hay conflictos; cuéntalos antes de empezar.

### 5. Mergear upstream

```bash
git merge --no-ff upstream/master
```

Resolver conflictos con esta política:

- **Código genérico de OHIF:** tomar la versión de upstream (`git checkout --theirs <file>`).
- **Personalización de Visor:** reaplicar encima de upstream. Usar `git diff <ancestro> $BASE -- <file>` para ver exactamente qué cambiamos nosotros.
- **Archivos eliminados por nosotros** (CI de GitHub, Netlify, `.env` versionado): mantener eliminados salvo decisión explícita.
- **Lockfile:** upstream usa `pnpm-lock.yaml`. Si añadiste dependencias propias, regenera el lockfile (ver paso 6).

Para no repetir la misma resolución en cada sincronización:

```bash
git config rerere.enabled true
```

### 6. Dependencias y lockfile

```bash
pnpm install --lockfile-only --no-frozen-lockfile   # solo si cambió package.json propio
pnpm install --frozen-lockfile                      # verificación final
```

`pnpm-workspace.yaml` fija `frozenLockfile: true`, por eso el primer comando necesita `--no-frozen-lockfile`.

### 7. Validar

```bash
pnpm --filter @ohif/app run build:dev
```

Build sin errores es el mínimo. Luego prueba manualmente con `pnpm dev`:

- [ ] Visor PDF propio (`extensions/dicom-pdf`) abre un PDF y cae al fallback `<object>` si pdf.js falla.
- [ ] Workaround de pan/zoom en CPU (`LegacyViewportBackend`) con `useCPURendering`.
- [ ] Segmentación unificada en `modes/longitudinal`.
- [ ] Orden de toolbar (`rotate-right`, `Magnify` en `primary`).
- [ ] Título "Visor Viewmed" y color de marca `#f16c78`.
- [ ] Proxy `/dicomweb` y `host: 0.0.0.0` del dev server.
- [ ] Lista de estudios y botón "About ViewMed".

Typecheck completo (`pnpm exec tsc -p tsconfig.json --outDir <tmp>`) hoy tiene errores de entorno no relacionados. Compara contra el resultado anterior, no lo uses como cero absoluto.

### 8. Integrar a la base y publicar

```bash
git switch $BASE
git merge --no-ff sync/upstream-$VERSION
git push origin $BASE
```

Si la validación falla, no mergees a `$BASE`. Corrige en `sync/upstream-$VERSION` y repite el paso 7.

## Después de sincronizar

- Registra en `docs/` o en el mensaje del merge qué versión de upstream quedó integrada.
- Si descubres una personalización nueva que se perdió, añádela a la checklist del paso 7.
- Borra la rama de sincronización solo después de haberla mergeado y publicado.

## Referencia rápida

```bash
git fetch upstream
git switch master && git pull origin master
git switch -c sync/upstream-3.14 master
git merge --no-ff upstream/master
# resolver conflictos, validar
pnpm --filter @ohif/app run build:dev
git switch master && git merge --no-ff sync/upstream-3.14
git push origin master
```
