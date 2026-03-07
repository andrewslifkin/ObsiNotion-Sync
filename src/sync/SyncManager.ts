import { App } from 'obsidian';
import { NotionService } from '../services/NotionService';
import { ObsidianService } from '../services/ObsidianService';
import { PluginSettings } from '../settings';
import {
	SyncItem,
	Change,
	Conflict,
	ConflictType,
	SyncStatus,
	ActivityItem,
	ObsidianPage,
	NotionPage,
	SyncError,
	SyncErrorType
} from '../types';
import { generateFileName } from '../utils/FileNameGenerator';

interface ChangeSet {
	obsidianChanges: Change[];
	notionChanges: Change[];
	conflicts: Conflict[];
}

export class SyncManager {
	private app: App;
	private notionService?: NotionService;
	private obsidianService: ObsidianService;
	private settings: PluginSettings;
	private syncItems: Map<string, SyncItem> = new Map();
	private syncItemsByObsidianPath: Map<string, SyncItem> = new Map();
	private syncItemsByNotionId: Map<string, SyncItem> = new Map();
	private isSyncing: boolean = false;
	private recentActivity: ActivityItem[] = [];
	private sequentialCounters: Map<string, number> = new Map(); // Keyed by databaseId
	private syncProgress: { current: number; total: number } | undefined;
	private syncStartTime: Date | null = null;
	private lastSyncDuration: number | undefined;
	private cachedNotionCounts: Map<string, number> = new Map();
	private cachedObsidianCounts: Map<string, number> = new Map();
	private lastCountsCacheTime: number = 0;
	private static COUNTS_CACHE_TTL_MS = 30000; // 30 seconds

	constructor(
		app: App,
		notionService: NotionService | undefined,
		obsidianService: ObsidianService,
		settings: PluginSettings
	) {
		this.app = app;
		this.notionService = notionService;
		this.obsidianService = obsidianService;
		this.settings = settings;
	}

	updateNotionService(notionService: NotionService | undefined): void {
		this.notionService = notionService;
	}

	async initializeSync(): Promise<void> {
		await this.loadSyncItems();
		await this.buildSyncInventory();
		await this.initializeSequentialCounters();
	}

	private async initializeSequentialCounters(): Promise<void> {
		// Initialize counters based on existing sync items
		// Count how many files already exist for each database mapping
		for (const mapping of this.settings.databaseMappings) {
			let maxCounter = 0;
			for (const syncItem of this.syncItems.values()) {
				// Check if this sync item belongs to this mapping
				if (syncItem.obsidianPath && syncItem.obsidianPath.startsWith(mapping.obsidianFolder || '')) {
					// Try to extract number from filename if it exists
					// This is a best-effort approach - we'll start from the highest found number
					const fileName = syncItem.obsidianPath.split('/').pop() || '';
					const numberMatch = fileName.match(/(\d+)/);
					if (numberMatch) {
						const foundNumber = parseInt(numberMatch[1], 10);
						if (foundNumber > maxCounter) {
							maxCounter = foundNumber;
						}
					}
				}
			}
			// Set counter to max found + 1, or start at 1 if nothing found
			this.sequentialCounters.set(mapping.databaseId, maxCounter);
		}
	}

	async performSync(): Promise<void> {
		if (this.isSyncing) {
			return;
		}

		if (!this.notionService) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion service not initialized');
		}

		this.isSyncing = true;
		this.syncStartTime = new Date();
		this.syncProgress = undefined;
		this.addActivity('sync', 'Starting sync...');

		try {
			const changes = await this.detectChanges();
			
			// Calculate total items to sync
			const totalItems = changes.obsidianChanges.length + changes.notionChanges.length + changes.conflicts.length;
			console.log(`Detected changes: ${changes.obsidianChanges.length} Obsidian, ${changes.notionChanges.length} Notion, ${changes.conflicts.length} conflicts`);
			this.syncProgress = { current: 0, total: totalItems };
			
			// Process non-conflicted changes first
			for (const change of changes.obsidianChanges) {
				if (!changes.conflicts.find(c => c.syncItem.id === change.syncItem.id)) {
					try {
						await this.syncObsidianToNotion(change);
					} catch (error: any) {
						// Log error but continue with other items
						console.error(`Failed to sync ${change.syncItem.obsidianPath || change.syncItem.notionPageId}:`, error);
						this.addActivity('error', `Failed to sync ${change.syncItem.obsidianPath || change.syncItem.notionPageId}: ${error.message || 'Unknown error'}`);
					}
					if (this.syncProgress) {
						this.syncProgress.current++;
					}
				}
			}

			for (const change of changes.notionChanges) {
				if (!changes.conflicts.find(c => c.syncItem.id === change.syncItem.id)) {
					try {
						await this.syncNotionToObsidian(change);
					} catch (error: any) {
						// Log error but continue with other items
						console.error(`Failed to sync ${change.syncItem.obsidianPath || change.syncItem.notionPageId}:`, error);
						this.addActivity('error', `Failed to sync ${change.syncItem.obsidianPath || change.syncItem.notionPageId}: ${error.message || 'Unknown error'}`);
					}
					if (this.syncProgress) {
						this.syncProgress.current++;
					}
				}
			}

			// Handle conflicts
			for (const conflict of changes.conflicts) {
				await this.handleConflict(conflict);
				if (this.syncProgress) {
					this.syncProgress.current++;
				}
			}

			await this.saveSyncItems();
			this.invalidateCountsCache();

			// Calculate sync duration
			if (this.syncStartTime) {
				this.lastSyncDuration = Date.now() - this.syncStartTime.getTime();
			}
			
			// Log summary
			const syncedCount = Array.from(this.syncItems.values()).filter(item => item.status === 'synced').length;
			const pendingCount = Array.from(this.syncItems.values()).filter(item => item.status === 'pending').length;
			const errorCount = Array.from(this.syncItems.values()).filter(item => item.status === 'error').length;
			console.log(`Sync completed: ${syncedCount} synced, ${pendingCount} pending, ${errorCount} errors, ${changes.conflicts.length} conflicts`);
			
			this.addActivity('sync', `Sync completed: ${syncedCount} synced, ${pendingCount} pending, ${errorCount} errors`);
		} catch (error: any) {
			const errorMessage = error instanceof SyncError 
				? error.message 
				: error?.message || 'Unknown error';
			
			// Log detailed error information
			console.error('Sync failed:', {
				message: errorMessage,
				type: error instanceof SyncError ? error.type : undefined,
				details: error instanceof SyncError ? error.details : error,
				stack: error?.stack
			});
			
			this.addActivity('error', `Sync failed: ${errorMessage}`);
			throw error;
		} finally {
			this.isSyncing = false;
			this.syncStartTime = null;
			this.syncProgress = undefined;
		}
	}

	private async detectChanges(): Promise<ChangeSet> {
		const changes: ChangeSet = {
			obsidianChanges: [],
			notionChanges: [],
			conflicts: []
		};

		// Detect Obsidian changes
		for (const mapping of this.settings.databaseMappings) {
			const obsidianFiles = await this.obsidianService.scanFiles(mapping.obsidianFolder);
			
			for (const filePath of obsidianFiles) {
				try {
					const obsidianPage = await this.obsidianService.readFile(filePath);
					const syncItem = this.getSyncItemByObsidianPath(filePath);

					if (!syncItem) {
						// New file - create sync item
						const newSyncItem: SyncItem = {
							id: this.generateId(),
							obsidianPath: filePath,
							notionPageId: '',
							databaseId: mapping.databaseId,
							mapping: {
								titleField: mapping.titleField,
								contentField: '', // Not used in MVP - content is synced as blocks
								tagsField: mapping.tagsField,
								propertyMappings: mapping.propertyMappings
							},
							lastSync: new Date(0),
							status: 'pending'
						};
						this.addSyncItem(newSyncItem);
						changes.obsidianChanges.push({
							syncItem: newSyncItem,
							newContent: obsidianPage.content,
							newHash: obsidianPage.contentHash
						});
					} else if (obsidianPage.lastModified > syncItem.lastSync) {
						changes.obsidianChanges.push({
							syncItem,
							newContent: obsidianPage.content,
							newHash: obsidianPage.contentHash
						});
					}
				} catch (error) {
					console.error(`Error reading Obsidian file ${filePath}:`, error);
				}
			}
		}

		// Detect Notion changes
		if (this.notionService) {
			for (const mapping of this.settings.databaseMappings) {
				try {
					// Query without sort field to avoid errors if 'Modified' field doesn't exist
					const notionPages = await this.notionService.queryDatabase(mapping.databaseId);
					
					for (const notionPage of notionPages) {
						const syncItem = this.getSyncItemByNotionId(notionPage.id);

						if (!syncItem) {
							// New Notion page - check if it should be synced
							// For MVP, we'll create sync items for new Notion pages
							const newSyncItem: SyncItem = {
								id: this.generateId(),
								obsidianPath: '',
								notionPageId: notionPage.id,
								databaseId: mapping.databaseId,
								mapping: {
									titleField: mapping.titleField,
									contentField: '', // Not used in MVP - content is synced as blocks
									tagsField: mapping.tagsField,
									propertyMappings: mapping.propertyMappings
								},
								lastSync: new Date(0),
								status: 'pending'
							};
							this.addSyncItem(newSyncItem);
							changes.notionChanges.push({
								syncItem: newSyncItem,
								newContent: this.notionService.blocksToMarkdown(notionPage.content),
								newHash: notionPage.contentHash
							});
						} else {
							// Check if page needs to be synced:
							// 1. Page has been modified since last sync
							// 2. Page has sync item but no obsidianPath (failed sync or never synced)
							// 3. Page has error or pending status (needs retry)
							const needsSync = 
								notionPage.lastModified > syncItem.lastSync ||
								!syncItem.obsidianPath ||
								syncItem.status === 'error' ||
								syncItem.status === 'pending';
							
							if (needsSync) {
								console.log(`Including page ${notionPage.id} (${notionPage.title}) in sync: modified=${notionPage.lastModified > syncItem.lastSync}, noPath=${!syncItem.obsidianPath}, status=${syncItem.status}`);
								changes.notionChanges.push({
									syncItem,
									newContent: this.notionService.blocksToMarkdown(notionPage.content),
									newHash: notionPage.contentHash
								});
							}
						}
					}
				} catch (error: any) {
					// Log detailed error information
					const errorMessage = error instanceof SyncError 
						? error.message 
						: error?.message || 'Unknown error';
					
					console.error(`Error querying Notion database ${mapping.databaseId}:`, {
						message: errorMessage,
						type: error instanceof SyncError ? error.type : undefined,
						details: error instanceof SyncError ? error.details : error,
						stack: error?.stack
					});
					
					// Add activity for user visibility
					this.addActivity('error', `Failed to query database ${mapping.databaseId}: ${errorMessage}`);
					
					// Re-throw SyncError to stop sync, but allow other databases to be processed
					// For now, we'll continue with other databases, but log the error
					// In a production system, you might want to stop the entire sync
				}
			}
		}

		// Identify conflicts
		changes.conflicts = this.findConflicts(changes.obsidianChanges, changes.notionChanges);

		return changes;
	}

	private findConflicts(obsidianChanges: Change[], notionChanges: Change[]): Conflict[] {
		const conflicts: Conflict[] = [];

		for (const obsChange of obsidianChanges) {
			const notionChange = notionChanges.find(n => n.syncItem.id === obsChange.syncItem.id);

			if (notionChange) {
				// Both platforms changed - analyze conflict type
				const conflictType = this.analyzeConflictType(obsChange, notionChange);
				conflicts.push({
					syncItem: obsChange.syncItem,
					obsidianVersion: obsChange,
					notionVersion: notionChange,
					type: conflictType,
					timestamp: new Date()
				});
			}
		}

		return conflicts;
	}

	private analyzeConflictType(obsChange: Change, notionChange: Change): ConflictType {
		// Simple conflict detection - if content hashes differ, it's a content conflict
		if (obsChange.newHash !== notionChange.newHash) {
			return 'content_conflict';
		}

		// Otherwise, it's a metadata conflict
		return 'metadata_conflict';
	}

	private async syncObsidianToNotion(change: Change): Promise<void> {
		if (!this.notionService) {
			return;
		}

		try {
			const obsidianPage = await this.obsidianService.readFile(change.syncItem.obsidianPath);
			const properties = this.buildNotionProperties(obsidianPage, change.syncItem.mapping);

			if (change.syncItem.notionPageId) {
				// Update existing page
				await this.notionService.updatePage(
					change.syncItem.notionPageId,
					obsidianPage.content,
					properties
				);
			} else {
				// Create new page
				const mapping = change.syncItem.databaseId
					? this.settings.databaseMappings.find(m => m.databaseId === change.syncItem.databaseId)
					: this.settings.databaseMappings.find(m => m.titleField === change.syncItem.mapping.titleField);
				if (mapping) {
					const pageId = await this.notionService.createPage(
						mapping.databaseId,
						obsidianPage.content,
						properties
					);
					change.syncItem.notionPageId = pageId;
				}
			}

			change.syncItem.lastSync = new Date();
			change.syncItem.status = 'synced';
			this.addActivity('sync', `Synced ${change.syncItem.obsidianPath} to Notion`);
		} catch (error: any) {
			change.syncItem.status = 'error';
			this.addActivity('error', `Failed to sync ${change.syncItem.obsidianPath}: ${error.message}`);
			throw error;
		}
	}

	private async syncNotionToObsidian(change: Change): Promise<void> {
		if (!this.notionService) {
			return;
		}

		try {
			const notionPage = await this.notionService.getPage(change.syncItem.notionPageId);
			const markdown = this.notionService.blocksToMarkdown(notionPage.content);
			const frontmatter = this.buildFrontmatter(notionPage, change.syncItem.mapping);

			let content = markdown;
			if (Object.keys(frontmatter).length > 0) {
				const frontmatterStr = this.obsidianService.formatFrontmatter(frontmatter);
				content = `${frontmatterStr}\n\n${markdown}`;
			}

			if (change.syncItem.obsidianPath) {
				// Update existing file
				await this.obsidianService.writeFile(change.syncItem.obsidianPath, content);
			} else {
				// Create new file - use the mapping from the sync item
				// Find the database mapping that matches this sync item
				const mapping = change.syncItem.databaseId
					? this.settings.databaseMappings.find(m => m.databaseId === change.syncItem.databaseId)
					: this.settings.databaseMappings.find(m => m.titleField === change.syncItem.mapping.titleField);
				if (mapping) {
					// Get template and date field from mapping or use global defaults
					const template = mapping.fileNameTemplate || this.settings.fileNameTemplate;
					const dateField = mapping.fileNameDateField !== undefined 
						? mapping.fileNameDateField 
						: this.settings.fileNameDateField;

					// Get the appropriate date based on configuration
					let date: Date | undefined;
					if (dateField === 'created') {
						date = notionPage.createdDate;
					} else if (dateField === 'modified') {
						date = notionPage.lastModified;
					}
					// If dateField is 'none', date remains undefined

					// Get or increment sequential number for this database mapping
					const currentCounter = this.sequentialCounters.get(mapping.databaseId) || 0;
					const sequentialNumber = currentCounter + 1;
					this.sequentialCounters.set(mapping.databaseId, sequentialNumber);

					// Generate filename using template
					const fileName = generateFileName({
						template,
						title: notionPage.title,
						date,
						sequentialNumber
					});

					const filePath = mapping.obsidianFolder 
						? `${mapping.obsidianFolder}/${fileName}`
						: fileName;
					await this.obsidianService.writeFile(filePath, content);
					this.updateSyncItemPath(change.syncItem, filePath);
				}
			}

			change.syncItem.lastSync = new Date();
			change.syncItem.status = 'synced';
			this.addActivity('sync', `Synced Notion page ${change.syncItem.notionPageId} to Obsidian`);
		} catch (error: any) {
			change.syncItem.status = 'error';
			this.addActivity('error', `Failed to sync Notion page ${change.syncItem.notionPageId}: ${error.message}`);
			throw error;
		}
	}

	private async handleConflict(conflict: Conflict): Promise<void> {
		conflict.syncItem.status = 'conflict';
		this.addActivity('conflict', `Conflict detected for ${conflict.syncItem.obsidianPath || conflict.syncItem.notionPageId}`);

		// For MVP, we'll use the configured conflict resolution strategy
		if (this.settings.conflictResolution === 'obsidian') {
			await this.syncObsidianToNotion(conflict.obsidianVersion);
		} else if (this.settings.conflictResolution === 'notion') {
			await this.syncNotionToObsidian(conflict.notionVersion);
		} else if (this.settings.conflictResolution === 'timestamp') {
			// Compare actual file modification times, not lastSync (which is the same for both sides)
			try {
				const obsidianPage = await this.obsidianService.readFile(conflict.syncItem.obsidianPath);
				const notionPage = await this.notionService!.getPage(conflict.syncItem.notionPageId);
				if (obsidianPage.lastModified > notionPage.lastModified) {
					await this.syncObsidianToNotion(conflict.obsidianVersion);
				} else {
					await this.syncNotionToObsidian(conflict.notionVersion);
				}
			} catch (error: any) {
				// If we can't determine timestamps, leave as conflict
				console.warn('Could not resolve timestamp conflict, leaving unresolved:', error.message);
			}
		}
		// If 'ask', leave it as conflict for user to resolve manually
	}

	private async buildSyncInventory(): Promise<void> {
		// Build initial sync inventory by scanning both platforms
		// This is called during initialization
		if (!this.notionService) {
			return;
		}

		console.log('Building sync inventory...');
		let pagesDiscovered = 0;
		let syncItemsCreated = 0;

		// Query all pages from each mapped Notion database
		for (const mapping of this.settings.databaseMappings) {
			try {
				const notionPages = await this.notionService.queryDatabase(mapping.databaseId);
				pagesDiscovered += notionPages.length;
				
				for (const notionPage of notionPages) {
					const existingSyncItem = this.getSyncItemByNotionId(notionPage.id);
					
					if (!existingSyncItem) {
						// Create sync item for page that doesn't have one yet
						const newSyncItem: SyncItem = {
							id: this.generateId(),
							obsidianPath: '',
							notionPageId: notionPage.id,
							databaseId: mapping.databaseId,
							mapping: {
								titleField: mapping.titleField,
								contentField: '',
								tagsField: mapping.tagsField,
								propertyMappings: mapping.propertyMappings
							},
							lastSync: new Date(0),
							status: 'pending'
						};
						this.addSyncItem(newSyncItem);
						syncItemsCreated++;
					} else {
						// Update existing sync item if it's missing databaseId or mapping info
						if (!existingSyncItem.databaseId) {
							existingSyncItem.databaseId = mapping.databaseId;
						}
						if (!existingSyncItem.mapping.titleField) {
							existingSyncItem.mapping.titleField = mapping.titleField;
						}
						if (!existingSyncItem.mapping.tagsField && mapping.tagsField) {
							existingSyncItem.mapping.tagsField = mapping.tagsField;
						}
					}
				}
			} catch (error: any) {
				console.error(`Error building inventory for database ${mapping.databaseId}:`, error);
				this.addActivity('error', `Failed to build inventory for database ${mapping.databaseId}: ${error.message || 'Unknown error'}`);
			}
		}

		console.log(`Sync inventory built: ${pagesDiscovered} pages discovered, ${syncItemsCreated} new sync items created`);
		this.addActivity('sync', `Inventory built: ${pagesDiscovered} pages, ${syncItemsCreated} new items`);
		
		// Save the updated sync items
		await this.saveSyncItems();
	}

	private buildNotionProperties(obsidianPage: ObsidianPage, mapping: SyncItem['mapping']): any {
		const properties: any = {};

		// Title property
		properties[mapping.titleField] = {
			title: [{ type: 'text', text: { content: obsidianPage.title } }]
		};

		// Tags property
		if (mapping.tagsField) {
			const tags = this.obsidianService.extractTags(obsidianPage.content, obsidianPage.frontmatter);
			properties[mapping.tagsField] = {
				multi_select: tags.map(tag => ({ name: tag }))
			};
		}

		// Custom property mappings
		for (const [obsidianKey, notionKey] of Object.entries(mapping.propertyMappings)) {
			const value = obsidianPage.frontmatter[obsidianKey];
			if (value !== undefined) {
				properties[notionKey] = this.convertToNotionProperty(value);
			}
		}

		return properties;
	}

	private buildFrontmatter(notionPage: NotionPage, mapping: SyncItem['mapping']): any {
		const frontmatter: any = {};

		// Tags
		if (mapping.tagsField && notionPage.properties[mapping.tagsField]) {
			const tagsProp = notionPage.properties[mapping.tagsField] as any;
			if (tagsProp.multi_select) {
				frontmatter.tags = tagsProp.multi_select.map((item: any) => item.name);
			}
		}

		// Custom property mappings
		for (const [obsidianKey, notionKey] of Object.entries(mapping.propertyMappings)) {
			const value = notionPage.properties[notionKey];
			if (value !== undefined) {
				frontmatter[obsidianKey] = this.convertFromNotionProperty(value);
			}
		}

		return frontmatter;
	}

	private convertToNotionProperty(value: any): any {
		if (typeof value === 'string') {
			return { rich_text: [{ type: 'text', text: { content: value } }] };
		} else if (typeof value === 'number') {
			return { number: value };
		} else if (typeof value === 'boolean') {
			return { checkbox: value };
		} else if (value instanceof Date) {
			return { date: { start: value.toISOString() } };
		}
		return { rich_text: [{ type: 'text', text: { content: String(value) } }] };
	}

	private convertFromNotionProperty(property: any): any {
		if (property.rich_text) {
			return property.rich_text.map((item: any) => item.plain_text || item.text?.content || '').join('');
		} else if (property.number !== undefined) {
			return property.number;
		} else if (property.checkbox !== undefined) {
			return property.checkbox;
		} else if (property.date) {
			return new Date(property.date.start);
		}
		return null;
	}

	private addSyncItem(item: SyncItem): void {
		this.syncItems.set(item.id, item);
		if (item.obsidianPath) {
			this.syncItemsByObsidianPath.set(item.obsidianPath, item);
		}
		if (item.notionPageId) {
			this.syncItemsByNotionId.set(item.notionPageId, item);
		}
	}

	private updateSyncItemPath(item: SyncItem, newObsidianPath: string): void {
		// Remove old index entry
		if (item.obsidianPath) {
			this.syncItemsByObsidianPath.delete(item.obsidianPath);
		}
		item.obsidianPath = newObsidianPath;
		if (newObsidianPath) {
			this.syncItemsByObsidianPath.set(newObsidianPath, item);
		}
	}

	private getSyncItemByObsidianPath(path: string): SyncItem | undefined {
		return this.syncItemsByObsidianPath.get(path);
	}

	private getSyncItemByNotionId(notionPageId: string): SyncItem | undefined {
		return this.syncItemsByNotionId.get(notionPageId);
	}

	private generateId(): string {
		return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
	}

	private async loadSyncItems(): Promise<void> {
		try {
			const data = await this.app.vault.adapter.read('.obsidian/notion-sync-items.json');
			const items: SyncItem[] = JSON.parse(data);
			this.syncItems.clear();
			this.syncItemsByObsidianPath.clear();
			this.syncItemsByNotionId.clear();
			for (const item of items) {
				// Convert date strings back to Date objects
				item.lastSync = new Date(item.lastSync);
				this.addSyncItem(item);
			}
		} catch (error) {
			// File doesn't exist yet, start with empty map
			this.syncItems.clear();
			this.syncItemsByObsidianPath.clear();
			this.syncItemsByNotionId.clear();
		}
	}

	private async saveSyncItems(): Promise<void> {
		const items = Array.from(this.syncItems.values());
		const data = JSON.stringify(items, null, 2);
		await this.app.vault.adapter.write('.obsidian/notion-sync-items.json', data);
	}

	async getSyncStatus(): Promise<SyncStatus> {
		const conflicts: Conflict[] = [];
		for (const syncItem of this.syncItems.values()) {
			if (syncItem.status === 'conflict') {
				// For MVP, we'll create a simple conflict representation
				// In a full implementation, we'd store the full conflict details
			}
		}

		// Calculate counts from sync items
		let syncedCount = 0;
		let pendingCount = 0;
		let errorCount = 0;
		for (const syncItem of this.syncItems.values()) {
			if (syncItem.status === 'synced') {
				syncedCount++;
			} else if (syncItem.status === 'pending') {
				pendingCount++;
			} else if (syncItem.status === 'error') {
				errorCount++;
			}
		}

		// Get counts from Notion and Obsidian
		const notionCounts = await this.getNotionPageCounts();
		const obsidianCounts = await this.getObsidianFileCounts();

		return {
			overall: this.isSyncing ? 'syncing' : 'synced',
			lastSyncTime: this.getLastSyncTime(),
			totalItems: this.syncItems.size,
			conflicts,
			recentActivity: this.recentActivity.slice(-10), // Last 10 activities
			notionCounts,
			obsidianCounts,
			syncedCount,
			pendingCount,
			errorCount,
			syncProgress: this.syncProgress,
			isSyncing: this.isSyncing,
			lastSyncDuration: this.lastSyncDuration
		};
	}

	private invalidateCountsCache(): void {
		this.lastCountsCacheTime = 0;
	}

	private async refreshCountsIfStale(): Promise<void> {
		const now = Date.now();
		if (now - this.lastCountsCacheTime < SyncManager.COUNTS_CACHE_TTL_MS) {
			return; // Cache is still fresh
		}

		// Refresh Notion counts
		if (this.notionService) {
			for (const mapping of this.settings.databaseMappings) {
				try {
					const pages = await this.notionService.queryDatabase(mapping.databaseId);
					this.cachedNotionCounts.set(mapping.databaseId, pages.length);
				} catch (error: any) {
					console.warn(`Failed to get count for database ${mapping.databaseId}:`, error);
					// Keep existing cached value if available, otherwise set 0
					if (!this.cachedNotionCounts.has(mapping.databaseId)) {
						this.cachedNotionCounts.set(mapping.databaseId, 0);
					}
				}
			}
		}

		// Refresh Obsidian counts
		for (const mapping of this.settings.databaseMappings) {
			try {
				const files = await this.obsidianService.scanFiles(mapping.obsidianFolder);
				this.cachedObsidianCounts.set(mapping.obsidianFolder || '(root)', files.length);
			} catch (error: any) {
				console.warn(`Failed to get count for folder ${mapping.obsidianFolder}:`, error);
				if (!this.cachedObsidianCounts.has(mapping.obsidianFolder || '(root)')) {
					this.cachedObsidianCounts.set(mapping.obsidianFolder || '(root)', 0);
				}
			}
		}

		this.lastCountsCacheTime = now;
	}

	private async getNotionPageCounts(): Promise<Map<string, number>> {
		await this.refreshCountsIfStale();
		return new Map(this.cachedNotionCounts);
	}

	private async getObsidianFileCounts(): Promise<Map<string, number>> {
		await this.refreshCountsIfStale();
		return new Map(this.cachedObsidianCounts);
	}

	private getLastSyncTime(): Date | null {
		let lastSync: Date | null = null;
		for (const syncItem of this.syncItems.values()) {
			if (!lastSync || syncItem.lastSync > lastSync) {
				lastSync = syncItem.lastSync;
			}
		}
		return lastSync;
	}

	private addActivity(type: 'sync' | 'conflict' | 'error', message: string, itemPath?: string): void {
		this.recentActivity.push({
			timestamp: new Date(),
			type,
			message,
			itemPath
		});

		// Keep only last 100 activities
		if (this.recentActivity.length > 100) {
			this.recentActivity = this.recentActivity.slice(-100);
		}
	}

	cleanup(): void {
		// Cleanup resources if needed
	}
}

