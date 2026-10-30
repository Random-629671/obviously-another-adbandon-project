const log = require('../../../utils/core/logger.js');

async function parseSSE(response, onChunk) {
    const body = response.body;
    if (!body) return { chunks: [], toolCalls: [] };
    const chunks = [];
    const toolCallsAccumulator = [];

    const processLine = (line) => {
        const cleaned = line.trim();
        if (!cleaned) return;
        
        if (cleaned.startsWith("data:")) {
            const rawJson = cleaned.slice(5).trim();
            if (rawJson === "[DONE]") {
                log.debug("[sseParser] SSE Stream transmission complete [DONE].");
                return;
            }
            
            try {
                const json = JSON.parse(rawJson);
                chunks.push(json);
                
                if (json.error) {
                    log.alert("[sseParser] SSE Stream error chunk received:", json.error);
                    if (onChunk) onChunk(`[ERROR] ${json.error.message || JSON.stringify(json.error)}`, false);
                    return;
                }
                
                const delta = json.choices?.[0]?.delta;
                if (!delta) return;

                const content = delta.content || "";
                const reasoning = delta.reasoning_content || delta.reasoning || "";
                
                if (onChunk) {
                    if (reasoning) {
                        onChunk(reasoning, true);
                    } else if (content) {
                        onChunk(content, false);
                    }
                }

                if (delta.tool_calls) {
                    log.debug("[sseParser] Tool calls detected inside SSE stream chunk:", JSON.stringify(delta.tool_calls));
                    for (const tc of delta.tool_calls) {
                        const idx = typeof tc.index === 'number' ? tc.index : 0;
                        if (!toolCallsAccumulator[idx]) {
                            toolCallsAccumulator[idx] = {
                                id: tc.id || `call_${Date.now()}_${idx}`,
                                type: "function",
                                function: { name: "", arguments: "" }
                            };
                        }
                        if (tc.id) toolCallsAccumulator[idx].id = tc.id;
                        if (tc.function) {
                            if (tc.function.name) toolCallsAccumulator[idx].function.name += tc.function.name;
                            if (tc.function.arguments) toolCallsAccumulator[idx].function.arguments += tc.function.arguments;
                        }
                    }
                }
            } catch (e) {
                log.debug("[sseParser] SSE Line JSON parsing failed:", e.message, "Raw line:", cleaned);
            }
        }
    };

    const decoder = new TextDecoder();
    let buffer = "";

    if (typeof body.getReader === "function") {
        const reader = body.getReader();
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();
            for (const line of lines) {
                processLine(line);
            }
        }
    } else if (body[Symbol.asyncIterator]) {
        for await (const chunk of body) {
            buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();
            for (const line of lines) {
                processLine(line);
            }
        }
    } else if (typeof body.on === "function") {
        await new Promise((resolve) => {
            body.on("data", (chunk) => {
                buffer += decoder.decode(chunk, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop();
                for (const line of lines) {
                    processLine(line);
                }
            });
            body.on("end", resolve);
        });
    }

    if (buffer.trim()) {
        processLine(buffer);
    }

    const validToolCalls = toolCallsAccumulator
        .filter(Boolean)
        .filter(tc => tc.function && tc.function.name);

    if (validToolCalls.length > 0) {
        log.info(`[sseParser] Reassembled ${validToolCalls.length} tool call(s) successfully from SSE chunks.`);
    }

    return { chunks, toolCalls: validToolCalls };
}

module.exports = {
    parseSSE
};