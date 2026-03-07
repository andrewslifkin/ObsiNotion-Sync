import { Plugin, PluginSettingTab, Setting, App, Notice, ItemView, WorkspaceLeaf } from 'obsidian';
import { NotionService } from './src/services/NotionService';
import { ObsidianService } from './src/services/ObsidianService';
import { SyncManager } from './src/sync/SyncManager';
import { SyncSettingsTab } from './src/ui/SyncSettingsTab';
import { StatusView } from './src/ui/StatusView';
import { PluginSettings, DEFAULT_SETTINGS } from './src/settings';

export default class ObsidianNotionSyncPlugin extends Plugin {
	settings: PluginSettings;
	private notionService?: NotionService;
	obsidianService: ObsidianService;
	private syncManager?: SyncManager;
	private syncInterval?: number;

	async onload() {
		await this.loadSettings();

		// Initialize services
		this.obsidianService = new ObsidianService(this.app);
		
		if (this.settings.notionToken) {
			this.notionService = new NotionService(this.settings.notionToken);
		}

		// Initialize sync manager
		this.syncManager = new SyncManager(
			this.app,
			this.notionService,
			this.obsidianService,
			this.settings
		);

		// Register status view
		this.registerView(
			StatusView.VIEW_TYPE,
			(leaf) => new StatusView(leaf, this)
		);

		// Add settings tab
		this.addSettingTab(new SyncSettingsTab(this.app, this));

		// Add command to open status view
		this.addCommand({
			id: 'open-sync-status',
			name: 'Open Sync Status',
			callback: () => {
				this.activateView();
			}
		});

		// Add command to perform manual sync
		this.addCommand({
			id: 'sync-now',
			name: 'Sync Now',
			callback: () => {
				this.performSync();
			}
		});

		// Start automatic sync if enabled
		if (this.settings.notionToken && this.settings.syncInterval > 0) {
			this.startAutoSync();
		}

		// Initialize sync on load
		this.app.workspace.onLayoutReady(() => {
			if (this.settings.notionToken) {
				this.syncManager?.initializeSync();
			}
		});
	}

	onunload() {
		if (this.syncInterval) {
			window.clearInterval(this.syncInterval);
		}
		this.syncManager?.cleanup();
		this.obsidianService?.cleanup();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);

		// Reinitialize services if token changed
		if (this.settings.notionToken) {
			// Create or update the Notion service when token is present
			if (!this.notionService) {
				this.notionService = new NotionService(this.settings.notionToken);
				this.syncManager?.updateNotionService(this.notionService);
				this.startAutoSync();
			} else {
				// Token value may have changed — update the existing client
				this.notionService.updateToken(this.settings.notionToken);
			}
		} else if (this.notionService) {
			this.notionService = undefined;
			this.syncManager?.updateNotionService(undefined);
			this.stopAutoSync();
		}
	}

	private startAutoSync() {
		this.stopAutoSync();
		if (this.settings.syncInterval > 0) {
			const intervalMs = this.settings.syncInterval * 60 * 1000;
			this.syncInterval = window.setInterval(() => {
				this.performSync();
			}, intervalMs);
		}
	}

	private stopAutoSync() {
		if (this.syncInterval) {
			window.clearInterval(this.syncInterval);
			this.syncInterval = undefined;
		}
	}

	async performSync(): Promise<void> {
		if (!this.notionService) {
			new Notice('Notion API token not configured. Please set it in settings.');
			return;
		}

		try {
			await this.syncManager?.performSync();
			new Notice('Sync completed successfully');
		} catch (error: any) {
			console.error('Sync error:', error);
			new Notice(`Sync failed: ${error?.message || 'Unknown error'}`);
		}
	}

	async getSyncStatus() {
		return await this.syncManager?.getSyncStatus() || {
			overall: 'unknown',
			lastSyncTime: null,
			totalItems: 0,
			conflicts: [],
			recentActivity: [],
			notionCounts: new Map(),
			obsidianCounts: new Map(),
			syncedCount: 0,
			pendingCount: 0,
			errorCount: 0,
			syncProgress: undefined,
			isSyncing: false,
			lastSyncDuration: undefined
		};
	}

	async showConflictResolution(conflict: any) {
		// TODO: Implement conflict resolution UI
		new Notice('Conflict resolution UI coming soon');
	}

	private async activateView() {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(StatusView.VIEW_TYPE);

		if (leaves.length > 0) {
			leaf = leaves[0];
		} else {
			leaf = workspace.getRightLeaf(false);
			if (leaf) {
				await leaf.setViewState({ type: StatusView.VIEW_TYPE, active: true });
			}
		}

		if (leaf) {
			workspace.revealLeaf(leaf);
		}
	}
}

