# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Watch mode with inline source maps (for local plugin development)
npm run build    # tsc type-check + esbuild bundle → main.js (production)
npm run version  # Bump version across manifest.json, package.json, versions.json
```

There is no test framework — no tests exist yet.

To lint, run `npx eslint` directly (ESLint + TypeScript ESLint are configured but no lint script is defined in package.json).

## Architecture

This is an Obsidian plugin. The compiled output (`main.js`) must be placed in a vault's `.obsidian/plugins/obsinotion-sync/` alongside `manifest.json`. The plugin class in `main.ts` is the Obsidian entry point.

### Service Layer

All instances are created in `main.ts` and injected downward:

```
main.ts → creates → NotionService, ObsidianService, RateLimiter
                  → passes to → SyncManager
                              → passes to → StatusView, SyncSettingsTab
```

`SyncManager` is the only orchestrator — it owns the sync loop, change detection, and conflict resolution. Neither UI component contains business logic.

### Sync State

`SyncItem` is the linking record that ties an Obsidian file path to a Notion page ID, storing content hashes from both sides. The full array is persisted to `.obsidian/notion-sync-items.json` (read/written via `vault.adapter`, not Obsidian's `loadData`/`saveData`). Change detection works by comparing current hashes against stored ones — no timestamps from the filesystem are trusted.

### Notion API in Electron

`NotionService` uses a custom Node.js `https`/`http` fetch adapter (not browser `fetch`). This is intentional — Obsidian's Electron environment blocks CORS requests to external APIs when using the browser fetch API.

All Notion API calls are routed through `RateLimiter.schedule()` before execution. Never call the Notion client directly.

### Content Conversion

`NotionService` handles bidirectional conversion between markdown and Notion block arrays. Currently supported: headings, paragraphs, bulleted/numbered lists. Tables, code blocks, and nested lists are not fully supported.

### Adding Features

- New types → `src/types.ts`
- New settings → `src/settings.ts` `DEFAULT_SETTINGS` (settings persist via `this.loadData()`/`this.saveData()` in `main.ts`)
- Notion API calls → `src/services/NotionService.ts`, always through `RateLimiter`
- Vault operations → `src/services/ObsidianService.ts`
- Sync/conflict logic → `src/sync/SyncManager.ts`
- `main.ts` should remain a thin bootstrap only
