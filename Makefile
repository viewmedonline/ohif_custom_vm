APP_CONFIG ?= config/viewmed.js
PUBLIC_URL ?= /
IMAGE ?= us-east1-docker.pkg.dev/viewmed-web/viewmed-local-services/ohif-viewer:latest
PORT ?= 80
OHIF_PORT ?= 3000

.PHONY: help install dev dev-fast dev-orthanc build build-dev docker-build docker-run docker-up docker-down test test-e2e clean

help: ## Show available commands
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies with frozen lockfile
	pnpm install --frozen-lockfile

dev: ## Start rsbuild dev server
	APP_CONFIG=$(APP_CONFIG) OHIF_PORT=$(OHIF_PORT) pnpm dev

dev-fast: ## Start rsbuild dev server
	APP_CONFIG=$(APP_CONFIG) OHIF_PORT=$(OHIF_PORT) pnpm dev:fast

dev-orthanc: ## Start dev server with local Orthanc proxy
	pnpm dev:orthanc

build: ## Production build
	APP_CONFIG=$(APP_CONFIG) PUBLIC_URL=$(PUBLIC_URL) pnpm build

build-dev: ## Development build
	APP_CONFIG=$(APP_CONFIG) PUBLIC_URL=$(PUBLIC_URL) pnpm build:dev

docker-build: ## Build Docker image with BuildKit enabled
	DOCKER_BUILDKIT=1 docker build --build-arg APP_CONFIG=$(APP_CONFIG) --build-arg PUBLIC_URL=$(PUBLIC_URL) -t $(IMAGE) .

docker-run: ## Run Docker image locally
	docker run --rm -p $(PORT):80 $(IMAGE)

docker-up: ## Start docker compose stack
	DOCKER_BUILDKIT=1 docker compose up --build -d

docker-down: ## Stop docker compose stack
	docker compose down

test: ## Run unit tests
	pnpm test:unit

test-e2e: ## Run Playwright e2e tests
	pnpm test:e2e

clean: ## Clean build artifacts
	pnpm clean
