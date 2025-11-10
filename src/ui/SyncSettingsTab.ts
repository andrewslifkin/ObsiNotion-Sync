import { App, PluginSettingTab, Setting, Notice, TFolder } from 'obsidian';
import ObsidianNotionSyncPlugin from '../../main';
import { DatabaseMapping } from '../types';
import { NotionService } from '../services/NotionService';

export class SyncSettingsTab extends PluginSettingTab {
	plugin: ObsidianNotionSyncPlugin;

	constructor(app: App, plugin: ObsidianNotionSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'Notion Sync Settings' });

		// Notion Authentication Section
		this.createAuthenticationSection(containerEl);

		// Database Mapping Section
		this.createDatabaseMappingSection(containerEl);

		// Sync Options Section
		this.createSyncOptionsSection(containerEl);

		// Statistics Section
		this.createStatisticsSection(containerEl);
	}

	private createAuthenticationSection(containerEl: HTMLElement): void {
		const authSection = containerEl.createDiv('setting-section');
		authSection.createEl('h3', { text: 'Notion Authentication' });

		const tokenSetting = new Setting(authSection)
			.setName('API Token')
			.setDesc('Enter your Notion integration token')
			.addText(text => {
				const inputEl = text
					.setPlaceholder('secret_...')
					.setValue(this.plugin.settings.notionToken)
					.onChange(async (value: string) => {
						this.plugin.settings.notionToken = value;
						await this.plugin.saveSettings();
					});
				// Set input type to password
				const input = inputEl.inputEl;
				if (input) {
					input.type = 'password';
				}
				return inputEl;
			});

		// Test connection button
		tokenSetting.addButton(button => button
			.setButtonText('Test Connection')
			.setCta()
			.onClick(async () => {
				if (!this.plugin.settings.notionToken) {
					new Notice('Please enter an API token first');
					return;
				}

				button.setButtonText('Testing...');
				button.setDisabled(true);

				try {
					// Trim whitespace from token
					const token = this.plugin.settings.notionToken.trim();
					
					if (!token) {
						new Notice('✗ Please enter an API token', 5000);
						button.setButtonText('Test Connection');
						button.setDisabled(false);
						return;
					}

					const testService = new NotionService(token);
					const result = await testService.authenticate();
					
					if (result.success) {
						new Notice(`✓ ${result.message}`, 5000);
					} else {
						new Notice(`✗ ${result.message}`, 8000);
					}
				} catch (error: any) {
					console.error('Connection test error:', error);
					const errorMsg = error?.message || error?.toString() || 'Unknown error occurred';
					new Notice(`✗ Error: ${errorMsg}`, 8000);
				} finally {
					button.setButtonText('Test Connection');
					button.setDisabled(false);
				}
			}));

		authSection.createEl('p', {
			text: 'Get your API token from ',
			cls: 'setting-item-description'
		}).createEl('a', {
			text: 'Notion Integrations',
			href: 'https://www.notion.so/my-integrations'
		});
	}

	private createDatabaseMappingSection(containerEl: HTMLElement): void {
		const mappingSection = containerEl.createDiv('setting-section');
		mappingSection.createEl('h3', { text: 'Database Mappings' });
		mappingSection.createEl('p', {
			text: 'Map Notion databases to Obsidian folders for synchronization',
			cls: 'setting-item-description'
		});

		const mappingContainer = mappingSection.createDiv('mapping-container');

		if (this.plugin.settings.databaseMappings.length === 0) {
			const emptyState = mappingContainer.createDiv('empty-state');
			emptyState.createEl('p', { text: 'No database mappings configured yet.' });
			emptyState.createEl('p', { text: 'Click "Add Database Mapping" below to get started.' });
		}

		for (let i = 0; i < this.plugin.settings.databaseMappings.length; i++) {
			this.createMappingRow(mappingContainer, this.plugin.settings.databaseMappings[i], i);
		}

		// Add new mapping button
		new Setting(mappingContainer)
			.addButton(button => button
				.setButtonText('+ Add Database Mapping')
				.setCta()
				.onClick(() => this.addNewMapping()));
	}

	private createMappingRow(container: HTMLElement, mapping: DatabaseMapping, index: number): void {
		const mappingCard = container.createDiv('mapping-card');
		mappingCard.createEl('h4', { text: `Mapping ${index + 1}` });

		// Database ID with test button
		const dbIdSetting = new Setting(mappingCard)
			.setName('Database ID')
			.setDesc('Notion database ID (32 characters, found in database URL)')
			.addText(text => text
				.setPlaceholder('a1b2c3d4-e5f6-...')
				.setValue(mapping.databaseId)
				.onChange(async (value) => {
					mapping.databaseId = value;
					await this.plugin.saveSettings();
				}));

		dbIdSetting.addButton(button => button
			.setButtonText('Test')
			.onClick(async () => {
				if (!mapping.databaseId) {
					new Notice('Please enter a database ID first');
					return;
				}

				if (!this.plugin.settings.notionToken) {
					new Notice('Please configure your Notion API token first');
					return;
				}

				button.setButtonText('Testing...');
				button.setDisabled(true);

				try {
					const testService = new NotionService(this.plugin.settings.notionToken);
					const result = await testService.testDatabase(mapping.databaseId);
					
					if (result.success) {
						new Notice(`✓ ${result.message}`, 5000);
					} else {
						new Notice(`✗ ${result.message}`, 5000);
					}
				} catch (error: any) {
					new Notice(`✗ Error: ${error.message || 'Unknown error'}`, 5000);
				} finally {
					button.setButtonText('Test');
					button.setDisabled(false);
				}
			}));

		// Obsidian Folder with autocomplete
		const folders = this.plugin.obsidianService?.getAllFolders() || [];
		const folderSetting = new Setting(mappingCard)
			.setName('Obsidian Folder')
			.setDesc('Select or type the folder path in your vault')
			.addText(text => {
				const inputEl = text
					.setPlaceholder('folder/path or leave empty for root')
					.setValue(mapping.obsidianFolder)
					.onChange(async (value) => {
						mapping.obsidianFolder = value;
						await this.plugin.saveSettings();
					});

				// Create autocomplete dropdown
				const input = inputEl.inputEl;
				let dropdown: HTMLElement | null = null;

				const showDropdown = () => {
					if (dropdown) {
						dropdown.remove();
					}

					const query = input.value.toLowerCase();
					const matches = folders.filter(f => 
						f.toLowerCase().includes(query) || query === ''
					).slice(0, 10);

					if (matches.length === 0) return;

					dropdown = document.createElement('div');
					dropdown.className = 'folder-autocomplete';
					dropdown.style.position = 'fixed';
					dropdown.style.zIndex = '10000';
					dropdown.style.backgroundColor = 'var(--background-primary)';
					dropdown.style.border = '1px solid var(--background-modifier-border)';
					dropdown.style.borderRadius = '4px';
					dropdown.style.maxHeight = '200px';
					dropdown.style.overflowY = 'auto';
					dropdown.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';
					document.body.appendChild(dropdown);

					const rect = input.getBoundingClientRect();
					dropdown.style.top = `${rect.bottom + window.scrollY + 2}px`;
					dropdown.style.left = `${rect.left + window.scrollX}px`;
					dropdown.style.width = `${rect.width}px`;

					matches.forEach(folder => {
						const item = document.createElement('div');
						item.className = 'autocomplete-item';
						item.style.padding = '8px 12px';
						item.style.cursor = 'pointer';
						item.textContent = folder || '(root)';
						dropdown!.appendChild(item);
						
						item.addEventListener('mouseenter', () => {
							item.style.backgroundColor = 'var(--background-modifier-hover)';
						});
						item.addEventListener('mouseleave', () => {
							item.style.backgroundColor = '';
						});
						item.addEventListener('click', () => {
							input.value = folder;
							input.dispatchEvent(new Event('input'));
							if (dropdown) {
								dropdown.remove();
								dropdown = null;
							}
							input.focus();
						});
					});
				};

				const hideDropdown = () => {
					setTimeout(() => {
						if (dropdown) {
							dropdown.remove();
							dropdown = null;
						}
					}, 200);
				};

				// Clean up dropdown when component is removed
				mappingCard.addEventListener('remove', () => {
					if (dropdown) {
						dropdown.remove();
					}
				});

				input.addEventListener('input', showDropdown);
				input.addEventListener('focus', showDropdown);
				input.addEventListener('blur', hideDropdown);

				return inputEl;
			});

		// Title Field
		new Setting(mappingCard)
			.setName('Title Field')
			.setDesc('Notion property name for the title')
			.addText(text => text
				.setPlaceholder('Title')
				.setValue(mapping.titleField)
				.onChange(async (value) => {
					mapping.titleField = value;
					await this.plugin.saveSettings();
				}));

		// Tags Field
		new Setting(mappingCard)
			.setName('Tags Field')
			.setDesc('Notion property name for tags (optional)')
			.addText(text => text
				.setPlaceholder('Tags')
				.setValue(mapping.tagsField || '')
				.onChange(async (value) => {
					mapping.tagsField = value || undefined;
					await this.plugin.saveSettings();
				}));

		// Property mappings section
		const propMappingsDiv = mappingCard.createDiv('property-mappings');
		const propHeader = propMappingsDiv.createDiv('property-header');
		propHeader.createEl('strong', { text: 'Property Mappings' });
		propHeader.createEl('span', { 
			text: ' (Obsidian frontmatter → Notion properties)',
			cls: 'setting-item-description'
		});

		const propContainer = propMappingsDiv.createDiv('property-container');
		
		if (Object.keys(mapping.propertyMappings).length === 0) {
			propContainer.createEl('p', {
				text: 'No property mappings. Click "+ Add Property Mapping" to map frontmatter fields.',
				cls: 'setting-item-description'
			});
		}

		for (const [obsidianKey, notionKey] of Object.entries(mapping.propertyMappings)) {
			this.createPropertyMappingRow(propContainer, mapping, obsidianKey, notionKey);
		}

		const addPropButton = propContainer.createEl('button', { 
			text: '+ Add Property Mapping',
			cls: 'mod-cta'
		});
		addPropButton.addEventListener('click', () => {
			const obsidianKey = prompt('Obsidian frontmatter key:');
			if (!obsidianKey) return;
			
			const notionKey = prompt('Notion property name:');
			if (!notionKey) return;

			if (obsidianKey && notionKey) {
				mapping.propertyMappings[obsidianKey] = notionKey;
				this.plugin.saveSettings();
				this.display(); // Refresh
			}
		});

		// File Naming Override Section
		const fileNameOverrideDiv = mappingCard.createDiv('file-naming-override');
		fileNameOverrideDiv.style.marginTop = '16px';
		fileNameOverrideDiv.style.paddingTop = '16px';
		fileNameOverrideDiv.style.borderTop = '1px solid var(--background-modifier-border)';

		const overrideHeader = fileNameOverrideDiv.createDiv('override-header');
		overrideHeader.style.display = 'flex';
		overrideHeader.style.alignItems = 'center';
		overrideHeader.style.marginBottom = '8px';

		const overrideCheckbox = overrideHeader.createEl('input', { type: 'checkbox' }) as HTMLInputElement;
		overrideCheckbox.checked = mapping.fileNameTemplate !== undefined || mapping.fileNameDateField !== undefined;
		overrideCheckbox.style.marginRight = '8px';

		const overrideLabel = overrideHeader.createEl('label', { text: 'Override global file naming template' });
		overrideLabel.style.cursor = 'pointer';
		overrideLabel.style.fontWeight = '600';
		overrideLabel.addEventListener('click', () => {
			overrideCheckbox.checked = !overrideCheckbox.checked;
			toggleOverrideFields();
		});

		const overrideFields = fileNameOverrideDiv.createDiv('override-fields');
		overrideFields.style.display = overrideCheckbox.checked ? 'block' : 'none';
		overrideFields.style.marginLeft = '24px';

		const toggleOverrideFields = () => {
			if (overrideCheckbox.checked) {
				overrideFields.style.display = 'block';
				// Initialize with global values if not set
				if (mapping.fileNameTemplate === undefined) {
					mapping.fileNameTemplate = this.plugin.settings.fileNameTemplate;
				}
				if (mapping.fileNameDateField === undefined) {
					mapping.fileNameDateField = this.plugin.settings.fileNameDateField;
				}
			} else {
				overrideFields.style.display = 'none';
				mapping.fileNameTemplate = undefined;
				mapping.fileNameDateField = undefined;
			}
			this.plugin.saveSettings();
			this.display(); // Refresh to update UI
		};

		overrideCheckbox.addEventListener('change', toggleOverrideFields);

		// Template input (shown when override is enabled)
		const mappingTemplateSetting = new Setting(overrideFields)
			.setName('File Name Template')
			.setDesc('Template for imported file names. Placeholders: {title} (preserves spaces), {title:slug}, {title:snake}, {date}, {date:MM-DD-YYYY}, {number}, {number:000}. Leave empty to use global template.')
			.addText(text => {
				const inputEl = text
					.setPlaceholder(this.plugin.settings.fileNameTemplate)
					.setValue(mapping.fileNameTemplate || '')
					.onChange(async (value: string) => {
						mapping.fileNameTemplate = value || undefined;
						await this.plugin.saveSettings();
					});
				return inputEl;
			});

		// Date field dropdown (shown when override is enabled)
		const mappingDateFieldSetting = new Setting(overrideFields)
			.setName('Date Field')
			.setDesc('Which date to use for {date} placeholder. Leave as default to use global setting.')
			.addDropdown(dropdown => dropdown
				.addOptions({
					'default': 'Use global setting',
					'none': 'None',
					'created': 'Created Date',
					'modified': 'Modified Date'
				})
				.setValue(
					mapping.fileNameDateField !== undefined 
						? mapping.fileNameDateField 
						: 'default'
				)
				.onChange(async (value: string) => {
					if (value === 'default') {
						mapping.fileNameDateField = undefined;
					} else {
						mapping.fileNameDateField = value as 'created' | 'modified' | 'none';
					}
					await this.plugin.saveSettings();
				}));

		// Remove mapping button
		new Setting(mappingCard)
			.addButton(button => button
				.setButtonText('Remove Mapping')
				.setWarning()
				.onClick(async () => {
					if (confirm('Are you sure you want to remove this mapping?')) {
						this.plugin.settings.databaseMappings.splice(index, 1);
						await this.plugin.saveSettings();
						this.display(); // Refresh
					}
				}));
	}

	private createPropertyMappingRow(
		container: HTMLElement,
		mapping: DatabaseMapping,
		obsidianKey: string,
		notionKey: string
	): void {
		const row = container.createDiv('property-row');
		row.style.display = 'flex';
		row.style.alignItems = 'center';
		row.style.gap = '8px';
		row.style.padding = '4px 0';
		
		row.createSpan({ text: `${obsidianKey} → ${notionKey}` });
		
		const removeBtn = row.createEl('button', { text: 'Remove' });
		removeBtn.style.marginLeft = 'auto';
		removeBtn.addEventListener('click', async () => {
			delete mapping.propertyMappings[obsidianKey];
			await this.plugin.saveSettings();
			this.display(); // Refresh
		});
	}

	private addNewMapping(): void {
		const newMapping: DatabaseMapping = {
			databaseId: '',
			obsidianFolder: '',
			titleField: 'Title',
			propertyMappings: {}
		};
		this.plugin.settings.databaseMappings.push(newMapping);
		this.plugin.saveSettings();
		this.display(); // Refresh
	}

	private createSyncOptionsSection(containerEl: HTMLElement): void {
		const syncSection = containerEl.createDiv('setting-section');
		syncSection.createEl('h3', { text: 'Sync Options' });

		// Sync Now button
		const syncNowSetting = new Setting(syncSection)
			.setName('Manual Sync')
			.setDesc('Trigger a synchronization immediately')
			.addButton(button => button
				.setButtonText('Sync Now')
				.setCta()
				.onClick(async () => {
					if (!this.plugin.settings.notionToken) {
						new Notice('✗ Please configure your Notion API token first', 5000);
						return;
					}

					if (this.plugin.settings.databaseMappings.length === 0) {
						new Notice('✗ Please add at least one database mapping first', 5000);
						return;
					}

					button.setButtonText('Syncing...');
					button.setDisabled(true);

					try {
						await this.plugin.performSync();
						// The performSync method already shows a notice, so we don't need to show another one
					} catch (error: any) {
						console.error('Manual sync error:', error);
						// Error notice is already shown by performSync
					} finally {
						button.setButtonText('Sync Now');
						button.setDisabled(false);
					}
				}));

		// Sync Interval with number display
		const intervalSetting = new Setting(syncSection)
			.setName('Auto Sync Interval')
			.setDesc('How often to automatically check for changes (in minutes)')
			.addSlider(slider => slider
				.setLimits(1, 60, 1)
				.setValue(this.plugin.settings.syncInterval)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.syncInterval = value;
					await this.plugin.saveSettings();
					// Update the number display
					const numberDisplay = intervalSetting.settingEl.querySelector('.interval-number') as HTMLElement;
					if (numberDisplay) {
						numberDisplay.textContent = `${value} min`;
					}
				}));

		// Add number display next to slider
		const numberDisplay = intervalSetting.settingEl.createDiv('interval-number');
		numberDisplay.style.marginLeft = '12px';
		numberDisplay.style.fontWeight = '600';
		numberDisplay.style.minWidth = '60px';
		numberDisplay.textContent = `${this.plugin.settings.syncInterval} min`;

		// Conflict Resolution Strategy
		new Setting(syncSection)
			.setName('Conflict Resolution Strategy')
			.setDesc('Default action when conflicts are detected (both platforms have changes)')
			.addDropdown(dropdown => dropdown
				.addOptions({
					'ask': 'Always ask user',
					'notion': 'Prefer Notion version',
					'obsidian': 'Prefer Obsidian version',
					'timestamp': 'Use most recent'
				})
				.setValue(this.plugin.settings.conflictResolution)
				.onChange(async (value: 'ask' | 'notion' | 'obsidian' | 'timestamp') => {
					this.plugin.settings.conflictResolution = value;
					await this.plugin.saveSettings();
				}));

		// File Naming Section
		syncSection.createEl('h3', { text: 'File Naming' });
		syncSection.createEl('p', {
			text: 'Configure how imported Notion pages are named in Obsidian',
			cls: 'setting-item-description'
		});

		// File Name Template
		const templateSetting = new Setting(syncSection)
			.setName('File Name Template')
			.setDesc('Template for imported file names. Placeholders: {title} (preserves spaces), {title:slug} (lowercase-hyphens), {title:snake} (snake_case), {date}, {date:MM-DD-YYYY}, {number}, {number:000}')
			.addText(text => {
				const inputEl = text
					.setPlaceholder('{title}.md')
					.setValue(this.plugin.settings.fileNameTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.fileNameTemplate = value;
						await this.plugin.saveSettings();
						updatePreview();
					});
				return inputEl;
			});

		// Date Field Selection
		const dateFieldSetting = new Setting(syncSection)
			.setName('Date Field')
			.setDesc('Which date to use for {date} placeholder in file names')
			.addDropdown(dropdown => dropdown
				.addOptions({
					'none': 'None',
					'created': 'Created Date',
					'modified': 'Modified Date'
				})
				.setValue(this.plugin.settings.fileNameDateField)
				.onChange(async (value: 'created' | 'modified' | 'none') => {
					this.plugin.settings.fileNameDateField = value;
					await this.plugin.saveSettings();
					updatePreview();
				}));

		// Preview
		const previewSetting = new Setting(syncSection)
			.setName('Preview')
			.setDesc('Example filename based on current template');

		const previewEl = previewSetting.settingEl.createDiv('file-name-preview');
		previewEl.style.fontFamily = 'monospace';
		previewEl.style.padding = '8px';
		previewEl.style.backgroundColor = 'var(--background-secondary)';
		previewEl.style.borderRadius = '4px';
		previewEl.style.marginTop = '8px';

		const updatePreview = () => {
			const template = this.plugin.settings.fileNameTemplate;
			const dateField = this.plugin.settings.fileNameDateField;
			
			let preview = template;
			
			// Replace title placeholders
			preview = preview.replace(/\{title:slug\}/g, 'example-note-title');
			preview = preview.replace(/\{title:snake\}/g, 'example_note_title');
			preview = preview.replace(/\{title\}/g, 'Example Note Title');
			
			// Replace number placeholders
			preview = preview.replace(/\{number:000\}/g, '001');
			preview = preview.replace(/\{number:\d+\}/g, '001');
			preview = preview.replace(/\{number\}/g, '1');

			if (dateField === 'created' || dateField === 'modified') {
				const exampleDate = new Date();
				const dateStr = `${exampleDate.getFullYear()}-${String(exampleDate.getMonth() + 1).padStart(2, '0')}-${String(exampleDate.getDate()).padStart(2, '0')}`;
				// Try to match common date formats
				preview = preview.replace(/\{date:MM-DD-YYYY\}/g, `${String(exampleDate.getMonth() + 1).padStart(2, '0')}-${String(exampleDate.getDate()).padStart(2, '0')}-${exampleDate.getFullYear()}`);
				preview = preview.replace(/\{date:MM-DD-YY\}/g, `${String(exampleDate.getMonth() + 1).padStart(2, '0')}-${String(exampleDate.getDate()).padStart(2, '0')}-${exampleDate.getFullYear().toString().slice(-2)}`);
				preview = preview.replace(/\{date:[^}]+\}/g, dateStr); // Fallback for other formats
				preview = preview.replace(/\{date\}/g, dateStr);
			} else {
				preview = preview.replace(/\{date(?::[^}]+)?\}/g, '');
			}

			// Clean up multiple spaces but preserve single spaces
			preview = preview.replace(/\s{2,}/g, ' ').trim();
			
			if (!preview.toLowerCase().endsWith('.md')) {
				preview += '.md';
			}

			previewEl.textContent = preview || 'Example Note Title.md';
		};

		updatePreview();
	}

	private createStatisticsSection(containerEl: HTMLElement): void {
		const statsSection = containerEl.createDiv('setting-section');
		statsSection.createEl('h3', { text: 'Sync Statistics' });
		statsSection.createEl('p', {
			text: 'Current sync status and statistics',
			cls: 'setting-item-description'
		});

		const statsContainer = statsSection.createDiv('statistics-container');
		let statsContent: HTMLElement | null = null;

		const refreshStats = async () => {
			if (statsContent) {
				statsContent.remove();
			}

			statsContent = statsContainer.createDiv('statistics-content');
			statsContent.style.padding = '16px';
			statsContent.style.backgroundColor = 'var(--background-secondary)';
			statsContent.style.borderRadius = '4px';
			statsContent.style.marginTop = '12px';

			const loadingEl = statsContent.createEl('p', { text: 'Loading statistics...' });
			loadingEl.style.textAlign = 'center';
			loadingEl.style.color = 'var(--text-muted)';

			try {
				const status = await this.plugin.getSyncStatus();
				loadingEl.remove();

				// Type guard to ensure we have the full status object
				if (!status || status.overall === 'unknown') {
					loadingEl.textContent = 'Statistics not available. Please configure sync settings first.';
					loadingEl.style.color = 'var(--text-muted)';
					return;
				}

				// Overall status
				const statusDiv = statsContent.createDiv('stat-status');
				statusDiv.style.marginBottom = '16px';
				statusDiv.style.paddingBottom = '16px';
				statusDiv.style.borderBottom = '1px solid var(--background-modifier-border)';

				const statusHeader = statusDiv.createDiv('stat-header');
				statusHeader.style.display = 'flex';
				statusHeader.style.justifyContent = 'space-between';
				statusHeader.style.alignItems = 'center';
				statusHeader.style.marginBottom = '8px';

				statusHeader.createEl('strong', { text: 'Status: ' });
				const statusBadge = statusHeader.createEl('span', { 
					text: status.overall.toUpperCase() 
				});
				statusBadge.style.padding = '4px 8px';
				statusBadge.style.borderRadius = '4px';
				statusBadge.style.backgroundColor = status.overall === 'synced' 
					? 'var(--background-success)' 
					: status.overall === 'syncing'
					? 'var(--background-modifier-border)'
					: 'var(--background-error)';
				statusBadge.style.fontSize = '12px';
				statusBadge.style.fontWeight = '600';

				if (status.lastSyncTime) {
					let syncTimeText = `Last sync: ${status.lastSyncTime.toLocaleString()}`;
					if (status.lastSyncDuration !== undefined) {
						const seconds = Math.round(status.lastSyncDuration / 1000);
						syncTimeText += ` (${seconds}s)`;
					}
					statusDiv.createEl('p', { text: syncTimeText });
				}

				// Progress indicator during sync
				if (status.isSyncing && status.syncProgress) {
					const progressDiv = statsContent.createDiv('sync-progress');
					progressDiv.style.marginBottom = '16px';
					progressDiv.style.padding = '12px';
					progressDiv.style.backgroundColor = 'var(--background-primary)';
					progressDiv.style.borderRadius = '4px';

					const progressText = progressDiv.createEl('p', { 
						text: `Syncing ${status.syncProgress.current}/${status.syncProgress.total} files...` 
					});
					progressText.style.marginBottom = '8px';
					progressText.style.fontWeight = '600';

					const progressBarContainer = progressDiv.createDiv('progress-bar-container');
					progressBarContainer.style.width = '100%';
					progressBarContainer.style.height = '8px';
					progressBarContainer.style.backgroundColor = 'var(--background-modifier-border)';
					progressBarContainer.style.borderRadius = '4px';
					progressBarContainer.style.overflow = 'hidden';

					const progressBar = progressBarContainer.createDiv('progress-bar');
					const percentage = status.syncProgress.total > 0 
						? (status.syncProgress.current / status.syncProgress.total) * 100 
						: 0;
					progressBar.style.width = `${percentage}%`;
					progressBar.style.height = '100%';
					progressBar.style.backgroundColor = 'var(--interactive-accent)';
					progressBar.style.transition = 'width 0.3s ease';
				}

				// Item status counts
				const countsDiv = statsContent.createDiv('statistics-counts');
				countsDiv.style.display = 'grid';
				countsDiv.style.gridTemplateColumns = 'repeat(3, 1fr)';
				countsDiv.style.gap = '12px';
				countsDiv.style.marginBottom = '16px';

				this.createCountBox(countsDiv, 'Synced', status.syncedCount, 'var(--text-success)');
				this.createCountBox(countsDiv, 'Pending', status.pendingCount, 'var(--text-warning)');
				this.createCountBox(countsDiv, 'Errors', status.errorCount, 'var(--text-error)');

				// Notion counts with breakdown
				if (status.notionCounts && status.notionCounts.size > 0) {
					const notionSection = statsContent.createDiv('notion-counts-section');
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
					notionTitle.style.fontSize = '14px';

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
					const obsidianSection = statsContent.createDiv('obsidian-counts-section');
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
					obsidianTitle.style.fontSize = '14px';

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
			} catch (error: any) {
				loadingEl.textContent = `Error loading statistics: ${error.message || 'Unknown error'}`;
				loadingEl.style.color = 'var(--text-error)';
			}
		};

		// Refresh button
		const refreshSetting = new Setting(statsSection)
			.setName('Refresh Statistics')
			.setDesc('Update statistics with current sync status')
			.addButton(button => button
				.setButtonText('Refresh')
				.setCta()
				.onClick(() => refreshStats()));

		// Initial load
		refreshStats();

		// Auto-refresh every 30 seconds if sync is active
		let autoRefreshInterval: number | undefined;
		const startAutoRefresh = () => {
			if (autoRefreshInterval) {
				clearInterval(autoRefreshInterval);
			}
			autoRefreshInterval = window.setInterval(async () => {
				const status = await this.plugin.getSyncStatus();
				if (status.isSyncing) {
					refreshStats();
				} else {
					clearInterval(autoRefreshInterval);
					autoRefreshInterval = undefined;
				}
			}, 2000); // Refresh every 2 seconds during sync
		};

		// Check if sync is active and start auto-refresh
		this.plugin.getSyncStatus().then(status => {
			if (status.isSyncing) {
				startAutoRefresh();
			}
		});
	}

	private createCountBox(container: HTMLElement, label: string, count: number, color: string): void {
		const box = container.createDiv('count-box');
		box.style.padding = '12px';
		box.style.backgroundColor = 'var(--background-primary)';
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
}
