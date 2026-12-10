# OHIF Viewer — Agent Quick Reference

> Medical imaging web viewer monorepo. React + Cornerstone3D. Lerna + pnpm workspaces.

## Project Structure

```
platform/           # Core platform packages
├── app/            # Main PWA entry point (rsbuild)
├── core/           # Business logic, DICOMWeb, services
├── ui/             # React component library (legacy)
├── ui-next/        # React component library (new)
└── i18n/           # Internationalization

extensions/         # Feature extensions
├── cornerstone/    # Image rendering via Cornerstone3D
├── cornerstone-dicom-*
├── default/        # Basic datasources, panels
├── dicom-pdf/
├── dicom-video/
└── ...

modes/              # Application modes (workflow configurations)
├── basic/
├── longitudinal/   # Measurement tracking
├── tmtv/           # Total Metabolic Tumor Volume
├── microscopy/
└── ...
```

## Quick Commands

| Command | Purpose |
|---------|---------|
| `pnpm install --frozen-lockfile` | Install deps (required first step) |
| `pnpm dev` | Start dev server (rsbuild) at localhost:3000 |
| `pnpm dev:fast` | Dev server via rsbuild with `rsbuild.config.ts` (same tooling as `pnpm dev`) |
| `pnpm dev:orthanc` | Dev with local Orthanc PACS proxy |
| `pnpm build` | Production build → `platform/app/dist` |
| `pnpm test:unit` | Jest tests across all packages |
| `pnpm test:e2e` | Playwright tests |
| `pnpm test:e2e:ui` | Playwright interactive UI mode |
| `pnpm test:e2e:headed` | Playwright headed mode for debugging |

## Testing

**Unit Tests (Jest)**
- Config: `jest.config.js` (root), `jest.config.base.js` (shared)
- Pattern: `src/**/*.test.{js,ts}` next to source files
- Run single package: `cd platform/core && pnpm test:unit`

**E2E Tests (Playwright)**
- Config: `playwright.config.ts` (root)
- Tests: `tests/*.spec.ts`
- Uses `data-cy` attribute for selectors (configured in playwright.config.ts)
- Requires test data: `pnpm test:data` (git submodule)
- Snapshots: `tests/screenshots/`

## Key Technologies

- **Node**: 18+ (see `.node-version` for exact: 20.9.0)
- **Package Manager**: pnpm (workspaces; version pinned by `packageManager` in the root `package.json`)
- **Monorepo**: Lerna + pnpm workspaces
- **Build**: Rsbuild for dev and production (webpack was removed in OHIF 3.14)
- **Test**: Jest (unit), Playwright (e2e), Cypress (legacy e2e)
- **Image Rendering**: Cornerstone3D (@cornerstonejs/core, @cornerstonejs/tools)
- **UI**: React 18, TailwindCSS, Zustand (state)
- **DICOM**: dcmjs, dicom-parser, @cornerstonejs/dicom-image-loader

## Development Workflow

1. **Install**: `pnpm install --frozen-lockfile`
2. **Dev**: `pnpm dev` (rsbuild)
3. **Test**: `pnpm test:unit` (Jest) or `pnpm test:e2e` (Playwright)
4. **Build**: `pnpm build` → outputs to `platform/app/dist`

## Important File Locations

| Purpose | Path |
|---------|------|
| App entry | `platform/app/src/index.js` |
| App init | `platform/app/src/appInit.js` |
| Core exports | `platform/core/src/index.ts` |
| Rsbuild config | `rsbuild.config.ts` (root) |
| TypeScript paths | `tsconfig.json` (root) |
| Jest base config | `jest.config.base.js` (root) |
| Playwright config | `playwright.config.ts` (root) |

## TypeScript Path Aliases

```json
"@ohif/core" → "platform/core/src"
"@ohif/ui" → "platform/ui/src"
"@ohif/ui-next" → "platform/ui-next/src"
"@ohif/i18n" → "platform/i18n/src"
"@state" → "platform/app/src/state"
"@ohif/extension-*" → "extensions/*/src"
```

## Lint & Format

- **ESLint**: `.eslintrc.json` — extends react-app, typescript, prettier
- **Prettier**: `.prettierrc` — singleQuote, trailingComma: es5, printWidth: 100
- **Plugins**: prettier-plugin-tailwindcss for Tailwind class sorting

## Testing Tips

- **E2E tests need the dev server**: Playwright config auto-starts server on :3335
- **Test data**: Run `pnpm test:data` to populate `testdata/` submodule
- **Update snapshots**: `pnpm test:e2e:update`
- **Debug e2e**: `pnpm test:e2e:debug` (Playwright inspector)

## Build Variants

| Command | Config | Use Case |
|---------|--------|----------|
| `pnpm build` | `config/default.js` | Default production |
| `pnpm build:dev` | development | Dev build |
| `pnpm build:ci` | `config/netlify.js` | CI/Netlify deploy |
| `pnpm build:demo` | `config/demo.js` | Demo site |

## Docker

```bash
# Build image
docker build -t ohif/viewer:latest .

# Run with custom config
docker run -p 80:80 -e APP_CONFIG=/config/myconfig.js ohif/viewer:latest
```

## Cornerstone3D Integration

This repo consumes `@cornerstonejs/*` packages. For cross-repo development:

```bash
# Link local CS3D (after cloning to libs/@cornerstonejs)
pnpm cs3d:link

# Unlink when done
pnpm cs3d:unlink
```

CI supports testing against CS3D branches via `ohif-integration` label + `CS3D_REF: branch-name` in PR body.

## Common Gotchas

- **Always use frozen-lockfile**: `pnpm install --frozen-lockfile` (security requirement; `pnpm-workspace.yaml` sets `frozenLockfile: true`)
- **Memory issues**: Dev and build scripts set `NODE_OPTIONS` with large heap limits (see `platform/app/package.json`)
- **Bundler**: Rsbuild is the only bundler; `rsbuild.config.ts` at the root configures dev server and build
- **Modes vs Extensions**: Modes = workflow configs, Extensions = feature implementations
- **Lerna versioning**: Single version across all packages (see `lerna.json`)

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `APP_CONFIG` | Path to config file (e.g., `config/orthanc.js`) |
| `PUBLIC_URL` | Base URL path (default: `/`) |
| `NODE_ENV` | `development` or `production` |
| `OHIF_PORT` | Dev server port (default: 3000) |
| `PROXY_TARGET` | DICOMweb proxy target for local PACS |

## Docs

- Sync with OHIF upstream (fork workflow): `docs/sync-upstream.md`
- Main docs: https://docs.ohif.org/
- Architecture: https://docs.ohif.org/architecture/
- Live demo: https://viewer.ohif.org/
- Component library: https://ui.ohif.org/
