import { DatabaseMapping } from './types';

export interface PluginSettings {
	notionToken: string;
	databaseMappings: DatabaseMapping[];
	syncInterval: number;
	conflictResolution: 'ask' | 'notion' | 'obsidian' | 'timestamp';
	fileNameTemplate: string;
	fileNameDateField: 'created' | 'modified' | 'none';
}

export const DEFAULT_SETTINGS: PluginSettings = {
	notionToken: '',
	databaseMappings: [],
	syncInterval: 5,
	conflictResolution: 'ask',
	fileNameTemplate: '{title}.md',
	fileNameDateField: 'none'
};

