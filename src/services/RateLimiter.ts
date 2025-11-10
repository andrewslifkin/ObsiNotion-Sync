export class RateLimiter {
	private requests: number[] = [];
	private maxRequests: number;
	private windowMs: number;

	constructor(options: { requests: number; per: number }) {
		this.maxRequests = options.requests;
		this.windowMs = options.per;
	}

	async execute<T>(fn: () => Promise<T>): Promise<T> {
		await this.waitIfNeeded();

		try {
			const result = await fn();
			this.recordRequest();
			return result;
		} catch (error: any) {
			if (error.code === 'rate_limited' || error.status === 429) {
				await this.handleRateLimit(error);
				return this.execute(fn); // Retry
			}
			throw error;
		}
	}

	private async waitIfNeeded(): Promise<void> {
		const now = Date.now();
		// Remove requests outside the window
		this.requests = this.requests.filter(time => now - time < this.windowMs);

		if (this.requests.length >= this.maxRequests) {
			const oldestRequest = this.requests[0];
			const waitTime = this.windowMs - (now - oldestRequest);
			if (waitTime > 0) {
				await new Promise(resolve => setTimeout(resolve, waitTime));
			}
		}
	}

	private recordRequest(): void {
		this.requests.push(Date.now());
	}

	private async handleRateLimit(error: any): Promise<void> {
		// Check for retry-after header, default to 60 seconds if rate limited
		const retryAfter = error.headers?.['retry-after'] || 60;
		console.warn(`Rate limited, waiting ${retryAfter} seconds before retry...`);
		await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
	}
}

