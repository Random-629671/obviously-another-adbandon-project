/**
 * utils/rateLimiter.js
 * Tự định nghĩa hàng đợi kiểm soát tần suất gọi API (Rate Limit Defense)
 */
const log = require('./logger.js');

class RateLimiter {
    constructor() {
        this.queue = [];
        this.processing = false;
        this.minIntervalMs = 3000;
        this.lastRequestTime = 0;
    }

    async schedule(fn) {
        return new Promise((resolve, reject) => {
            this.queue.push({ fn, resolve, reject });
            this._process();
        });
    }

    async _process() {
        if (this.processing) return;
        if (this.queue.length === 0) return;

        this.processing = true;
        const { fn, resolve, reject } = this.queue.shift();

        const now = Date.now();
        const timeSinceLast = now - this.lastRequestTime;
        if (timeSinceLast < this.minIntervalMs) {
            const delayMs = this.minIntervalMs - timeSinceLast;
            log.debug(`[RateLimiter] Throttling API call. Delaying for ${delayMs}ms...`);
            await new Promise(r => setTimeout(r, delayMs));
        }

        try {
            this.lastRequestTime = Date.now();
            const result = await fn();
            resolve(result);
        } catch (error) {
            reject(error);
        } finally {
            this.processing = false;
            setImmediate(() => this._process());
        }
    }
}

module.exports = new RateLimiter();
