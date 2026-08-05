const log = require('../../utils/core/logger.js');

class BaseProvider {
    static defaultDailySummarySchema = {
        type: "object",
        properties: {
            summary: { type: "string" },
            interests: { type: "array", items: { type: "string" } },
            sentiment: {
                type: "object",
                properties: {
                    tone: { type: "string" },
                    reaction: { type: "string" }
                },
                required: ["tone", "reaction"],
                additionalProperties: false
            },
            improvementRoom: { type: "array", items: { type: "string" } },
            openloop: { type: "array", items: { type: "string" } }
        },
        required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"],
        additionalProperties: false
    };

    static defaultOverallSummarySchema = {
        type: "object",
        properties: {
            overallSummary: { type: "string" },
            overallInterests: { type: "array", items: { type: "string" } },
            overallSentiment: {
                type: "object",
                properties: {
                    overall_tone: { type: "string" },
                    recent_reaction: { type: "string" }
                },
                required: ["overall_tone", "recent_reaction"],
                additionalProperties: false
            },
            improvementRoom: { type: "array", items: { type: "string" } },
            overallOpenloop: { type: "array", items: { type: "string" } }
        },
        required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"],
        additionalProperties: false
    };

    constructor() {
        this.dailySummarySchema = BaseProvider.dailySummarySchema;
        this.overallSummarySchema = BaseProvider.overallSummarySchema;
    }

    async init(config, state, toolList) {
        throw new Error("init() must be implemented by the provider class");
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null) {
        throw new Error("sendMessage() must be implemented by the provider class");
    }

    async dailySummary(prompt) {
        throw new Error("dailySummary() must be implemented by the provider class");
    }

    async overallSummary(prompt) {
        throw new Error("overallSummary() must be implemented by the provider class");
    }

    async proactiveMessageMaker(prompt) {
        return "";
    }

    async initalMessageMaker(prompt) {
        return "";
    }

    repairJSONString(jsonStr) {
        let repaired = "";
        let openBraces = 0;
        let openBrackets = 0;
        let inString = false;
        let escapeNext = false;

        for (let i = 0; i < jsonStr.length; i++) {
            const char = jsonStr[i];

            if (escapeNext) {
                repaired += char;
                escapeNext = false;
                continue;
            }

            if (char === '\\') {
                repaired += char;
                escapeNext = true;
                continue;
            }

            if (char === '"') {
                inString = !inString;
                repaired += char;
                continue;
            }

            if (inString) {
                // Thoát hiểm các ký tự xuống dòng vật lý nằm bên trong chuỗi giá trị JSON
                if (char === '\n') {
                    repaired += '\\n';
                } else if (char === '\r') {
                    repaired += '\\r';
                } else {
                    repaired += char;
                }
            } else {
                if (char === '{') openBraces++;
                else if (char === '}') openBraces--;
                else if (char === '[') openBrackets++;
                else if (char === ']') openBrackets--;
                repaired += char;
            }
        }

        // Nếu chuỗi bị đứt gãy lúc đang viết dở dang, chủ động đóng dấu ngoặc kép
        if (inString) {
            repaired += '"';
        }

        // Bổ sung các ngoặc đóng bị khuyết
        while (openBrackets > 0) {
            repaired += ']';
            openBrackets--;
        }
        while (openBraces > 0) {
            repaired += '}';
            openBraces--;
        }

        // Loại bỏ dấu phẩy dư thừa ở phần cuối mảng hoặc đối tượng (Trailing commas)
        repaired = repaired.replace(/,\s*([\]}])/g, '$1');

        return repaired;
    }

    /**
     * Định vị khối JSON cân bằng ngoặc nhọn thực tế (Balanced Braces Matching)
     * Thiết kế thông minh rà soát tất cả dấu ngoặc mở '{' để lọc khối JSON Companion chính xác nhất,
     * tránh nhận nhầm các ký tự ngoặc nhọn đơn lẻ trong chuỗi văn bản tự do trước đó.
     */
    findBalancedJSONObject(str) {
        const braceIndices = [];
        for (let i = 0; i < str.length; i++) {
            if (str[i] === '{') {
                braceIndices.push(i);
            }
        }

        let bestBlock = null;

        for (const startIndex of braceIndices) {
            let braceCount = 0;
            let inString = false;
            let escapeNext = false;
            let foundBalanced = false;
            let blockContent = null;

            for (let i = startIndex; i < str.length; i++) {
                const char = str[i];
                if (escapeNext) {
                    escapeNext = false;
                    continue;
                }
                if (char === '\\') {
                    escapeNext = true;
                    continue;
                }
                if (char === '"') {
                    inString = !inString;
                    continue;
                }
                if (!inString) {
                    if (char === '{') {
                        braceCount++;
                    } else if (char === '}') {
                        braceCount--;
                        if (braceCount === 0) {
                            blockContent = str.slice(startIndex, i + 1);
                            foundBalanced = true;
                            break;
                        }
                    }
                }
            }

            if (foundBalanced && blockContent) {
                // Ưu tiên khối JSON chứa các thuộc tính đặc trưng của Companion Response
                if (blockContent.includes('"overallTone"') || blockContent.includes('"segments"')) {
                    return blockContent;
                }
                if (!bestBlock || blockContent.length > bestBlock.length) {
                    bestBlock = blockContent;
                }
            }
        }

        if (bestBlock) return bestBlock;

        // Fallback: Nếu không khớp khối cân bằng hoàn hảo nào, dùng dấu '{' đầu tiên đến hết chuỗi
        const firstBrace = str.indexOf('{');
        if (firstBrace !== -1) {
            return str.slice(firstBrace);
        }

        return null;
    }

    cleanAndParseJSON(rawText, fallbackObj = null) {
        if (!rawText) return fallbackObj;
        let cleaned = rawText.trim();

        // Sử dụng thuật toán đếm ngoặc cân bằng để định vị khối JSON chính xác
        const jsonBlock = this.findBalancedJSONObject(cleaned);
        if (jsonBlock) {
            cleaned = jsonBlock;
        } else {
            // Cắt giảm khối mã markdown nếu không tìm thấy cặp ngoặc nhọn cân bằng
            if (cleaned.startsWith("```json")) {
                cleaned = cleaned.slice(7);
            } else if (cleaned.startsWith("```")) {
                cleaned = cleaned.slice(3);
            }
            if (cleaned.endsWith("```")) {
                cleaned = cleaned.slice(0, -3);
            }
            cleaned = cleaned.trim();
        }

        cleaned = this.repairJSONString(cleaned);

        try {
            return JSON.parse(cleaned);
        } catch (e) {
            log.warn("[BaseProvider] Phân tích JSON thất bại sau khi sửa đổi, trả về cấu trúc thô mặc định. Lỗi:", e.message);
            if (fallbackObj !== null) {
                return fallbackObj;
            }
            return {
                overallTone: "neutral",
                segments: [{ tone: "neutral", message: rawText }]
            };
        }
    }

    getNestedValue(obj, pathStr) {
        if (!pathStr) return "";
        return pathStr.split('.').reduce((acc, part) => acc && acc[part], obj);
    }

    combineSequentialTurnsForOpenAI(turns, isMultimodal) {
        const messages = [];

        for (const turn of turns) {
            let role = turn.role === "model" ? "assistant" : turn.role;

            // 1. Ánh xạ Native Tool Call (Assistant)
            if (role === "assistant" && turn.toolCalls && turn.toolCalls.length > 0) {
                messages.push({
                    role: "assistant",
                    content: turn.text || null,
                    tool_calls: turn.toolCalls.map(tc => ({
                        id: tc.id,
                        type: "function",
                        function: {
                            name: tc.name,
                            arguments: typeof tc.args === "string" ? tc.args : JSON.stringify(tc.args || {})
                        }
                    }))
                });
            }
            // 2. Ánh xạ Native Tool Response (Tool role)
            else if (turn.role === "system" && turn.toolResult) {
                messages.push({
                    role: "tool",
                    tool_call_id: turn.toolResult.id,
                    name: turn.toolResult.name,
                    content: turn.toolResult.text
                });
            }
            // 3. Lượt văn bản hội thoại thông thường
            else {
                if (role === "system") {
                    role = "user"; // Fallback để đảm bảo tính an toàn cấu trúc hội thoại
                }

                let textContent = turn.text || "";
                if (turn.isThought && textContent) {
                    textContent = `<think>${textContent}</think>`;
                }

                const contentParts = [];
                const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
                if (turnAttachments && turnAttachments.length > 0) {
                    for (const att of turnAttachments) {
                        if (att.type === 'image' && isMultimodal) {
                            // Ưu tiên sử dụng cloudUrl trực tiếp, nếu không có mới fallback về Base64 cục bộ
                            const imageUrl = att.cloudUrl || (att.data ? `data:${att.mimeType || "image/jpeg"};base64,${att.data}` : null);
                            if (imageUrl) {
                                contentParts.push({
                                    type: "image_url",
                                    image_url: { url: imageUrl }
                                });
                            }
                        } else if (att.type === 'video' && isMultimodal) {
                            // CHỈ sử dụng cloudUrl trực tiếp cho video_url.
                            if (att.cloudUrl) {
                                contentParts.push({
                                    type: "video_url",
                                    video_url: { url: att.cloudUrl }
                                });
                            } else {
                                contentParts.push({
                                    type: "text",
                                    text: `--- ATTACHED VIDEO: ${att.name || 'Unnamed Video'} (${att.mimeType || 'video/mp4'}) [Cloud Upload Unavailable - Inline base64 video is not supported by the API Provider] ---`
                                });
                            }
                        } else if (att.type === 'text' && att.data) {
                            contentParts.push({
                                type: "text",
                                text: `--- ATTACHED FILE: ${att.name || 'Unnamed Code'} ---\n${att.data}\n--- END OF ATTACHED FILE ---`
                            });
                        }
                    }
                }

                if (textContent) {
                    contentParts.push({ type: "text", text: textContent });
                }

                let finalContent = contentParts;
                if (contentParts.length === 1 && contentParts[0].type === "text") {
                    finalContent = contentParts[0].text;
                } else if (contentParts.length === 0) {
                    finalContent = "";
                }

                messages.push({
                    role: role,
                    content: finalContent
                });
            }
        }
        return messages;
    }

    async parseSSE(response, onChunk) {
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
                    log.debug("[BaseProvider] SSE Stream transmission complete [DONE].");
                    return;
                }
                
                try {
                    const json = JSON.parse(rawJson);
                    chunks.push(json);
                    
                    // KIỂM TRA VÀ HIỂN THỊ LỖI PHÁT SINH TRONG QUÁ TRÌNH STREAMING
                    if (json.error) {
                        log.alert("[BaseProvider] SSE Stream error chunk received:", json.error);
                        onChunk(`[ERROR] ${json.error.message || JSON.stringify(json.error)}`, false);
                        return;
                    }
                    
                    const delta = json.choices?.[0]?.delta;
                    if (!delta) return;

                    const content = delta.content || "";
                    const reasoning = delta.reasoning_content || delta.reasoning || "";
                    
                    if (reasoning) {
                        onChunk(reasoning, true);
                    } else if (content) {
                        onChunk(content, false);
                    }

                    if (delta.tool_calls) {
                        log.debug("[BaseProvider] Tool calls detected inside SSE stream chunk:", JSON.stringify(delta.tool_calls));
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
                    log.debug("[BaseProvider] SSE Line JSON parsing failed:", e.message, "Raw line:", cleaned);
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
                let lines = buffer.split("\n");
                buffer = lines.pop();
                for (const line of lines) {
                    processLine(line);
                }
            }
        } else if (body[Symbol.asyncIterator]) {
            for await (const chunk of body) {
                buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
                let lines = buffer.split("\n");
                buffer = lines.pop();
                for (const line of lines) {
                    processLine(line);
                }
            }
        } else if (typeof body.on === "function") {
            await new Promise((resolve) => {
                body.on("data", (chunk) => {
                    buffer += decoder.decode(chunk, { stream: true });
                    let lines = buffer.split("\n");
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
            log.info(`[BaseProvider] Reassembled ${validToolCalls.length} tool call(s) successfully from SSE chunks.`);
        }

        return { chunks, toolCalls: validToolCalls };
    }
}

module.exports = BaseProvider;