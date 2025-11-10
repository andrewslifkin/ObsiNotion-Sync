# Obsidian–Notion Two-Way Sync Plugin: Implementation Guide

## Goal

Create a robust bidirectional synchronization plugin that automatically maintains data consistency between Obsidian markdown files and Notion database pages, enabling seamless cross-platform knowledge management workflows.

## Data Model Mapping

### Obsidian Page Structure

```
interface ObsidianPage {
  path: string;
  title: string;
  content: string;
  frontmatter: {
    tags?: string\[\];
    created?: Date;
    modified?: Date;
    \[key: string\]: any;
  };
  lastModified: Date;
  contentHash: string;
}
```

### Notion Database Page Structure

```
interface NotionPage {
  id: string;
  title: string;
  properties: {
    Title: { title: Array<{ plain_text: string }> };
    Tags: { multi_select: Array<{ name: string }> };
    Created: { created_time: string };
    Modified: { last_edited_time: string };
    \[key: string\]: any;
  };
  content: Block\[\];
  lastModified: Date;
  contentHash: string;
}
```

### Sync Item Mapping

```
interface SyncItem {
  id: string;
  obsidianPath: string;
  notionPageId: string;
  mapping: {
    titleField: string;
    contentField: string;
    tagsField?: string;
    propertyMappings: Record;
  };
  lastSync: Date;
  status: 'synced' | 'conflict' | 'pending' | 'error';
}

```

## Two-Way Sync Algorithm

### Core Sync Flow

1. **Change Detection**

  * Monitor Obsidian file modifications via filesystem watchers

  * Poll Notion API for page updates using last_edited_time

  * Compare content hashes to identify actual changes vs. metadata updates

2. **Conflict Detection**

  * Compare last sync timestamp with modification times from both platforms

  * Flag items where both platforms have changes since last sync

  * Generate conflict fingerprint based on changed sections

3. **Sync Execution**

  * Process non-conflicted items first (single-platform changes)

  * Queue conflicted items for resolution

  * Apply changes using platform-specific transformations

  * Update sync metadata and timestamps

### Step-by-Step Sync Logic

Initialization Phase

```
async function initializeSync(): Promise {
  // Load sync configuration and mappings
  const config = await loadSyncConfig();

```

`// Validate Notion API connectivity and permissions await validateNotionAccess(config.notionToken);`

`// Build initial sync item inventory await buildSyncInventory(config.mappings);`

`// Start file system watchers setupObsidianWatchers(); }`

Change Detection Cycle

```
async function detectChanges(): Promise {
const changes: ChangeSet = {
obsidianChanges: \[\],
notionChanges: \[\],
conflicts: \[\]
};
```

`// Detect Obsidian changes const obsidianItems = await scanObsidianFiles(); for (const item of obsidianItems) { const syncItem = await getSyncItem(item.path); if (item.lastModified > syncItem.lastSync) { changes.obsidianChanges.push({ syncItem, newContent: item.content, newHash: item.contentHash }); } }`

`// Detect Notion changes const notionItems = await queryNotionPages(); for (const item of notionItems) { const syncItem = await getSyncItemByNotionId(item.id); if (item.lastModified > syncItem.lastSync) { changes.notionChanges.push({ syncItem, newContent: item.content, newHash: item.contentHash }); } }`

`// Identify conflicts changes.conflicts = findConflicts(changes.obsidianChanges, changes.notionChanges);`

`return changes; } `

Conflict Detection Algorithm

```
function findConflicts(obsidianChanges: Change\[\], notionChanges: Change\[\]): Conflict\[\] {
const conflicts: Conflict\[\] = \[\];
```

`for (const obsChange of obsidianChanges) { const notionChange = notionChanges.find(n => n.syncItem.id === obsChange.syncItem.id);`

```
if (notionChange) {
  // Both platforms changed - analyze conflict type
  const conflictType = analyzeConflictType(obsChange, notionChange);
  conflicts.push({
    syncItem: obsChange.syncItem,
    obsidianVersion: obsChange,
    notionVersion: notionChange,
    type: conflictType,
    timestamp: new Date()
  });
}
```

`}`

`return conflicts; }`

`function analyzeConflictType(obsChange: Change, notionChange: Change): ConflictType { // Title conflicts if (obsChange.titleChanged && notionChange.titleChanged) { return 'title_conflict'; }`

`// Content conflicts - check for overlapping sections const obsContentSections = parseContentSections(obsChange.newContent); const notionContentSections = parseContentSections(notionChange.newContent);`

`if (hasOverlappingSectionChanges(obsContentSections, notionContentSections)) { return 'content_conflict'; }`

`// Property conflicts if (hasPropertyConflicts(obsChange.properties, notionChange.properties)) { return 'property_conflict'; }`

`return 'metadata_conflict'; } `

### Conflict Resolution

Automatic Resolution Rules

```
async function resolveConflictAutomatically(conflict: Conflict): Promise<Resolution | null> {
switch (conflict.type) {
case 'metadata_conflict':
// Auto-resolve metadata-only conflicts by merging
return mergeMetadata(conflict);
```

```
case 'additive_changes':
  // Auto-resolve when changes don't overlap
  return mergeAdditiveChanges(conflict);
  
case 'timestamp_only':
  // Resolve based on most recent content change
  return resolveByTimestamp(conflict);
  
default:
  // Require user intervention
  return null;
```

`} } `

Manual Resolution Interface

```
interface ConflictResolutionOptions {
strategy: 'accept_obsidian' | 'accept_notion' | 'manual_merge';
mergedContent?: string;
preserveMetadata: boolean;
createBackup: boolean;
}
```

`async function resolveConflictManually( conflict: Conflict, resolution: ConflictResolutionOptions ): Promise { // Create backup before resolution if (resolution.createBackup) { await createConflictBackup(conflict); }`

`// Apply resolution strategy const resolvedContent = await applyResolutionStrategy(conflict, resolution);`

`// Update both platforms await updateObsidianFile(conflict.syncItem.obsidianPath, resolvedContent.obsidian); await updateNotionPage(conflict.syncItem.notionPageId, resolvedContent.notion);`

`// Update sync metadata await updateSyncItem(conflict.syncItem.id, { lastSync: new Date(), status: 'synced', contentHash: generateContentHash(resolvedContent.obsidian) }); } `

## Notion API Integration

### Authentication Setup

```
interface NotionConfig {
apiToken: string;
workspace: string;
databases: DatabaseMapping\[\];
}
```

`async function authenticateNotion(token: string): Promise { try { const response = await notion.users.me(); return response.type === 'user'; } catch (error) { console.error('Notion authentication failed:', error); return false; } } `

### API Usage Patterns

```
class NotionService {
private client: Client;
private rateLimiter: RateLimiter;
```

`constructor(apiToken: string) { this.client = new Client({ auth: apiToken }); this.rateLimiter = new RateLimiter({ requests: 3, per: 1000 }); // 3 requests per second }`

`async queryDatabase(databaseId: string): Promise<NotionPage[]> { return await this.rateLimiter.execute(async () => { const response = await this.client.databases.query({ database_id: databaseId, sorts: [{ property: 'Modified', direction: 'descending' }] }); return response.results.map(this.transformNotionPage); }); }`

`async updatePage(pageId: string, content: string, properties: any): Promise { const blocks = this.markdownToBlocks(content);`

```
// Update properties
await this.rateLimiter.execute(async () => {
  await this.client.pages.update({
    page_id: pageId,
    properties
  });
});

// Update content blocks
await this.replacePageContent(pageId, blocks);
```

`}`

`private async replacePageContent(pageId: string, newBlocks: Block[]): Promise { // Get existing blocks const existingBlocks = await this.getPageBlocks(pageId);`

```
// Delete existing blocks
for (const block of existingBlocks) {
  await this.rateLimiter.execute(async () => {
    await this.client.blocks.delete({ block_id: block.id });
  });
}

// Add new blocks in batches
const batchSize = 100;
for (let i = 0; i < newBlocks.length; i += batchSize) {
  const batch = newBlocks.slice(i, i + batchSize);
  await this.rateLimiter.execute(async () => {
    await this.client.blocks.children.append({
      block_id: pageId,
      children: batch
    });
  });
}
```

`} } `

### Rate Limiting and Error Handling

```
class RateLimiter {
private requests: Array = \[\];
private maxRequests: number;
private windowMs: number;
```

`constructor(options: { requests: number; per: number }) { this.maxRequests = options.requests; this.windowMs = options.per; }`

`async execute(fn: () => Promise): Promise { await this.waitIfNeeded();`

```
try {
  const result = await fn();
  this.recordRequest();
  return result;
} catch (error) {
  if (error.code === APIErrorCode.RateLimited) {
    await this.handleRateLimit(error);
    return this.execute(fn); // Retry
  }
  throw error;
}
```

`}`

`private async handleRateLimit(error: any): Promise { const retryAfter = error.headers['retry-after'] || 1; await new Promise(resolve => setTimeout(resolve, retryAfter * 1000)); } } `

## Obsidian File System Access

### File Monitoring

```
class ObsidianService {
private app: App;
private fileWatchers: Map<string, FileWatcher> = new Map();
```

`constructor(app: App) { this.app = app; this.setupFileWatchers(); }`

`private setupFileWatchers(): void { this.app.vault.on('create', this.handleFileCreate.bind(this)); this.app.vault.on('modify', this.handleFileModify.bind(this)); this.app.vault.on('delete', this.handleFileDelete.bind(this)); this.app.vault.on('rename', this.handleFileRename.bind(this)); }`

`private async handleFileModify(file: TFile): Promise { if (!this.isSyncedFile(file.path)) return;`

```
const content = await this.app.vault.read(file);
const metadata = this.app.metadataCache.getFileCache(file);

await this.queueSyncOperation({
  type: 'file_modified',
  path: file.path,
  content,
  metadata,
  timestamp: new Date(file.stat.mtime)
});
```

`}`

`async readFile(path: string): Promise { const file = this.app.vault.getAbstractFileByPath(path); if (!file || !(file instanceof TFile)) { throw new Error(File not found: ${path}); }`

```
const content = await this.app.vault.read(file);
const metadata = this.app.metadataCache.getFileCache(file);
const frontmatter = metadata?.frontmatter || {};

return {
  path,
  title: this.extractTitle(content, frontmatter),
  content,
  frontmatter,
  lastModified: new Date(file.stat.mtime),
  contentHash: this.generateContentHash(content)
};
```

`}`

`async writeFile(path: string, content: string): Promise { await this.app.vault.adapter.write(path, content); } } `

### Metadata Extraction

```
function extractMetadata(content: string, frontmatter: any): ObsidianMetadata {
return {
title: frontmatter.title || extractTitleFromContent(content),
tags: frontmatter.tags || extractTagsFromContent(content),
created: frontmatter.created ? new Date(frontmatter.created) : undefined,
modified: frontmatter.modified ? new Date(frontmatter.modified) : undefined,
customProperties: extractCustomProperties(frontmatter)
};
}
```

`function extractTitleFromContent(content: string): string { const lines = content.split('\n'); const firstHeading = lines.find(line => line.startsWith('# ')); return firstHeading ? firstHeading.substring(2).trim() : 'Untitled'; }`

`function extractTagsFromContent(content: string): string[] { const tagPattern = /#[\w-]+/g; const matches = content.match(tagPattern) || []; return matches.map(tag => tag.substring(1)); } `

## User Interface

### Settings Panel

```
class SyncSettingsTab extends PluginSettingTab {
plugin: ObsidianNotionSyncPlugin;
```

`constructor(app: App, plugin: ObsidianNotionSyncPlugin) { super(app, plugin); this.plugin = plugin; }`

`display(): void { const { containerEl } = this; containerEl.empty();`

```
// Notion Authentication Section
new Setting(containerEl)
  .setName('Notion API Token')
  .setDesc('Enter your Notion integration token')
  .addText(text => text
    .setPlaceholder('secret\_...')
    .setValue(this.plugin.settings.notionToken)
    .onChange(async (value) => {
      this.plugin.settings.notionToken = value;
      await this.plugin.saveSettings();
    }));

// Database Mapping Section
this.createDatabaseMappingSection(containerEl);

// Sync Options Section
this.createSyncOptionsSection(containerEl);
```

`}`

`private createDatabaseMappingSection(containerEl: HTMLElement): void { containerEl.createEl('h3', { text: 'Database Mappings' });`

```
const mappingContainer = containerEl.createDiv('mapping-container');

for (const mapping of this.plugin.settings.databaseMappings) {
  this.createMappingRow(mappingContainer, mapping);
}

// Add new mapping button
new Setting(mappingContainer)
  .addButton(button => button
    .setButtonText('Add Database Mapping')
    .onClick(() => this.addNewMapping()));
```

`}`

`private createSyncOptionsSection(containerEl: HTMLElement): void { containerEl.createEl('h3', { text: 'Sync Options' });`

```
new Setting(containerEl)
  .setName('Auto Sync Interval')
  .setDesc('How often to check for changes (minutes)')
  .addSlider(slider => slider
    .setLimits(1, 60, 1)
    .setValue(this.plugin.settings.syncInterval)
    .setDynamicTooltip()
    .onChange(async (value) => {
      this.plugin.settings.syncInterval = value;
      await this.plugin.saveSettings();
    }));

new Setting(containerEl)
  .setName('Conflict Resolution Strategy')
  .setDesc('Default action when conflicts are detected')
  .addDropdown(dropdown => dropdown
    .addOptions({
      'ask': 'Always ask user',
      'notion': 'Prefer Notion version',
      'obsidian': 'Prefer Obsidian version',
      'timestamp': 'Use most recent'
    })
    .setValue(this.plugin.settings.conflictResolution)
    .onChange(async (value) => {
      this.plugin.settings.conflictResolution = value;
      await this.plugin.saveSettings();
    }));
```

`} } `

### Status Dashboard

```
class StatusView extends ItemView {
plugin: ObsidianNotionSyncPlugin;
statusContainer: HTMLElement;
```

`constructor(leaf: WorkspaceLeaf, plugin: ObsidianNotionSyncPlugin) { super(leaf); this.plugin = plugin; }`

`getViewType(): string { return 'notion-sync-status'; }`

`getDisplayText(): string { return 'Notion Sync Status'; }`

`async onOpen(): Promise { const container = this.containerEl.children[1]; container.empty();`

```
this.createStatusHeader(container);
this.statusContainer = container.createDiv('status-content');

await this.refreshStatus();

// Auto-refresh every 30 seconds
this.registerInterval(
  window.setInterval(() => this.refreshStatus(), 30000)
);
```

`}`

`private createStatusHeader(container: HTMLElement): void { const header = container.createDiv('status-header');`

```
header.createEl('h2', { text: 'Sync Status' });

const controls = header.createDiv('status-controls');

// Manual sync button
const syncButton = controls.createEl('button', { text: 'Sync Now' });
syncButton.addEventListener('click', () => this.plugin.performSync());

// Refresh button
const refreshButton = controls.createEl('button', { text: 'Refresh' });
refreshButton.addEventListener('click', () => this.refreshStatus());
```

`}`

`private async refreshStatus(): Promise { this.statusContainer.empty();`

```
const status = await this.plugin.getSyncStatus();

// Overall status
this.createStatusCard(this.statusContainer, {
  title: 'Overall Status',
  status: status.overall,
  lastSync: status.lastSyncTime,
  details: \`${status.totalItems} items tracked\`
});

// Conflict summary
if (status.conflicts.length > 0) {
  this.createConflictSection(this.statusContainer, status.conflicts);
}

// Recent activity
this.createActivitySection(this.statusContainer, status.recentActivity);
```

`}`

`private createConflictSection(container: HTMLElement, conflicts: Conflict[]): void { const section = container.createDiv('conflict-section'); section.createEl('h3', { text: ${conflicts.length} Conflicts Need Attention });`

```
for (const conflict of conflicts) {
  const conflictEl = section.createDiv('conflict-item');
  conflictEl.createEl('span', { text: conflict.syncItem.obsidianPath });
  
  const resolveButton = conflictEl.createEl('button', { text: 'Resolve' });
  resolveButton.addEventListener('click', () => 
    this.plugin.showConflictResolution(conflict));
}
```

`} } `

## Error Handling

### Exception Categories

```
enum SyncErrorType {
NETWORK_ERROR = 'network_error',
AUTH_ERROR = 'auth_error',
PERMISSION_ERROR = 'permission_error',
CONFLICT_ERROR = 'conflict_error',
DATA_ERROR = 'data_error',
FILE_SYSTEM_ERROR = 'filesystem_error'
}
```

`class SyncError extends Error { type: SyncErrorType; details: any; recoverable: boolean;`

`constructor(type: SyncErrorType, message: string, details?: any, recoverable = true) { super(message); this.type = type; this.details = details; this.recoverable = recoverable; } } `

### Error Recovery Strategies

```
class ErrorHandler {
private retryAttempts: Map<string, number> = new Map();
private maxRetries = 3;
```

`async handleError(error: SyncError, context: SyncContext): Promise { console.error(Sync error [${error.type}]:, error.message, error.details);`

```
switch (error.type) {
  case SyncErrorType.NETWORK_ERROR:
    return this.handleNetworkError(error, context);
    
  case SyncErrorType.AUTH_ERROR:
    return this.handleAuthError(error, context);
    
  case SyncErrorType.CONFLICT_ERROR:
    return this.handleConflictError(error, context);
    
  case SyncErrorType.DATA_ERROR:
    return this.handleDataError(error, context);
    
  default:
    return { action: 'fail', message: error.message };
}
```

`}`

`private async handleNetworkError(error: SyncError, context: SyncContext): Promise { const attempts = this.retryAttempts.get(context.itemId) || 0;`

```
if (attempts < this.maxRetries) {
  this.retryAttempts.set(context.itemId, attempts + 1);
  
  // Exponential backoff
  const delay = Math.pow(2, attempts) \* 1000;
  await new Promise(resolve => setTimeout(resolve, delay));
  
  return { action: 'retry', delay };
}

return { 
  action: 'defer', 
  message: 'Network unavailable. Will retry when connection is restored.' 
};
```

`}`

`private async handleAuthError(error: SyncError, context: SyncContext): Promise { // Clear invalid token await this.clearAuthToken();`

```
return {
  action: 'fail',
  message: 'Authentication failed. Please check your Notion API token in settings.',
  userAction: 'show_settings'
};
```

`}`

`private async handleConflictError(error: SyncError, context: SyncContext): Promise { // Add to conflict queue for user resolution await this.queueConflictResolution(context.itemId, error.details);`

```
return {
  action: 'defer',
  message: 'Conflict detected. Please resolve in the status panel.',
  userAction: 'show_conflicts'
};
```

`} } `

### User Notification System

```
class NotificationManager {
private app: App;
private activeNotices: Map<string, Notice> = new Map();
```

`constructor(app: App) { this.app = app; }`

`showError(message: string, details?: string, persistent = false): void { const notice = new Notice(message, persistent ? 0 : 5000);`

```
if (details) {
  const detailsEl = notice.noticeEl.createDiv('error-details');
  detailsEl.setText(details);
  detailsEl.style.fontSize = '0.8em';
  detailsEl.style.opacity = '0.7';
}

if (persistent) {
  this.activeNotices.set(message, notice);
}
```

`}`

`showSuccess(message: string): void { new Notice(message, 3000); }`

`showConflict(conflictCount: number): void { const message = ${conflictCount} sync conflicts require attention; const notice = new Notice(message, 0);`

```
const actionButton = notice.noticeEl.createEl('button', { text: 'Resolve' });
actionButton.addEventListener('click', () => {
  this.app.workspace.getLeaf().setViewState({
    type: 'notion-sync-status'
  });
  notice.hide();
});

this.activeNotices.set('conflicts', notice);
```

`}`

`clearPersistentNotice(key: string): void { const notice = this.activeNotices.get(key); if (notice) { notice.hide(); this.activeNotices.delete(key); } } } `