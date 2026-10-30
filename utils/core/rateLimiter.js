const log = require('./logger.js');

class RateLimiter {
    constructor() {
        this.queue = [];
        this.processing = false;
        this.minIntervalMs = 3000;
        this.lastRequestEndTime = 0;
    }

    async schedule(fn, maxRetries = 3) {
        return new Promise((resolve, reject) => {
            this.queue.push({ fn, maxRetries, resolve, reject });
            this._process();
        });
    }

    isRateLimitError(error) {
        if (!error) return false;
        const msg = (error.message || String(error)).toLowerCase();
        const status = error.status || error.statusCode || error.response?.status;
        return status === 429 || 
               msg.includes('429') || 
               msg.includes('too many requests') || 
               msg.includes('resource_exhausted') || 
               msg.includes('rate limit') ||
               msg.includes('quota exceeded');
    }

    async _process() {
        if (this.processing) return;
        if (this.queue.length === 0) return;

        this.processing = true;
        const { fn, maxRetries, resolve, reject } = this.queue.shift();

        const now = Date.now();
        const timeSinceLast = now - this.lastRequestEndTime;
        if (timeSinceLast < this.minIntervalMs) {
            const delayMs = this.minIntervalMs - timeSinceLast;
            log.debug(`[RateLimiter] Throttling API call. Delaying for ${delayMs}ms...`);
            await new Promise(r => setTimeout(r, delayMs));
        }

        let attempt = 0;
        let success = false;
        let result;
        let lastError;

        while (attempt <= maxRetries && !success) {
            try {
                attempt++;
                result = await fn();
                success = true;
            } catch (error) {
                lastError = error;
                if (this.isRateLimitError(error) && attempt <= maxRetries) {
                    const backoffMs = Math.pow(2, attempt) * 2000 + Math.floor(Math.random() * 1000);
                    log.warn(`[RateLimiter] Phát hiện lỗi HTTP 429 / Rate Limit (Thử lại ${attempt}/${maxRetries}). Đợi ${backoffMs}ms...`);
                    await new Promise(r => setTimeout(r, backoffMs));
                } else {
                    break;
                }
            }
        }

        this.lastRequestEndTime = Date.now();
        this.processing = false;

        if (success) {
            resolve(result);
        } else {
            reject(lastError);
        }

        setImmediate(() => this._process());
    }
}

module.exports = new RateLimiter();