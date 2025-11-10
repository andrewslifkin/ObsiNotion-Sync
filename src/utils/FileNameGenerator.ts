/**
 * Utility functions for generating file names from templates
 */

export interface FileNameOptions {
	template: string;
	title: string;
	date?: Date;
	sequentialNumber?: number;
}

/**
 * Generates a file name from a template string
 * Supports placeholders:
 * - {title} - Page title (preserves spaces)
 * - {title:slug} - Page title as URL-friendly slug (lowercase, hyphens)
 * - {title:snake} - Page title in snake_case (lowercase, underscores)
 * - {date} - Date in default format (YYYY-MM-DD)
 * - {date:FORMAT} - Custom date format (e.g., {date:YYYY-MM-DD}, {date:MM-DD-YYYY}, {date:MM-DD-YY})
 * - {number} - Sequential number
 * - {number:PADDING} - Padded number (e.g., {number:000} for 001, 002, etc.)
 */
export function generateFileName(options: FileNameOptions): string {
	let fileName = options.template;

	// Replace {title} and {title:format} placeholders
	const titleRegex = /\{title(?::([^}]+))?\}/g;
	fileName = fileName.replace(titleRegex, (match, format) => {
		if (format === 'slug') {
			return formatTitleSlug(options.title);
		} else if (format === 'snake') {
			return formatTitleSnake(options.title);
		} else {
			// Default: preserve spaces, only remove invalid characters
			return sanitizeTitle(options.title, true);
		}
	});

	// Replace {date} and {date:FORMAT} placeholders
	if (options.date) {
		// Default date format
		fileName = fileName.replace(/\{date\}/g, formatDate(options.date, 'YYYY-MM-DD'));

		// Custom date formats
		const dateFormatRegex = /\{date:([^}]+)\}/g;
		fileName = fileName.replace(dateFormatRegex, (match, format) => {
			return formatDate(options.date!, format);
		});
	} else {
		// Remove date placeholders if no date provided
		fileName = fileName.replace(/\{date(?::[^}]+)?\}/g, '');
	}

	// Replace {number} and {number:PADDING} placeholders
	if (options.sequentialNumber !== undefined) {
		// Default number format
		fileName = fileName.replace(/\{number\}/g, options.sequentialNumber.toString());

		// Custom number padding
		const numberFormatRegex = /\{number:([^}]+)\}/g;
		fileName = fileName.replace(numberFormatRegex, (match, padding) => {
			return formatNumber(options.sequentialNumber!, padding);
		});
	} else {
		// Remove number placeholders if no number provided
		fileName = fileName.replace(/\{number(?::[^}]+)?\}/g, '');
	}

	// Clean up multiple spaces (but preserve single spaces)
	fileName = fileName.replace(/\s{2,}/g, ' ');
	
	// Trim leading/trailing spaces and separators
	fileName = fileName.trim().replace(/^[-_]+|[-_]+$/g, '');

	// Ensure .md extension
	if (!fileName.toLowerCase().endsWith('.md')) {
		fileName += '.md';
	}

	// Final sanitization - remove invalid characters but preserve spaces
	fileName = sanitizeFileName(fileName, true);

	return fileName;
}

/**
 * Formats a date according to the specified format string
 * Supports: YYYY, MM, DD, YY, M, D
 * Common formats: YYYY-MM-DD, MM-DD-YYYY, MM-DD-YY, DD-MM-YYYY, etc.
 */
function formatDate(date: Date, format: string): string {
	const year = date.getFullYear();
	const month = date.getMonth() + 1;
	const day = date.getDate();

	let formatted = format;
	formatted = formatted.replace(/YYYY/g, year.toString());
	formatted = formatted.replace(/YY/g, year.toString().slice(-2));
	formatted = formatted.replace(/MM/g, month.toString().padStart(2, '0'));
	formatted = formatted.replace(/M/g, month.toString());
	formatted = formatted.replace(/DD/g, day.toString().padStart(2, '0'));
	formatted = formatted.replace(/D/g, day.toString());

	return formatted;
}

/**
 * Formats a number with padding
 * Padding format should be like "000" for 3-digit padding, "0000" for 4-digit, etc.
 */
function formatNumber(number: number, padding: string): string {
	// Extract the number of digits from padding string (e.g., "000" -> 3)
	const digits = padding.length;
	return number.toString().padStart(digits, '0');
}

/**
 * Sanitizes a title for use in a filename
 * Removes invalid characters but optionally preserves spaces
 */
function sanitizeTitle(title: string, preserveSpaces: boolean = false): string {
	let sanitized = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
	
	if (!preserveSpaces) {
		sanitized = sanitized.replace(/\s+/g, '_');
		sanitized = sanitized.replace(/_{2,}/g, '_');
		sanitized = sanitized.replace(/^_+|_+$/g, '');
	} else {
		// Just clean up multiple spaces
		sanitized = sanitized.replace(/\s{2,}/g, ' ').trim();
	}
	
	return sanitized;
}

/**
 * Formats title as URL-friendly slug (lowercase, spaces to hyphens)
 */
function formatTitleSlug(title: string): string {
	return title
		.toLowerCase()
		.replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
		.replace(/\s+/g, '-')
		.replace(/-{2,}/g, '-')
		.replace(/^-+|-+$/g, '');
}

/**
 * Formats title as snake_case (lowercase, spaces to underscores)
 */
function formatTitleSnake(title: string): string {
	return title
		.toLowerCase()
		.replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
		.replace(/\s+/g, '_')
		.replace(/_{2,}/g, '_')
		.replace(/^_+|_+$/g, '');
}

/**
 * Final sanitization of the complete filename
 * Ensures no invalid characters remain, optionally preserves spaces
 */
function sanitizeFileName(fileName: string, preserveSpaces: boolean = false): string {
	// Remove invalid characters
	let sanitized = fileName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
	
	if (!preserveSpaces) {
		sanitized = sanitized.replace(/\s+/g, '_');
		sanitized = sanitized.replace(/_{2,}/g, '_');
		sanitized = sanitized.replace(/^_+|_+$/g, '');
	} else {
		// Just clean up multiple spaces
		sanitized = sanitized.replace(/\s{2,}/g, ' ');
	}
	
	return sanitized.trim();
}

