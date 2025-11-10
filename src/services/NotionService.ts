import { Client } from '@notionhq/client';
import { RateLimiter } from './RateLimiter';
import { NotionPage } from '../types';
import { SyncError, SyncErrorType } from '../types';
import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';

// Custom fetch implementation using Node's https/http modules for Electron compatibility
function nodeFetch(url: string, options: any = {}): Promise<Response> {
	return new Promise((resolve, reject) => {
		const urlObj = new URL(url);
		const isHttps = urlObj.protocol === 'https:';
		const client = isHttps ? https : http;

		const requestOptions: any = {
			hostname: urlObj.hostname,
			port: urlObj.port || (isHttps ? 443 : 80),
			path: urlObj.pathname + urlObj.search,
			method: options.method || 'GET',
			headers: {
				...options.headers,
				'User-Agent': 'obsidian-notion-sync'
			}
		};

		const req = client.request(requestOptions, (res) => {
			const chunks: Buffer[] = [];

			res.on('data', (chunk) => {
				chunks.push(chunk);
			});

			res.on('end', () => {
				const body = Buffer.concat(chunks).toString();
				const status = res.statusCode || 0;
				const ok = status >= 200 && status < 300;
				
				// Create a headers-like object that works with the Notion client
				const headers: any = {
					get: (name: string) => {
						const lowerName = name.toLowerCase();
						for (const [key, value] of Object.entries(res.headers)) {
							if (key.toLowerCase() === lowerName) {
								return Array.isArray(value) ? value[0] : value;
							}
						}
						return null;
					},
					has: (name: string) => {
						const lowerName = name.toLowerCase();
						return Object.keys(res.headers).some(key => key.toLowerCase() === lowerName);
					}
				};
				
				// Copy all headers for compatibility
				Object.assign(headers, res.headers);
				
				const response: any = {
					ok,
					status,
					statusText: res.statusMessage || '',
					headers,
					text: () => Promise.resolve(body),
					json: async () => {
						try {
							return JSON.parse(body);
						} catch (e) {
							throw new Error(`Invalid JSON response: ${body}`);
						}
					},
					url: url
				};

				// For error responses, the Notion client expects to be able to read the body
				// So we resolve even for error status codes
				resolve(response as Response);
			});
		});

		req.on('error', (error) => {
			reject(error);
		});

		// Handle request timeout
		req.setTimeout(30000, () => {
			req.destroy();
			reject(new Error('Request timeout'));
		});

		if (options.body) {
			if (typeof options.body === 'string') {
				req.write(options.body);
			} else {
				req.write(JSON.stringify(options.body));
			}
		}

		req.end();
	});
}

export class NotionService {
	private client?: Client;
	private rateLimiter: RateLimiter;

	constructor(apiToken?: string) {
		if (apiToken) {
			// Use custom fetch to avoid CORS issues in Electron
			this.client = new Client({ 
				auth: apiToken,
				fetch: nodeFetch as any
			});
		}
		this.rateLimiter = new RateLimiter({ requests: 2, per: 1000 }); // 2 requests per second (conservative)
	}

	updateToken(apiToken: string): void {
		this.client = new Client({ 
			auth: apiToken,
			fetch: nodeFetch as any
		});
	}

	async authenticate(): Promise<{ success: boolean; message: string; user?: any }> {
		if (!this.client) {
			return { success: false, message: 'Notion client not initialized' };
		}

		try {
			// For authentication test, bypass rate limiter to avoid any delays
			const response = await this.client.users.me({});
			const isValid = response.type === 'person' || response.type === 'bot';
			return {
				success: isValid,
				message: isValid ? `Connected as ${response.name || 'User'}` : 'Invalid response type',
				user: response
			};
		} catch (error: any) {
			console.error('Notion authentication failed:', error);
			console.error('Error details:', {
				status: error.status,
				code: error.code,
				message: error.message,
				body: error.body,
				headers: error.headers,
				stack: error.stack
			});

			let message = 'Failed to connect to Notion';
			
			// Handle different error types from Notion API
			if (error.status === 401 || error.code === 'unauthorized') {
				message = 'Authentication failed: Invalid API token. Please check that your token is correct and that your integration has the necessary permissions.';
			} else if (error.status === 429 || error.code === 'rate_limited') {
				message = 'Rate limited: Too many requests. Please try again in a moment.';
			} else if (error.code === 'object_not_found') {
				message = 'API endpoint not found. This might be a Notion API issue.';
			} else if (error.code === 'invalid_json') {
				message = 'Invalid response from Notion API. Please check your network connection.';
			} else if (error.code === 'invalid_request_url') {
				message = 'Invalid API request. This might be a plugin configuration issue.';
			} else if (error.code === 'invalid_request') {
				message = 'Invalid API request. Please check your token format.';
			} else if (error.message) {
				message = `Error: ${error.message}`;
			} else if (error.body?.message) {
				message = `Error: ${error.body.message}`;
			} else if (typeof error === 'string') {
				message = `Error: ${error}`;
			} else {
				// Last resort: stringify the error
				message = `Error: ${JSON.stringify(error)}`;
			}

			return { success: false, message };
		}
	}

	async testDatabase(databaseId: string): Promise<{ success: boolean; message: string; database?: any }> {
		if (!this.client) {
			return { success: false, message: 'Notion client not initialized' };
		}

		try {
			const response = await this.rateLimiter.execute(async () => {
				return await this.client!.databases.retrieve({ database_id: databaseId });
			});
			
			// Extract title from response
			let title = 'Untitled';
			if ('title' in response && Array.isArray(response.title)) {
				title = response.title[0]?.plain_text || 'Untitled';
			} else if ('properties' in response) {
				// Try to find title property
				const titleProp = Object.values(response.properties).find((prop: any) => prop.type === 'title');
				if (titleProp) {
					title = 'Database';
				}
			}
			
			return {
				success: true,
				message: `Database "${title}" found`,
				database: response
			};
		} catch (error: any) {
			console.error('Database test failed:', error);
			let message = 'Failed to access database';
			if (error.status === 401) {
				message = 'Authentication failed: Invalid API token or insufficient permissions';
			} else if (error.status === 404) {
				message = 'Database not found: Invalid database ID or integration lacks access';
			} else if (error.status === 403) {
				message = 'Permission denied: Integration needs to be connected to this database';
			} else {
				message = error.message || message;
			}
			return { success: false, message };
		}
	}

	async queryDatabase(databaseId: string, modifiedField?: string): Promise<NotionPage[]> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		return await this.rateLimiter.execute(async () => {
			try {
				const allPages: NotionPage[] = [];
				let cursor: string | undefined = undefined;
				let hasMore = true;

				// Paginate through all results
				while (hasMore) {
					// If modifiedField is provided, try to sort by it; otherwise query without sort
					const queryOptions: any = {
						database_id: databaseId
					};
					
					if (modifiedField) {
						queryOptions.sorts = [{ property: modifiedField, direction: 'descending' }];
					}

					if (cursor) {
						queryOptions.start_cursor = cursor;
					}

					const response = await this.client!.databases.query(queryOptions);
					
					// Transform pages without blocks (blocks will be fetched on-demand during sync)
					const pages = response.results.map((page: any) => this.transformNotionPage({ ...page, blocks: [] }));
					allPages.push(...pages);

					// Check if there are more pages
					hasMore = response.has_more || false;
					cursor = response.next_cursor || undefined;
				}

				return allPages;
			} catch (error: any) {
				// Log detailed error information for debugging
				console.error('Error querying Notion database:', {
					databaseId,
					modifiedField,
					status: error.status,
					code: error.code,
					message: error.message,
					body: error.body
				});

				// Handle specific error cases
				if (error.status === 401) {
					throw new SyncError(
						SyncErrorType.AUTH_ERROR,
						'Notion authentication failed: Invalid API token or insufficient permissions',
						error
					);
				} else if (error.status === 403) {
					throw new SyncError(
						SyncErrorType.PERMISSION_ERROR,
						'Permission denied: Integration needs to be connected to this database. Please share the database with your integration.',
						error
					);
				} else if (error.status === 404) {
					throw new SyncError(
						SyncErrorType.DATA_ERROR,
						`Database not found: Invalid database ID "${databaseId}" or integration lacks access`,
						error
					);
				} else if (error.status === 429) {
					throw new SyncError(SyncErrorType.NETWORK_ERROR, 'Rate limited: Too many requests', error);
				}

				// Check if error is related to invalid sort property
				const errorMessage = error.message || error.body?.message || '';
				const errorCode = error.code || '';
				
				if (
					modifiedField && (
						errorCode === 'validation_error' ||
						errorMessage.toLowerCase().includes('property') ||
						errorMessage.toLowerCase().includes('sort') ||
						errorMessage.toLowerCase().includes('invalid')
					)
				) {
					// Try querying without sort - the field might not exist
					console.warn(`Sort field "${modifiedField}" not found, retrying without sort`);
					try {
						const allPages: NotionPage[] = [];
						let cursor: string | undefined = undefined;
						let hasMore = true;

						// Paginate through all results without sort
						while (hasMore) {
							const queryOptions: any = {
								database_id: databaseId
							};

							if (cursor) {
								queryOptions.start_cursor = cursor;
							}

							const response = await this.client!.databases.query(queryOptions);
							
							// Transform pages without blocks (blocks will be fetched on-demand during sync)
							const pages = response.results.map((page: any) => this.transformNotionPage({ ...page, blocks: [] }));
							allPages.push(...pages);

							// Check if there are more pages
							hasMore = response.has_more || false;
							cursor = response.next_cursor || undefined;
						}

						return allPages;
					} catch (retryError: any) {
						// If retry also fails, throw with more details
						const retryMessage = retryError.message || retryError.body?.message || 'Unknown error';
						throw new SyncError(
							SyncErrorType.DATA_ERROR,
							`Failed to query database: ${retryMessage}. Database ID: ${databaseId}`,
							retryError
						);
					}
				}

				// For other errors, provide detailed message
				const detailedMessage = errorMessage || errorCode || 'Unknown error';
				throw new SyncError(
					SyncErrorType.DATA_ERROR,
					`Failed to query database: ${detailedMessage}. Database ID: ${databaseId}`,
					error
				);
			}
		});
	}

	async getPage(pageId: string): Promise<NotionPage> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		return await this.rateLimiter.execute(async () => {
			try {
				const page = await this.client!.pages.retrieve({ page_id: pageId });
				const blocks = await this.getPageBlocks(pageId);
				return this.transformNotionPage({ ...page, blocks });
			} catch (error: any) {
				if (error.status === 401) {
					throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion authentication failed', error);
				}
				throw new SyncError(SyncErrorType.DATA_ERROR, 'Failed to retrieve page', error);
			}
		});
	}

	async getPageBlocks(pageId: string): Promise<any[]> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		const blocks: any[] = [];
		let cursor: string | undefined = undefined;

		do {
			const response = await this.rateLimiter.execute(async () => {
				return await this.client!.blocks.children.list({
					block_id: pageId,
					start_cursor: cursor
				});
			});

			blocks.push(...response.results);
			cursor = response.next_cursor || undefined;
		} while (cursor);

		return blocks;
	}

	async updatePage(pageId: string, content: string, properties: any): Promise<void> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		const blocks = this.markdownToBlocks(content);

		// Update properties - handle missing properties gracefully
		await this.rateLimiter.execute(async () => {
			try {
				await this.client!.pages.update({
					page_id: pageId,
					properties
				});
			} catch (error: any) {
				if (error.status === 401) {
					throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion authentication failed', error);
				}
				
				// Check if error is about a property not existing
				const errorMessage = error.message || error.body?.message || '';
				if (error.status === 400 && (
					errorMessage.toLowerCase().includes('is not a property') ||
					(errorMessage.toLowerCase().includes('property') && errorMessage.toLowerCase().includes('does not exist'))
				)) {
					// Try updating properties one by one, skipping invalid ones
					console.warn(`Some properties don't exist for page ${pageId}, attempting to update valid properties only`);
					
					// Get the page first to get the database ID, then get the database schema
					try {
						const page = await this.rateLimiter.execute(async () => {
							return await this.client!.pages.retrieve({ page_id: pageId });
						});
						
						// Get database ID from page parent
						const databaseId = (page as any).parent?.database_id;
						if (!databaseId) {
							throw new Error('Could not determine database ID from page');
						}
						
						// Get database schema to see what properties actually exist
						const database = await this.rateLimiter.execute(async () => {
							return await this.client!.databases.retrieve({ database_id: databaseId });
						});
						const schemaProperties = (database as any).properties || {};
						
						// Filter properties to only include those that exist in the schema
						const validProperties: any = {};
						for (const [key, value] of Object.entries(properties)) {
							if (schemaProperties[key]) {
								validProperties[key] = value;
							} else {
								console.warn(`Skipping property "${key}" - it doesn't exist in the database schema`);
							}
						}
						
						// Try updating with only valid properties
						if (Object.keys(validProperties).length > 0) {
							await this.rateLimiter.execute(async () => {
								await this.client!.pages.update({
									page_id: pageId,
									properties: validProperties
								});
							});
						} else {
							console.warn(`No valid properties to update for page ${pageId} - skipping property update`);
						}
					} catch (retryError: any) {
						// If we can't retrieve the page/database or update fails, log but don't fail completely
						console.warn(`Failed to update properties for page ${pageId}:`, retryError.message || retryError);
						// Continue - we'll still update the content
					}
				} else {
					// For other errors, throw as before
					throw new SyncError(SyncErrorType.DATA_ERROR, 'Failed to update page properties', error);
				}
			}
		});

		// Update content blocks
		await this.replacePageContent(pageId, blocks);
	}

	async createPage(databaseId: string, content: string, properties: any): Promise<string> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		const blocks = this.markdownToBlocks(content);

		// Create page - handle missing properties gracefully
		const page = await this.rateLimiter.execute(async () => {
			try {
				return await this.client!.pages.create({
					parent: { database_id: databaseId },
					properties
				});
			} catch (error: any) {
				if (error.status === 401) {
					throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion authentication failed', error);
				}
				
				// Check if error is about a property not existing
				const errorMessage = error.message || error.body?.message || '';
				if (error.status === 400 && (
					errorMessage.toLowerCase().includes('is not a property') ||
					errorMessage.toLowerCase().includes('property') && errorMessage.toLowerCase().includes('does not exist')
				)) {
					// Get database schema to see what properties exist
					try {
						const database = await this.rateLimiter.execute(async () => {
							return await this.client!.databases.retrieve({ database_id: databaseId });
						});
						const existingProperties = (database as any).properties || {};
						
						// Filter properties to only include those that exist
						const validProperties: any = {};
						for (const [key, value] of Object.entries(properties)) {
							if (existingProperties[key] || key in existingProperties) {
								validProperties[key] = value;
							} else {
								console.warn(`Skipping property "${key}" - it doesn't exist in the database`);
							}
						}
						
						// Try creating with only valid properties
						if (Object.keys(validProperties).length > 0) {
							return await this.rateLimiter.execute(async () => {
								return await this.client!.pages.create({
									parent: { database_id: databaseId },
									properties: validProperties
								});
							});
						} else {
							// If no valid properties, try with just title (required)
							const titleProp = Object.keys(properties).find(key => 
								existingProperties[key]?.type === 'title'
							);
							if (titleProp) {
								return await this.rateLimiter.execute(async () => {
									return await this.client!.pages.create({
										parent: { database_id: databaseId },
										properties: { [titleProp]: properties[titleProp] }
									});
								});
							}
							throw new SyncError(SyncErrorType.DATA_ERROR, 'No valid properties found for page creation', error);
						}
					} catch (retryError: any) {
						// If we can't retrieve the database or create fails, throw with details
						throw new SyncError(SyncErrorType.DATA_ERROR, `Failed to create page: ${retryError.message || errorMessage}`, retryError);
					}
				} else {
					// For other errors, throw as before
					throw new SyncError(SyncErrorType.DATA_ERROR, 'Failed to create page', error);
				}
			}
		});

		// Add content blocks
		if (blocks.length > 0) {
			await this.appendPageContent(page.id, blocks);
		}

		return page.id;
	}

	private async replacePageContent(pageId: string, newBlocks: any[]): Promise<void> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		// Get existing blocks
		const existingBlocks = await this.getPageBlocks(pageId);

		// Delete existing blocks
		for (const block of existingBlocks) {
			await this.rateLimiter.execute(async () => {
				try {
					await this.client!.blocks.delete({ block_id: block.id });
				} catch (error: any) {
					// Ignore errors for blocks that don't exist
					if (error.status !== 404) {
						console.warn('Failed to delete block:', error);
					}
				}
			});
		}

		// Add new blocks in batches
		if (newBlocks.length > 0) {
			await this.appendPageContent(pageId, newBlocks);
		}
	}

	private async appendPageContent(pageId: string, blocks: any[]): Promise<void> {
		if (!this.client) {
			throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion client not initialized');
		}

		const batchSize = 100;
		for (let i = 0; i < blocks.length; i += batchSize) {
			const batch = blocks.slice(i, i + batchSize);
			await this.rateLimiter.execute(async () => {
				try {
					await this.client!.blocks.children.append({
						block_id: pageId,
						children: batch
					});
				} catch (error: any) {
					if (error.status === 401) {
						throw new SyncError(SyncErrorType.AUTH_ERROR, 'Notion authentication failed', error);
					}
					throw new SyncError(SyncErrorType.DATA_ERROR, 'Failed to append blocks', error);
				}
			});
		}
	}

	private transformNotionPage(page: any): NotionPage {
		const titleProperty = Object.values(page.properties).find((prop: any) => prop.type === 'title') as any;
		const title = titleProperty?.title?.[0]?.plain_text || 'Untitled';

		const content = page.blocks || [];
		const contentHash = this.generateContentHash(content);

		// Extract created_time from page object (available in Notion API response)
		const createdDate = page.created_time 
			? new Date(page.created_time) 
			: new Date(page.last_edited_time); // Fallback to last_edited_time if created_time not available

		return {
			id: page.id,
			title,
			properties: page.properties,
			content,
			lastModified: new Date(page.last_edited_time),
			createdDate,
			contentHash
		};
	}

	private markdownToBlocks(markdown: string): any[] {
		const lines = markdown.split('\n');
		const blocks: any[] = [];

		for (const line of lines) {
			if (!line.trim()) {
				continue;
			}

			if (line.startsWith('# ')) {
				blocks.push({
					object: 'block',
					type: 'heading_1',
					heading_1: {
						rich_text: [{ type: 'text', text: { content: line.substring(2).trim() } }]
					}
				});
			} else if (line.startsWith('## ')) {
				blocks.push({
					object: 'block',
					type: 'heading_2',
					heading_2: {
						rich_text: [{ type: 'text', text: { content: line.substring(3).trim() } }]
					}
				});
			} else if (line.startsWith('### ')) {
				blocks.push({
					object: 'block',
					type: 'heading_3',
					heading_3: {
						rich_text: [{ type: 'text', text: { content: line.substring(4).trim() } }]
					}
				});
			} else {
				blocks.push({
					object: 'block',
					type: 'paragraph',
					paragraph: {
						rich_text: [{ type: 'text', text: { content: line } }]
					}
				});
			}
		}

		return blocks;
	}

	private generateContentHash(content: any[]): string {
		const contentString = JSON.stringify(content);
		let hash = 0;
		for (let i = 0; i < contentString.length; i++) {
			const char = contentString.charCodeAt(i);
			hash = ((hash << 5) - hash) + char;
			hash = hash & hash;
		}
		return hash.toString(36);
	}

	blocksToMarkdown(blocks: any[]): string {
		const lines: string[] = [];

		for (const block of blocks) {
			switch (block.type) {
				case 'heading_1':
					const h1Text = this.extractRichText(block.heading_1?.rich_text);
					if (h1Text) lines.push(`# ${h1Text}`);
					break;
				case 'heading_2':
					const h2Text = this.extractRichText(block.heading_2?.rich_text);
					if (h2Text) lines.push(`## ${h2Text}`);
					break;
				case 'heading_3':
					const h3Text = this.extractRichText(block.heading_3?.rich_text);
					if (h3Text) lines.push(`### ${h3Text}`);
					break;
				case 'paragraph':
					const paraText = this.extractRichText(block.paragraph?.rich_text);
					if (paraText) lines.push(paraText);
					break;
				case 'bulleted_list_item':
					const bulletText = this.extractRichText(block.bulleted_list_item?.rich_text);
					if (bulletText) lines.push(`- ${bulletText}`);
					break;
				case 'numbered_list_item':
					const numberedText = this.extractRichText(block.numbered_list_item?.rich_text);
					if (numberedText) lines.push(`1. ${numberedText}`);
					break;
				default:
					// For unsupported types, try to extract any rich_text
					const richText = this.extractRichText(block[block.type]?.rich_text);
					if (richText) lines.push(richText);
			}
		}

		return lines.join('\n');
	}

	private extractRichText(richText?: any[]): string {
		if (!richText || richText.length === 0) return '';
		return richText.map((item: any) => item.plain_text || item.text?.content || '').join('');
	}
}

