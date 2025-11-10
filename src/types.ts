export interface ObsidianPage {
	path: string;
	title: string;
	content: string;
	frontmatter: {
		tags?: string[];
		created?: Date;
		modified?: Date;
		[key: string]: any;
	};
	lastModified: Date;
	contentHash: string;
}

export interface NotionPage {
	id: string;
	title: string;
	properties: {
		Title?: { title: Array<{ plain_text: string }> };
		Tags?: { multi_select: Array<{ name: string }> };
		Created?: { created_time: string };
		Modified?: { last_edited_time: string };
		[key: string]: any;
	};
	content: any[];
	lastModified: Date;
	createdDate: Date;
	contentHash: string;
}

export interface SyncItem {
	id: string;
	obsidianPath: string;
	notionPageId: string;
	databaseId?: string; // Database ID for more reliable mapping lookup
	mapping: {
		titleField: string;
		contentField: string;
		tagsField?: string;
		propertyMappings: Record<string, string>;
	};
	lastSync: Date;
	status: 'synced' | 'conflict' | 'pending' | 'error';
}

export interface DatabaseMapping {
	databaseId: string;
	obsidianFolder: string;
	titleField: string;
	tagsField?: string;
	propertyMappings: Record<string, string>;
	fileNameTemplate?: string;
	fileNameDateField?: 'created' | 'modified' | 'none';
}

export interface Change {
	syncItem: SyncItem;
	newContent: string;
	newHash: string;
	titleChanged?: boolean;
	properties?: any;
}

export interface Conflict {
	syncItem: SyncItem;
	obsidianVersion: Change;
	notionVersion: Change;
	type: ConflictType;
	timestamp: Date;
}

export type ConflictType = 'title_conflict' | 'content_conflict' | 'property_conflict' | 'metadata_conflict';

export interface ConflictResolutionOptions {
	strategy: 'accept_obsidian' | 'accept_notion' | 'manual_merge';
	mergedContent?: string;
	preserveMetadata: boolean;
	createBackup: boolean;
}

export interface SyncStatus {
	overall: 'synced' | 'syncing' | 'error' | 'unknown';
	lastSyncTime: Date | null;
	totalItems: number;
	conflicts: Conflict[];
	recentActivity: ActivityItem[];
	notionCounts: Map<string, number>; // databaseId → count of pages
	obsidianCounts: Map<string, number>; // folder path → count of files
	syncedCount: number;
	pendingCount: number;
	errorCount: number;
	syncProgress?: {
		current: number;
		total: number;
	};
	isSyncing: boolean;
	lastSyncDuration?: number; // Duration in milliseconds
}

export interface ActivityItem {
	timestamp: Date;
	type: 'sync' | 'conflict' | 'error';
	message: string;
	itemPath?: string;
}

export enum SyncErrorType {
	NETWORK_ERROR = 'network_error',
	AUTH_ERROR = 'auth_error',
	PERMISSION_ERROR = 'permission_error',
	CONFLICT_ERROR = 'conflict_error',
	DATA_ERROR = 'data_error',
	FILE_SYSTEM_ERROR = 'filesystem_error'
}

export class SyncError extends Error {
	type: SyncErrorType;
	details: any;
	recoverable: boolean;

	constructor(type: SyncErrorType, message: string, details?: any, recoverable = true) {
		super(message);
		this.type = type;
		this.details = details;
		this.recoverable = recoverable;
	}
}

