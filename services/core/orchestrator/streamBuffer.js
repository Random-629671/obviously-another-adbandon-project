const { createEnvelope } = require('../../../utils/core/contracts/envelopeContract.js');

/**
 * Quản lý bộ đệm streaming text/thought để tối ưu tần suất gửi IPC sang Renderer UI theo chuẩn ChatEnvelope.
 */
class StreamBuffer {
    constructor({
        flushIntervalMs = 30,
        uiType = "text",
        agentName = null,
        agentKey = null,
        onFlush = () => {}
    } = {}) {
        this.flushIntervalMs = flushIntervalMs;
        this.uiType = uiType;
        this.agentName = agentName;
        this.agentKey = agentKey;
        this.onFlush = onFlush;

        this.text = "";
        this.thoughts = "";
        this.timer = null;
    }

    queueChunk(chunk, isThought) {
        if (isThought) {
            this.thoughts += chunk;
        } else {
            this.text += chunk;
        }

        if (!this.timer) {
            this.timer = setTimeout(() => this.flush(), this.flushIntervalMs);
        }
    }

    clear() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.text = "";
        this.thoughts = "";
    }

    flush() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }

        if (!this.text && !this.thoughts) return;

        const envelopes = [];

        if (this.thoughts) {
            envelopes.push(createEnvelope({
                type: this.uiType === "swarm_step" ? "swarm_step" : "thought",
                content: this.thoughts,
                tone: "neutral",
                meta: {
                    isThought: true,
                    isChunk: true,
                    agentName: this.agentName,
                    agentKey: this.agentKey
                }
            }));
            this.thoughts = "";
        }

        if (this.text) {
            envelopes.push(createEnvelope({
                type: this.uiType === "swarm_step" ? "swarm_step" : "text",
                content: this.text,
                tone: "neutral",
                meta: {
                    isThought: false,
                    isChunk: true,
                    agentName: this.agentName,
                    agentKey: this.agentKey
                }
            }));
            this.text = "";
        }

        if (envelopes.length > 0) {
            this.onFlush(envelopes);
        }
    }

    destroy({ flush = true } = {}) {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (flush) {
            this.flush();
        } else {
            this.text = "";
            this.thoughts = "";
        }
    }
}

module.exports = StreamBuffer;