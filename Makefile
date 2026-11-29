.DEFAULT_GOAL := help
.PHONY: help deps build dev test test-obsidian demos docs-check lint lint-fix check install release

# 原样导出路径，避免将空格或特殊字符插入 shell 命令。
export CODE_TAB_VAULT := $(value vault)

help:
	@node scripts/install.mjs --help

deps:
	npm ci

build:
	npm run build

dev:
	npm run dev

test:
	npm test

test-obsidian:
	npm run test:obsidian

demos:
	npm run demo:record

docs-check:
	npm run docs:check

lint:
	npm run lint

lint-fix:
	npm run lint:fix

check:
	npm test
	npm run build
	npm run lint:check
	npm run docs:check

install:
	node scripts/install.mjs

release: check
	node scripts/release.mjs
