# Obsidian Notion Sync

A bidirectional synchronization plugin for Obsidian that automatically maintains data consistency between Obsidian markdown files and Notion database pages.

## Features

- **Automatic Two-Way Sync**: Automatically syncs changes between Obsidian and Notion
- **Configurable Database Mappings**: Map Obsidian folders to Notion databases with custom field mappings
- **Conflict Detection**: Detects and handles conflicts when both platforms have changes
- **Status Dashboard**: View sync status, conflicts, and recent activity
- **Rate Limiting**: Built-in rate limiting to respect Notion API limits

## Installation

1. Clone this repository into your Obsidian vault's `.obsidian/plugins/` directory:
   ```bash
   cd /path/to/your/vault/.obsidian/plugins/
   git clone <repository-url> obsidian-notion-sync
   ```

2. Install dependencies:
   ```bash
   cd obsidian-notion-sync
   npm install
   ```

3. Build the plugin:
   ```bash
   npm run build
   ```

4. Enable the plugin in Obsidian:
   - Open Obsidian Settings
   - Go to Community Plugins
   - Enable "Obsidian Notion Sync"

## Setup

### 1. Get Notion API Token

1. Go to [Notion Integrations](https://www.notion.so/my-integrations)
2. Click "New integration"
3. Give it a name and select your workspace
4. Copy the "Internal Integration Token" (starts with `secret_`)

### 2. Configure Database Access

1. Open your Notion database
2. Click the "..." menu in the top right
3. Select "Add connections" or "Connections"
4. Add your integration

### 3. Configure Plugin Settings

1. Open Obsidian Settings
2. Go to "Obsidian Notion Sync" settings
3. Enter your Notion API token
4. Add database mappings:
   - **Database ID**: The ID of your Notion database (found in the database URL)
   - **Obsidian Folder**: The folder path in your vault to sync
   - **Title Field**: The Notion property name for the title
   - **Tags Field** (optional): The Notion property name for tags
   - **Property Mappings**: Map Obsidian frontmatter keys to Notion properties

### 4. Database ID Format

The database ID is found in your Notion database URL:
```
https://www.notion.so/workspace/DATABASE_ID?v=...
```

Copy the `DATABASE_ID` part (32 characters, may include hyphens).

## Usage

### Automatic Sync

The plugin automatically syncs changes at the configured interval (default: 5 minutes). You can adjust this in settings.

### Manual Sync

- Use the command palette: "Sync Now"
- Or click "Sync Now" in the Status View

### Status View

Open the Status View to see:
- Overall sync status
- Number of items tracked
- Conflicts requiring attention
- Recent sync activity

Access via:
- Command palette: "Open Sync Status"
- Or manually open the view from the right sidebar

## Conflict Resolution

When conflicts are detected (both platforms have changes), the plugin uses your configured conflict resolution strategy:

- **Always ask user**: Conflicts are flagged for manual resolution (coming soon)
- **Prefer Notion version**: Notion changes take precedence
- **Prefer Obsidian version**: Obsidian changes take precedence
- **Use most recent**: The most recently modified version wins

## Development

### Project Structure

```
obsidian-notion-sync/
├── main.ts                 # Plugin entry point
├── src/
│   ├── services/          # Notion and Obsidian service layers
│   ├── sync/              # Sync engine and conflict resolution
│   ├── ui/                # Settings tab and status view
│   ├── types.ts           # TypeScript type definitions
│   └── settings.ts        # Settings management
├── manifest.json          # Plugin manifest
├── package.json           # Dependencies
└── tsconfig.json          # TypeScript configuration
```

### Building

```bash
npm run build
```

### Development Mode

```bash
npm run dev
```

This will watch for changes and rebuild automatically.

## Limitations (MVP)

- Basic markdown conversion (headings, paragraphs, lists)
- Simple conflict resolution strategies
- Manual conflict resolution UI coming soon
- Limited block type support in Notion

## Troubleshooting

### Sync Not Working

1. Check that your Notion API token is correct
2. Verify database access permissions
3. Check the Status View for error messages
4. Review the browser console for detailed errors

### Authentication Errors

- Ensure your Notion integration has access to the database
- Verify the API token is correct
- Check that the token hasn't expired

### Rate Limiting

The plugin includes rate limiting (3 requests/second). If you see rate limit errors:
- The plugin will automatically retry
- Consider increasing the sync interval in settings

## License

MIT

## Contributing

Contributions welcome! Please open an issue or submit a pull request.

