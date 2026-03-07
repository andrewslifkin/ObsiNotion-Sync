import { App, TFile, MetadataCache, EventRef } from 'obsidian';
import { ObsidianPage } from '../types';
import { SyncError, SyncErrorType } from '../types';

export class ObsidianService {
	private app: App;
	private syncedPaths: Set<string> = new Set();
	private eventRefs: EventRef[] = [];

	constructor(app: App) {
		this.app = app;
		this.setupFileWatchers();
	}

	private setupFileWatchers(): void {
		this.eventRefs.push(
			this.app.vault.on('create', this.handleFileCreate.bind(this)),
			this.app.vault.on('modify', this.handleFileModify.bind(this)),
			this.app.vault.on('delete', this.handleFileDelete.bind(this)),
			this.app.vault.on('rename', this.handleFileRename.bind(this))
		);
	}

	cleanup(): void {
		for (const ref of this.eventRefs) {
			this.app.vault.offref(ref);
		}
		this.eventRefs = [];
	}

	addSyncedPath(path: string): void {
		this.syncedPaths.add(path);
	}

	removeSyncedPath(path: string): void {
		this.syncedPaths.delete(path);
	}

	isSyncedFile(path: string): boolean {
		return this.syncedPaths.has(path);
	}

	private async handleFileCreate(file: TFile): Promise<void> {
		// Handled by sync manager
	}

	private async handleFileModify(file: TFile): Promise<void> {
		// Handled by sync manager
	}

	private async handleFileDelete(file: TFile): Promise<void> {
		// Handled by sync manager
	}

	private async handleFileRename(file: TFile, oldPath: string): Promise<void> {
		// Handled by sync manager
	}

	async readFile(path: string): Promise<ObsidianPage> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!file || !(file instanceof TFile)) {
			throw new SyncError(SyncErrorType.FILE_SYSTEM_ERROR, `File not found: ${path}`);
		}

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
	}

	async writeFile(path: string, content: string): Promise<void> {
		try {
			// Ensure content is not empty or null
			if (!content || content.trim() === '') {
				content = '\n'; // At least a newline to ensure valid file
			}

			const file = this.app.vault.getAbstractFileByPath(path);
			
			if (file && file instanceof TFile) {
				// File exists - use modify() which properly updates metadata cache
				await this.app.vault.modify(file, content);
			} else {
				// File doesn't exist - create it
				// First ensure the folder exists
				const folderPath = path.substring(0, path.lastIndexOf('/'));
				if (folderPath) {
					await this.app.vault.createFolder(folderPath).catch(() => {
						// Folder might already exist, ignore error
					});
				}
				
				// Create the file - this will trigger metadata cache update
				await this.app.vault.create(path, content);
			}
			
			// Give Obsidian a moment to update the metadata cache
			// This helps prevent race conditions with other plugins
			await new Promise(resolve => setTimeout(resolve, 50));
		} catch (error: any) {
			throw new SyncError(SyncErrorType.FILE_SYSTEM_ERROR, `Failed to write file: ${path}`, error);
		}
	}

	async scanFiles(folderPath: string): Promise<string[]> {
		const folder = this.app.vault.getAbstractFileByPath(folderPath);
		if (!folder) {
			return [];
		}

		const files: string[] = [];
		const scan = (file: any) => {
			if (file instanceof TFile && file.extension === 'md') {
				files.push(file.path);
			} else if (file.children) {
				file.children.forEach(scan);
			}
		};

		scan(folder);
		return files;
	}

	getAllFolders(): string[] {
		const folders: string[] = [''];
		const scan = (file: any, currentPath: string = '') => {
			if (file.children) {
				for (const child of file.children) {
					if (!(child instanceof TFile)) {
						const folderPath = currentPath ? `${currentPath}/${child.name}` : child.name;
						folders.push(folderPath);
						scan(child, folderPath);
					}
				}
			}
		};
		scan(this.app.vault.getRoot());
		return folders.sort();
	}

	extractTitle(content: string, frontmatter: any): string {
		if (frontmatter.title) {
			return frontmatter.title;
		}
		return this.extractTitleFromContent(content);
	}

	extractTitleFromContent(content: string): string {
		const lines = content.split('\n');
		const firstHeading = lines.find(line => line.startsWith('# '));
		return firstHeading ? firstHeading.substring(2).trim() : 'Untitled';
	}

	extractTags(content: string, frontmatter: any): string[] {
		if (frontmatter.tags && Array.isArray(frontmatter.tags)) {
			return frontmatter.tags;
		}
		return this.extractTagsFromContent(content);
	}

	extractTagsFromContent(content: string): string[] {
		const tagPattern = /#[\w-]+/g;
		const matches = content.match(tagPattern) || [];
		return matches.map(tag => tag.substring(1));
	}

	generateContentHash(content: string): string {
		let hash = 0;
		for (let i = 0; i < content.length; i++) {
			const char = content.charCodeAt(i);
			hash = ((hash << 5) - hash) + char;
			hash = hash & hash;
		}
		return hash.toString(36);
	}

	formatFrontmatter(frontmatter: any): string {
		if (!frontmatter || Object.keys(frontmatter).length === 0) {
			return '';
		}

		const lines = ['---'];
		for (const [key, value] of Object.entries(frontmatter)) {
			if (Array.isArray(value)) {
				lines.push(`${key}: [${value.map(v => `"${v}"`).join(', ')}]`);
			} else if (value instanceof Date) {
				lines.push(`${key}: "${value.toISOString()}"`);
			} else if (typeof value === 'string') {
				lines.push(`${key}: "${value}"`);
			} else {
				lines.push(`${key}: ${JSON.stringify(value)}`);
			}
		}
		lines.push('---');
		return lines.join('\n');
	}

	parseFrontmatter(content: string): { frontmatter: any; body: string } {
		if (!content.startsWith('---')) {
			return { frontmatter: {}, body: content };
		}

		const lines = content.split('\n');
		const frontmatterLines: string[] = [];
		let i = 1;

		while (i < lines.length && lines[i] !== '---') {
			frontmatterLines.push(lines[i]);
			i++;
		}

		const body = lines.slice(i + 1).join('\n');
		const frontmatter: any = {};

		for (const line of frontmatterLines) {
			const match = line.match(/^(\w+):\s*(.+)$/);
			if (match) {
				const [, key, value] = match;
				try {
					frontmatter[key] = JSON.parse(value);
				} catch {
					frontmatter[key] = value.replace(/^["']|["']$/g, '');
				}
			}
		}

		return { frontmatter, body };
	}
}

