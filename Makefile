GO ?= go
COMPOSE ?= $(shell command -v docker >/dev/null 2>&1 && echo docker compose || echo podman compose) -f deploy/compose/docker-compose.yml
DATABASE_URL ?= postgres://oms:oms@localhost:5432/oms?sslmode=disable

E2E_DATABASE_URL ?= postgres://oms:oms@localhost:5432/oms_e2e?sslmode=disable

.PHONY: up down ps db-up db-down test model migrate run build web e2e lan lan-down lan-certs lan-reset-keycloak lan-services lan-app guide-shots guide help

# Full dev stack: postgres, migrate, app, keycloak, mailpit.
up:
	$(COMPOSE) up -d --build --wait

down:
	$(COMPOSE) down

ps:
	$(COMPOSE) ps

db-up:
	$(COMPOSE) up -d postgres
	@until $(COMPOSE) exec -T postgres pg_isready -U oms -d oms >/dev/null 2>&1; do sleep 1; done
	@echo "postgres ready"

db-down:
	$(COMPOSE) down

# Needs the stack from `make up`: Postgres, plus Keycloak and Mailpit for the SSO and SMTP tests.
test:
	TEST_DATABASE_URL='$(DATABASE_URL)' \
	TEST_OIDC_ISSUER=http://localhost:8180/realms/oms \
	TEST_SMTP_ADDR=localhost:1025 TEST_MAILPIT_URL=http://localhost:8025 \
	$(GO) test ./...

# Model-checks internal/live/EventLog.model and internal/store/DependencyLoops.model
# with TLC, and replays traces of the real event log (docs/VERIFICATION.md). Needs Java 11 or later and Postgres.
TLA2TOOLS := $(CURDIR)/.cache/tla2tools-1.7.4.jar
TLA2TOOLS_SHA256 := 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88

$(TLA2TOOLS):
	mkdir -p $(@D)
	curl -fsSL --retry 3 -o $@.tmp https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar
	echo '$(TLA2TOOLS_SHA256)  $@.tmp' | sha256sum -c -
	mv $@.tmp $@

model: $(TLA2TOOLS)
	TEST_DATABASE_URL='$(DATABASE_URL)' TLA2TOOLS_JAR='$(TLA2TOOLS)' \
	$(GO) test -count=1 -run '^Test(EventLog|DependencyLoops)' ./internal/httpapi

migrate:
	OMS_DATABASE_URL='$(DATABASE_URL)' $(GO) run ./cmd/oh-my-story migrate

run:
	OMS_DATABASE_URL='$(DATABASE_URL)' $(GO) run ./cmd/oh-my-story serve

web/node_modules: web/package-lock.json
	cd web && npm ci
	@touch $@

# The web app, built into web/dist for the binary to embed.
web: web/node_modules
	cd web && npm run build

build: web
	CGO_ENABLED=0 $(GO) build -o bin/oh-my-story ./cmd/oh-my-story

# Browser tests: the built binary on localhost:18080 with a fresh database,
# against the compose Keycloak and Mailpit (make up).
e2e: build
	CGO_ENABLED=0 $(GO) build -o bin/fake-jira ./cmd/fake-jira
	$(COMPOSE) exec -T postgres psql -q -U oms -d oms -c 'DROP DATABASE IF EXISTS oms_e2e WITH (FORCE)' -c 'CREATE DATABASE oms_e2e'
	OMS_DATABASE_URL='$(E2E_DATABASE_URL)' bin/oh-my-story migrate
	cd web && E2E_DATABASE_URL='$(E2E_DATABASE_URL)' npx playwright test

# Try-out stack for a home network (deploy/lan): its own database and
# Keycloak, over HTTPS with a test CA, built from the working tree. LAN_HOST is
# the name people type; see docs/LAN.md.
#   make lan LAN_HOST=story.example.home
# Day to day: make lan-services once, then make lan-app to rebuild just the app.
# LAN_HTTPS_PORT is the port people reach HTTPS on (443: none in the address).
LAN_COMPOSE = $(subst deploy/compose/docker-compose.yml,deploy/lan/docker-compose.yml,$(COMPOSE))
LAN_HTTPS_PORT ?= 443
# The test PKI and secrets, outside any checkout: one stack, one set, whichever
# checkout or worktree runs make lan.
LAN_PKI_DIR ?= $(HOME)/.local/share/oh-my-story/lan-pki
LAN_BASE_URL = https://$(LAN_HOST)$(if $(filter 443,$(LAN_HTTPS_PORT)),,:$(LAN_HTTPS_PORT))

lan-certs:
	@test -n '$(LAN_HOST)' || { echo 'set LAN_HOST, e.g. make lan LAN_HOST=story.example.home'; exit 1; }
	deploy/lan/pki/make-certs.sh '$(LAN_HOST)' '$(LAN_PKI_DIR)'

LAN_ENV = LAN_HOST='$(LAN_HOST)' OMS_BASE_URL='$(LAN_BASE_URL)' LAN_PKI_DIR='$(LAN_PKI_DIR)'
LAN_SERVICES = postgres keycloak mailpit proxy

# Everything: the supporting services, then the app.
lan: lan-services lan-app

# The supporting services (Postgres, Keycloak, Mailpit, the HTTPS proxy). Start
# them once and leave them running; running this again leaves running ones be.
lan-services: lan-certs
	$(LAN_ENV) $(LAN_COMPOSE) up -d --wait $(LAN_SERVICES)

# Rebuilds oh-my-story from this checkout, migrates, and replaces only the app
# container; the supporting services keep running.
lan-app: lan-certs
	$(LAN_ENV) $(LAN_COMPOSE) build migrate
	$(LAN_ENV) $(LAN_COMPOSE) run --rm --no-deps migrate
	$(LAN_ENV) $(LAN_COMPOSE) up -d --no-deps --force-recreate --wait app

lan-down:
	LAN_HOST=unused OMS_BASE_URL=unused LAN_PKI_DIR='$(LAN_PKI_DIR)' $(LAN_COMPOSE) down

# Forgets the LAN Keycloak's data (users, sessions, changes made in its admin
# console); the next make lan imports the realm afresh.
lan-reset-keycloak:
	LAN_HOST=unused OMS_BASE_URL=unused LAN_PKI_DIR='$(LAN_PKI_DIR)' $(LAN_COMPOSE) rm -sf keycloak
	podman volume rm -f oh-my-story-lan_kcdata

# Screenshots for the user guide (guide/images), from a seeded demo workspace
# on a fresh database. Needs the dev stack (make up), like make e2e.
guide-shots: build
	$(COMPOSE) exec -T postgres psql -q -U oms -d oms -c 'DROP DATABASE IF EXISTS oms_e2e WITH (FORCE)' -c 'CREATE DATABASE oms_e2e'
	OMS_DATABASE_URL='$(E2E_DATABASE_URL)' bin/oh-my-story migrate
	cd web && GUIDE_SHOTS=1 E2E_DATABASE_URL='$(E2E_DATABASE_URL)' npx playwright test guide.spec.ts

# The user guide and API reference, built into site/ (see mkdocs.yml). Needs
# mkdocs-material (guide-requirements.txt) and Node; or run
#   uvx --with-requirements guide-requirements.txt mkdocs serve
# after the first build for a live preview.
MKDOCS ?= mkdocs
guide:
	npx --yes @redocly/cli@2.72.1 build-docs api/openapi.yaml --inlineBundle -o guide/api/index.html --title "Oh My Story API"
	$(MKDOCS) build

# The guide for the binary to embed at /help (web/help). Optional for a local
# build: without it /help says the guide isn't built. The image always has it.
help: export GUIDE_REPO_URL =
help: export GUIDE_EDIT_URI =
help: guide
	find web/help -mindepth 1 ! -name .gitkeep -delete
	cp -r site/. web/help/
	find web/help -name '*.map' -delete
