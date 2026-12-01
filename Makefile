# Keyloop Unified Service Scheduler - developer commands. Run `make` or `make help` for the list.
# Requires: Docker (Compose v2), Node.js >= 20 for local/test targets, curl.

# Recipes are POSIX sh. On Windows, run them with Git Bash even when make is called from PowerShell or cmd.
ifeq ($(OS),Windows_NT)
  ifneq ($(wildcard C:/PROGRA~1/Git/bin/bash.exe),)
    SHELL := C:/PROGRA~1/Git/bin/bash.exe
    BASH  := C:/PROGRA~1/Git/bin/bash.exe
  endif
endif

BASH      ?= bash
COMPOSE   := docker compose
API_URL   := http://localhost:3000
DB_CLI    := node dist/infrastructure/database/db.cli.js

.DEFAULT_GOAL := help
.PHONY: help start stop restart reset seed logs ps wait start-obs dev infra install build typecheck \
        test test-unit test-int openapi race race-bay redis-monitor mutation clean clear

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

# --- Run with Docker -------------------------------------------------------

start: ## Build and start API + PostgreSQL + Redis, wait for health, load demo data
	$(COMPOSE) up -d --build
	@$(MAKE) --no-print-directory wait
	@$(MAKE) --no-print-directory seed
	@echo "API: $(API_URL)  |  Swagger: $(API_URL)/docs  |  Metrics: $(API_URL)/metrics"

start-obs: ## Same as start, plus logs (Loki + Grafana) and traces (Jaeger)
	OTEL_ENABLED=true $(COMPOSE) --profile observability up -d --build
	@$(MAKE) --no-print-directory wait
	@$(MAKE) --no-print-directory seed
	@echo "API: $(API_URL)  |  Swagger: $(API_URL)/docs"
	@echo "Logs (Grafana): http://localhost:3001  |  Traces (Jaeger): http://localhost:16686"

stop: ## Stop and remove containers (database data is kept)
	$(COMPOSE) --profile observability down

restart: stop start ## Stop, then start again

reset: ## Wipe database and log data (volumes), then start fresh with demo data
	$(COMPOSE) --profile observability down -v
	@$(MAKE) --no-print-directory start

seed: ## Load demo data (idempotent)
	$(COMPOSE) exec api $(DB_CLI) seed

logs: ## Follow API logs
	$(COMPOSE) logs -f api

ps: ## Show container status
	$(COMPOSE) ps

wait:
	@echo "Waiting for $(API_URL)/health ..."
	@i=0; until curl -sf $(API_URL)/health > /dev/null; do \
		i=$$((i+1)); if [ $$i -ge 60 ]; then echo "API not healthy after 60s"; $(COMPOSE) logs --tail 50 api; exit 1; fi; \
		sleep 1; done; echo "API is healthy"

# --- Local development -----------------------------------------------------

install: ## Install npm dependencies
	npm ci

infra: ## Start only PostgreSQL + Redis (for local dev and debugging)
	$(COMPOSE) up -d postgres redis

dev: infra ## Run the API locally with ts-node against Docker PostgreSQL + Redis (needs .env)
	npm run start:dev

build: ## Compile TypeScript to dist/
	npm run build

typecheck: ## Type-check without emitting
	npm run typecheck

# --- Tests (integration tests use Testcontainers, Docker must be running) ---

test: ## Run unit + integration/concurrency tests
	npm test

test-unit: ## Run unit tests only
	npm run test:unit

test-int: ## Run integration + concurrency tests (real PostgreSQL/Redis via Testcontainers)
	npm run test:int

openapi: ## Regenerate docs/api/openapi.json from code
	npm run openapi

race: ## Race on one technician (Singapore): N requests x 2 customers, expect 1 winner (N=25)
	$(BASH) scripts/race-demo.sh technician $(or $(N),25)

race-bay: ## Race on service bays (London: 3 technicians, 2 bays): expect 2 winners, 1 NO_SERVICE_BAY_AVAILABLE (N=1)
	$(BASH) scripts/race-demo.sh bay $(or $(N),1)

redis-monitor: ## Live stream of Redis commands; run in a second terminal during `make race` to see the slot locks
	$(COMPOSE) exec redis redis-cli MONITOR

mutation: ## Break 5 critical rules one by one and check the tests catch each (needs PowerShell)
	pwsh -File scripts/mutation-check.ps1 || powershell -File scripts/mutation-check.ps1

# --- Cleanup -----------------------------------------------------------------

clean: ## Remove build output (dist/, coverage/)
	rm -rf dist coverage

clear: ## After review: remove containers, volumes, project images, leftover test containers, node_modules, dist
	-$(COMPOSE) --profile observability down -v --rmi all --remove-orphans
	-@ids=$$(docker ps -aq --filter "label=org.testcontainers=true"); [ -z "$$ids" ] || docker rm -f $$ids
	-@imgs=$$(docker images -q --filter "reference=testcontainers/ryuk*" --filter "reference=postgres:16-alpine" --filter "reference=redis:7-alpine"); \
		[ -z "$$imgs" ] || docker image rm -f $$imgs
	rm -rf node_modules dist coverage
	@echo "All project resources removed."
