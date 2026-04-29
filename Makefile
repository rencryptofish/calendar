.DEFAULT_GOAL := help

.PHONY: help install dev build run install-app typecheck clean

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install npm dependencies (runs electron-rebuild via postinstall)
	npm install

dev: ## Start the app in development mode with hot reload
	npm run dev

build: ## Build and package a signed Calendar.app into release/mac-arm64/
	npm run dist

run: ## Open the packaged app (requires `make build` first)
	open release/mac-arm64/Calendar.app

install-app: build ## Build and install Calendar.app into /Applications (replaces existing)
	rm -rf /Applications/Calendar.app
	cp -R release/mac-arm64/Calendar.app /Applications/Calendar.app
	@echo "Installed Calendar.app to /Applications"

typecheck: ## Type-check main, preload, and renderer
	npm run typecheck

clean: ## Remove build output (out/, release/)
	rm -rf out release
