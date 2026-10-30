const { createThoughtSegment, createTextSegment, createSwarmStepSegment } = require('./segmentFactory.js');

/**
 * Quản lý bộ đệm streaming text/thought để tối ưu tần suất gửi IPC sang Renderer UI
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

    flush() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }

        if (!this.text && !this.thoughts) return;

        const segments = [];

        if (this.thoughts) {
            if (this.uiType === "swarm_step") {
                segments.push(createSwarmStepSegment({
                    content: this.thoughts,
                    agentName: this.agentName,
                    agentKey: this.agentKey,
                    isThought: true
                }));
            } else {
                segments.push(createThoughtSegment({
                    content: this.thoughts,
                    agentName: this.agentName,
                    agentKey: this.agentKey
                }));
            }
            this.thoughts = "";
        }

        if (this.text) {
            if (this.uiType === "swarm_step") {
                segments.push(createSwarmStepSegment({
                    content: this.text,
                    agentName: this.agentName,
                    agentKey: this.agentKey,
                    isThought: false
                }));
            } else {
                segments.push(createTextSegment({
                    content: this.text,
                    agentName: this.agentName,
                    agentKey: this.agentKey
                }));
            }
            this.text = "";
        }

        if (segments.length > 0) {
            this.onFlush(segments);
        }
    }

    destroy() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.flush();
    }
}

module.exports = StreamBuffer;