# CLAUDE.md — AI Assistant Guide for ObsiNotion-Sync

## Project Overview

**ObsiNotion-Sync** is a bidirectional synchronization Obsidian plugin that keeps Obsidian markdown files and Notion database pages in sync. It is written entirely in TypeScript and uses the Notion API SDK.

- **Author:** Andrew Slifkin
- **Plugin ID:** `obsinotion-sync`
- **Min Obsidian Version:** 0.15.0
- **License:** MIT

---

## Repository Structure

```
ObsiNotion-Sync/
├── main.ts                        # Plugin entry point & lifecycle (Plugin class)
├── manifest.json                  # Obsidian plugin metadata
├── versions.json                  # Version → min Obsidian version mapping
├── package.json                   # npm scripts, dependencies
├── tsconfig.json                  # TypeScript compiler config
├── esbuild.config.mjs             # esbuild bundler config
├── prd.md                         # Product requirements document
├── README.md                      # End-user documentation
└── src/
    ├── settings.ts                # Settings interface & DEFAULT_SETTINGS
    ├── types.ts                   # All shared TypeScript types & interfaces
    ├── services/
    │   ├── NotionService.ts       # Notion API client (744 lines)
    │   ├── ObsidianService.ts     # Vault read/write/watch (228 lines)
    │   └── RateLimiter.ts         # Token-bucket rate limiter (52 lines)
    ├── sync/
    │   └── SyncManager.ts         # Core sync engine & orchestration (774 lines)
    ├── ui/
    │   ├── StatusView.ts          # ItemView dashboard (339 lines)
    │   └── SyncSettingsTab.ts     # PluginSettingTab UI (918 lines)
    └── utils/
        └── FileNameGenerator.ts   # Template-based filename generator (179 lines)
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language | TypeScript 4.7.4 |
| Runtime | Obsidian (Electron/Node.js) |
| Bundler | esbuild ^0.25.12 |
| External API | Notion API (`@notionhq/client` ^2.2.15) |
| Type checking | tsc (strict mode) |
| Linting | ESLint + TypeScript ESLint |

There is **no test framework** configured — the project has no unit or integration tests yet.

---

## Development Workflow

### Commands

```bash
npm run dev       # Watch mode — rebuild on file change, inline source maps
npm run build     # Production build: tsc type-check then esbuild bundle → main.js
npm run version   # Bump version in manifest.json, package.json, versions.json
```

### Installing the Plugin Locally

Copy or symlink the repo into your vault's `.obsidian/plugins/obsinotion-sync/` directory. The compiled `main.js`, `manifest.json`, and `styles.css` (if any) must be present there.

### Build Artifacts

- `main.js` — compiled plugin bundle (excluded from git via `.gitignore`)
- `.obsidian/` — excluded from git

---

## Architecture

### Service Layer Pattern

The codebase follows a clear three-layer architecture:

```
main.ts (Plugin lifecycle)
    ↓ initializes
Services: NotionService, ObsidianService, RateLimiter
    ↓ used by
SyncManager (business logic / orchestration)
    ↓ drives
UI: StatusView, SyncSettingsTab
```

All service instances are created in `main.ts` and passed to `SyncManager` and the UI components.

### Data Flow

1. **ObsidianService** watches vault events (create, modify, delete, rename) and scans folders.
2. **SyncManager** compares content hashes and timestamps to detect changes and conflicts.
3. **NotionService** performs all Notion API calls (query, create, update pages/blocks).
4. **RateLimiter** throttles Notion API calls to ≤2 req/s with exponential backoff.
5. Sync state is persisted to `.obsidian/notion-sync-items.json` (a JSON array of `SyncItem`).
6. Activity log is in-memory (last 100 items).

### Key Types (`src/types.ts`)

| Type | Purpose |
|---|---|
| `ObsidianPage` | Local markdown file with frontmatter |
| `NotionPage` | Notion database page |
| `SyncItem` | Linking record (obsidian path ↔ notion page ID + hashes) |
| `DatabaseMapping` | User-configured folder-to-database mapping |
| `Change` | Detected modification on either side |
| `Conflict` | A detected conflict with resolution options |
| `SyncStatus` | Overall state (lastSync, counts, activity, conflicts) |
| `SyncError` / `SyncErrorType` | Typed error class for sync failures |

### Settings (`src/settings.ts`)

Key settings fields and their defaults:

| Field | Default | Description |
|---|---|---|
| `notionToken` | `""` | Notion integration API key |
| `databaseMappings` | `[]` | Array of `DatabaseMapping` |
| `syncInterval` | `5` | Auto-sync interval (minutes) |
| `conflictResolution` | `"ask"` | Strategy: ask / notion / obsidian / timestamp |
| `fileNameTemplate` | `"{title}"` | Template for new filenames |
| `dateField` | `"created"` | Which date to use in `{date}` placeholder |

---

## Key Implementation Details

### Notion API in Electron

`NotionService` uses a **custom Node.js `https`/`http` fetch adapter** instead of the browser `fetch` API. This is required because Obsidian runs in Electron and CORS restrictions would block browser-style requests to the Notion API.

### Rate Limiting

`RateLimiter` implements a simple queue with configurable limit (default 2 req/s). All Notion API calls go through it. On `429` responses, it reads the `Retry-After` header and waits accordingly.

### Content Hashing

Both `NotionService` and `ObsidianService` expose `hashContent()` methods. `SyncManager` stores hashes in `SyncItem` records to detect which side changed since last sync.

### Conflict Resolution Strategies

Configured via `conflictResolution` setting:
- `"ask"` — surface conflict in StatusView for user to resolve
- `"notion"` — Notion always wins
- `"obsidian"` — Obsidian always wins
- `"timestamp"` — most-recently-modified wins

### Markdown ↔ Notion Blocks

`NotionService` converts:
- Markdown headings → `heading_1/2/3` blocks
- Paragraph text → `paragraph` blocks
- Unordered/ordered lists → `bulleted_list_item` / `numbered_list_item` blocks
- Notion blocks → back to markdown on read

Complex markdown features (tables, code blocks, nested lists) have limited support in the current MVP.

### File Naming Templates (`src/utils/FileNameGenerator.ts`)

Supported placeholders:

| Placeholder | Example Output |
|---|---|
| `{title}` | `My Note` |
| `{title:slug}` | `my-note` |
| `{title:snake}` | `my_note` |
| `{date}` | `2024-01-15` |
| `{date:MM-DD-YYYY}` | `01-15-2024` |
| `{number}` | `42` |
| `{number:000}` | `042` |

---

## Conventions & Coding Standards

### TypeScript

- **Strict mode** is on (`strict: true`, `noImplicitAny: true`, `strictNullChecks: true`).
- All public service methods should be `async` and return `Promise<T>`.
- Use the shared types from `src/types.ts` — do not define one-off inline interfaces.
- Custom errors should use or extend `SyncError` with an appropriate `SyncErrorType`.

### File Organization

- Business logic goes in `src/sync/`.
- All external API interactions go in `src/services/`.
- Obsidian UI components go in `src/ui/`.
- Pure utility functions go in `src/utils/`.
- Do not add business logic directly to `main.ts`; keep it as a thin bootstrap.

### Obsidian Plugin API

- Use `this.app.vault` via `ObsidianService` — never access the vault directly from `SyncManager` or UI.
- Register event listeners and intervals via Obsidian's `this.registerEvent()` and `this.registerInterval()` so they are automatically cleaned up on `onunload`.
- Persist plugin data with `this.loadData()` / `this.saveData()` (wraps `.obsidian/data.json`).
- Sync items are stored separately in `.obsidian/notion-sync-items.json` via `vault.adapter`.

### Notion API

- All Notion calls must go through `RateLimiter.schedule()`.
- Always handle `APIResponseError` from `@notionhq/client` and wrap in `SyncError`.
- When reading pages, use pagination (`start_cursor`) to handle large databases.

### UI

- `StatusView` auto-refreshes every 2 s during sync, 30 s otherwise — avoid heavy computation in render loops.
- `SyncSettingsTab` uses standard Obsidian `Setting` builder API.
- Do not use `innerHTML` with unsanitized user data.

---

## Known Limitations (MVP)

- Block-level sync is basic — complex markdown (tables, code blocks, nested lists) may not round-trip perfectly.
- Manual conflict resolution UI in `StatusView` is partially implemented ("coming soon").
- No automated test suite exists.
- Mobile support is declared in `manifest.json` but untested.

---

## Adding New Features — Checklist

1. Define any new types in `src/types.ts`.
2. Add settings fields (with defaults) in `src/settings.ts` → update `DEFAULT_SETTINGS`.
3. Implement API interactions in `src/services/NotionService.ts` or `ObsidianService.ts`.
4. Wire orchestration logic in `src/sync/SyncManager.ts`.
5. Expose configuration in `src/ui/SyncSettingsTab.ts`.
6. Surface status/results in `src/ui/StatusView.ts` if user-visible.
7. Run `npm run build` and verify no TypeScript errors before committing.

---

## Environment Variables / Secrets

The Notion API token is stored in plugin settings (Obsidian's encrypted data store). It is **never** committed to the repository. Do not add `.env` files.

---

## Git Conventions

- Branches: `claude/<description>-<session-id>` for AI-assisted branches.
- Commit messages: imperative mood, concise, e.g. `Add conflict resolution UI`, `Fix rate limiter backoff`.
- The compiled `main.js` is **not** committed (in `.gitignore`).
