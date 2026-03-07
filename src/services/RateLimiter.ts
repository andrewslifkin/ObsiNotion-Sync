export class RateLimiter {
	private requests: number[] = [];
	private maxRequests: number;
	private windowMs: number;
	private maxRetries: number;

	constructor(options: { requests: number; per: number; maxRetries?: number }) {
		this.maxRequests = options.requests;
		this.windowMs = options.per;
		this.maxRetries = options.maxRetries ?? 5;
	}

	async execute<T>(fn: () => Promise<T>, attempt: number = 0): Promise<T> {
		await this.waitIfNeeded();

		try {
			const result = await fn();
			this.recordRequest();
			return result;
		} catch (error: any) {
			if ((error.code === 'rate_limited' || error.status === 429) && attempt < this.maxRetries) {
				await this.handleRateLimit(error, attempt);
				return this.execute(fn, attempt + 1);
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

	private async handleRateLimit(error: any, attempt: number): Promise<void> {
		const retryAfterHeader = error.headers?.['retry-after'];
		// Use Retry-After header if present, otherwise exponential backoff: 1s, 2s, 4s, 8s, 16s
		const waitSeconds = retryAfterHeader ? Number(retryAfterHeader) : Math.pow(2, attempt);
		console.warn(`Rate limited (attempt ${attempt + 1}/${this.maxRetries}), waiting ${waitSeconds}s before retry...`);
		await new Promise(resolve => setTimeout(resolve, waitSeconds * 1000));
	}
}

