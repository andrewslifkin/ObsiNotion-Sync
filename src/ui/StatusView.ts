import { ItemView, WorkspaceLeaf } from 'obsidian';
import ObsidianNotionSyncPlugin from '../../main';
import { Conflict } from '../types';

export class StatusView extends ItemView {
	plugin: ObsidianNotionSyncPlugin;
	statusContainer: HTMLElement;
	private refreshInterval?: number;
	private currentRefreshMs: number = 30000;

	static VIEW_TYPE = 'notion-sync-status';

	constructor(leaf: WorkspaceLeaf, plugin: ObsidianNotionSyncPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return StatusView.VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Notion Sync Status';
	}

	getIcon(): string {
		return 'sync';
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();

		this.createStatusHeader(container);
		this.statusContainer = container.createDiv('status-content');

		await this.refreshStatus();
		this.startRefreshLoop();
	}

	private startRefreshLoop(): void {
		this.clearRefreshInterval();
		this.currentRefreshMs = 30000;

		const tick = async () => {
			const status = await this.plugin.getSyncStatus();
			await this.refreshStatus();

			// Switch interval if sync state changed
			const desiredMs = status.isSyncing ? 2000 : 30000;
			if (desiredMs !== this.currentRefreshMs) {
				this.currentRefreshMs = desiredMs;
				this.clearRefreshInterval();
				this.refreshInterval = window.setInterval(tick, desiredMs);
			}
		};

		this.refreshInterval = window.setInterval(tick, this.currentRefreshMs);
	}

	private clearRefreshInterval(): void {
		if (this.refreshInterval) {
			window.clearInterval(this.refreshInterval);
			this.refreshInterval = undefined;
		}
	}

	async onClose(): Promise<void> {
		this.clearRefreshInterval();
	}

	private createStatusHeader(container: HTMLElement): void {
		const header = container.createDiv('status-header');

		header.createEl('h2', { text: 'Sync Status' });

		const controls = header.createDiv('status-controls');

		// Manual sync button
		const syncButton = controls.createEl('button', { text: 'Sync Now' });
		syncButton.addEventListener('click', async () => {
			syncButton.disabled = true;
			syncButton.textContent = 'Syncing...';
			try {
				await this.plugin.performSync();
				await this.refreshStatus();
			} catch (error) {
				console.error('Sync error:', error);
			} finally {
				syncButton.disabled = false;
				syncButton.textContent = 'Sync Now';
			}
		});

		// Refresh button
		const refreshButton = controls.createEl('button', { text: 'Refresh' });
		refreshButton.addEventListener('click', () => this.refreshStatus());
	}

	private async refreshStatus(): Promise<void> {
		this.statusContainer.empty();

		const status = await this.plugin.getSyncStatus();

		// Progress indicator during sync
		if (status.isSyncing && status.syncProgress) {
			this.createProgressIndicator(this.statusContainer, status.syncProgress);
		}

		// Overall status
		this.createStatusCard(this.statusContainer, {
			title: 'Overall Status',
			status: status.overall,
			lastSync: status.lastSyncTime,
			details: `${status.totalItems} items tracked`,
			duration: status.lastSyncDuration
		});

		// Statistics card
		this.createStatisticsCard(this.statusContainer, status);

		// Conflict summary
		if (status.conflicts.length > 0) {
			this.createConflictSection(this.statusContainer, status.conflicts);
		}

		// Recent activity
		if (status.recentActivity.length > 0) {
			this.createActivitySection(this.statusContainer, status.recentActivity);
		}
	}

	private createStatusCard(container: HTMLElement, card: {
		title: string;
		status: string;
		lastSync: Date | null;
		details: string;
		duration?: number;
	}): void {
		const cardEl = container.createDiv('status-card');
		cardEl.createEl('h3', { text: card.title });

		const statusEl = cardEl.createDiv('status-indicator');
		statusEl.addClass(`status-${card.status}`);
		statusEl.createSpan({ text: card.status.toUpperCase() });

		if (card.lastSync) {
			let syncTimeText = `Last sync: ${card.lastSync.toLocaleString()}`;
			if (card.duration !== undefined) {
				const seconds = Math.round(card.duration / 1000);
				syncTimeText += ` (${seconds}s)`;
			}
			cardEl.createEl('p', { text: syncTimeText });
		}

		cardEl.createEl('p', { text: card.details });
	}

	private createProgressIndicator(container: HTMLElement, progress: { current: number; total: number }): void {
		const progressEl = container.createDiv('sync-progress');
		progressEl.style.marginBottom = '16px';
		progressEl.style.padding = '12px';
		progressEl.style.backgroundColor = 'var(--background-secondary)';
		progressEl.style.borderRadius = '4px';

		const progressText = progressEl.createEl('p', { 
			text: `Syncing ${progress.current}/${progress.total} files...` 
		});
		progressText.style.marginBottom = '8px';
		progressText.style.fontWeight = '600';

		const progressBarContainer = progressEl.createDiv('progress-bar-container');
		progressBarContainer.style.width = '100%';
		progressBarContainer.style.height = '8px';
		progressBarContainer.style.backgroundColor = 'var(--background-modifier-border)';
		progressBarContainer.style.borderRadius = '4px';
		progressBarContainer.style.overflow = 'hidden';

		const progressBar = progressBarContainer.createDiv('progress-bar');
		const percentage = progress.total > 0 ? (progress.current / progress.total) * 100 : 0;
		progressBar.style.width = `${percentage}%`;
		progressBar.style.height = '100%';
		progressBar.style.backgroundColor = 'var(--interactive-accent)';
		progressBar.style.transition = 'width 0.3s ease';
	}

	private createStatisticsCard(container: HTMLElement, status: any): void {
		const cardEl = container.createDiv('status-card');
		cardEl.style.marginTop = '16px';
		cardEl.createEl('h3', { text: 'Statistics' });

		// Item status counts
		const countsDiv = cardEl.createDiv('statistics-counts');
		countsDiv.style.display = 'grid';
		countsDiv.style.gridTemplateColumns = 'repeat(3, 1fr)';
		countsDiv.style.gap = '12px';
		countsDiv.style.marginBottom = '16px';

		this.createCountBox(countsDiv, 'Synced', status.syncedCount, 'var(--text-success)');
		this.createCountBox(countsDiv, 'Pending', status.pendingCount, 'var(--text-warning)');
		this.createCountBox(countsDiv, 'Errors', status.errorCount, 'var(--text-error)');

		// Notion counts with breakdown
		if (status.notionCounts && status.notionCounts.size > 0) {
			const notionSection = cardEl.createDiv('notion-counts-section');
			notionSection.style.marginTop = '16px';
			
			const notionHeader = notionSection.createDiv('section-header');
			notionHeader.style.display = 'flex';
			notionHeader.style.alignItems = 'center';
			notionHeader.style.cursor = 'pointer';
			notionHeader.style.marginBottom = '8px';

			const totalNotion = Array.from(status.notionCounts.values()).reduce((sum: number, count: number) => sum + count, 0);
			const notionTitle = notionHeader.createEl('h4', { 
				text: `Notion: ${totalNotion} notes` 
			});
			notionTitle.style.margin = '0';
			notionTitle.style.marginRight = '8px';

			const notionToggle = notionHeader.createEl('span', { text: '▼' });
			notionToggle.style.fontSize = '12px';
			notionToggle.style.color = 'var(--text-muted)';

			const notionBreakdown = notionSection.createDiv('notion-breakdown');
			notionBreakdown.style.display = 'none';
			notionBreakdown.style.marginLeft = '16px';
			notionBreakdown.style.paddingLeft = '16px';
			notionBreakdown.style.borderLeft = '2px solid var(--background-modifier-border)';

			let isNotionExpanded = false;
			notionHeader.addEventListener('click', () => {
				isNotionExpanded = !isNotionExpanded;
				notionBreakdown.style.display = isNotionExpanded ? 'block' : 'none';
				notionToggle.textContent = isNotionExpanded ? '▲' : '▼';
			});

			// Get database names from settings
			const databaseMappings = this.plugin.settings.databaseMappings;
			for (const [databaseId, count] of status.notionCounts.entries()) {
				const mapping = databaseMappings.find(m => m.databaseId === databaseId);
				const dbName = mapping ? `Database ${databaseMappings.indexOf(mapping) + 1}` : databaseId.substring(0, 8);
				const breakdownItem = notionBreakdown.createDiv('breakdown-item');
				breakdownItem.style.padding = '4px 0';
				breakdownItem.createEl('span', { text: `${dbName}: ` });
				breakdownItem.createEl('strong', { text: count.toString() });
			}
		}

		// Obsidian counts with breakdown
		if (status.obsidianCounts && status.obsidianCounts.size > 0) {
			const obsidianSection = cardEl.createDiv('obsidian-counts-section');
			obsidianSection.style.marginTop = '16px';
			
			const obsidianHeader = obsidianSection.createDiv('section-header');
			obsidianHeader.style.display = 'flex';
			obsidianHeader.style.alignItems = 'center';
			obsidianHeader.style.cursor = 'pointer';
			obsidianHeader.style.marginBottom = '8px';

			const totalObsidian = Array.from(status.obsidianCounts.values()).reduce((sum: number, count: number) => sum + count, 0);
			const obsidianTitle = obsidianHeader.createEl('h4', { 
				text: `Obsidian: ${totalObsidian} files` 
			});
			obsidianTitle.style.margin = '0';
			obsidianTitle.style.marginRight = '8px';

			const obsidianToggle = obsidianHeader.createEl('span', { text: '▼' });
			obsidianToggle.style.fontSize = '12px';
			obsidianToggle.style.color = 'var(--text-muted)';

			const obsidianBreakdown = obsidianSection.createDiv('obsidian-breakdown');
			obsidianBreakdown.style.display = 'none';
			obsidianBreakdown.style.marginLeft = '16px';
			obsidianBreakdown.style.paddingLeft = '16px';
			obsidianBreakdown.style.borderLeft = '2px solid var(--background-modifier-border)';

			let isObsidianExpanded = false;
			obsidianHeader.addEventListener('click', () => {
				isObsidianExpanded = !isObsidianExpanded;
				obsidianBreakdown.style.display = isObsidianExpanded ? 'block' : 'none';
				obsidianToggle.textContent = isObsidianExpanded ? '▲' : '▼';
			});

			for (const [folderPath, count] of status.obsidianCounts.entries()) {
				const breakdownItem = obsidianBreakdown.createDiv('breakdown-item');
				breakdownItem.style.padding = '4px 0';
				const displayPath = folderPath || '(root)';
				breakdownItem.createEl('span', { text: `${displayPath}: ` });
				breakdownItem.createEl('strong', { text: count.toString() });
			}
		}
	}

	private createCountBox(container: HTMLElement, label: string, count: number, color: string): void {
		const box = container.createDiv('count-box');
		box.style.padding = '12px';
		box.style.backgroundColor = 'var(--background-secondary)';
		box.style.borderRadius = '4px';
		box.style.textAlign = 'center';

		const countEl = box.createEl('div', { text: count.toString() });
		countEl.style.fontSize = '24px';
		countEl.style.fontWeight = 'bold';
		countEl.style.color = color;
		countEl.style.marginBottom = '4px';

		const labelEl = box.createEl('div', { text: label });
		labelEl.style.fontSize = '12px';
		labelEl.style.color = 'var(--text-muted)';
	}

	private createConflictSection(container: HTMLElement, conflicts: Conflict[]): void {
		const section = container.createDiv('conflict-section');
		section.createEl('h3', { text: `${conflicts.length} Conflicts Need Attention` });

		for (const conflict of conflicts) {
			const conflictEl = section.createDiv('conflict-item');
			const path = conflict.syncItem.obsidianPath || conflict.syncItem.notionPageId;
			conflictEl.createEl('span', { text: path });
			conflictEl.createEl('span', { text: `Type: ${conflict.type}` });

			const resolveButton = conflictEl.createEl('button', { text: 'Resolve' });
			resolveButton.addEventListener('click', () => {
				this.plugin.showConflictResolution(conflict);
			});
		}
	}

	private createActivitySection(container: HTMLElement, activities: any[]): void {
		const section = container.createDiv('activity-section');
		section.createEl('h3', { text: 'Recent Activity' });

		const activityList = section.createDiv('activity-list');
		for (const activity of activities.slice().reverse()) {
			const activityEl = activityList.createDiv('activity-item');
			activityEl.addClass(`activity-${activity.type}`);
			activityEl.createSpan({ text: activity.timestamp.toLocaleTimeString() });
			activityEl.createSpan({ text: activity.message });
			if (activity.itemPath) {
				activityEl.createEl('small', { text: activity.itemPath });
			}
		}
	}
}

