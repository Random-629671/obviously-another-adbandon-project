/**
 * Lớp trừu tượng BaseProvider làm hợp đồng (Interface) cho các API Provider.
 * Chứa các phương thức helper chia sẻ tài nguyên và xử lý stream/dữ liệu OpenAI/Gemini.
 */
class BaseProvider {
    /**
     * Khởi tạo kết nối API và tạo System Instruction dựa trên Persona
     */
    async init(config, state, toolList) {
        throw new Error("init() must be implemented by the provider class");
    }

    /**
     * Gửi tin nhắn và nhận phản hồi cấu trúc hoặc dạng stream thô
     * @param {Array} prompt - Danh sách các prompt turns
     * @param {Array} historyTurns - Danh sách lịch sử chat
     * @param {Function} onChunk - Callback để gửi dữ liệu stream về UI
     */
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

    // --- REFACTORED SHARED LOGIC ---

    getNestedValue(obj, pathStr) {
        if (!pathStr) return "";
        return pathStr.split('.').reduce((acc, part) => acc && acc[part], obj);
    }

    convertArgsObjectToArray(funcName, argsObj) {
        const tool = this.toolList.find(t => t.name === funcName);
        if (!tool || !tool.parameters || !tool.parameters.call) return [];
        const paramNames = tool.parameters.call.split(',').map(p => p.trim());
        return paramNames.map(name => {
            const val = argsObj[name];
            return val !== undefined ? val : null;
        });
    }

    combineSequentialTurnsForOpenAI(turns, isMultimodal) {
        const merged = [];
        let currentGroup = null;

        for (const turn of turns) {
            let role = turn.role === "model" ? "assistant" : turn.role;
            if (role === "system") {
                role = "system";
            }

            let textContent = turn.text || "";
            if (turn.isThought && textContent) {
                textContent = `<think>${textContent}</think>`;
            }

            const parts = [];
            if (turn.attachment && turn.attachment.data && isMultimodal) {
                parts.push({
                    type: "image_url",
                    image_url: { url: `data:${turn.attachment.mimeType || "image/jpeg"};base64,${turn.attachment.data}` }
                });
            }
            if (textContent) {
                parts.push({ type: "text", text: textContent });
            }

            if (!currentGroup || currentGroup.role !== role) {
                if (currentGroup) {
                    if (currentGroup.content.length === 1 && currentGroup.content[0].type === "text") {
                        currentGroup.content = currentGroup.content[0].text;
                    }
                    merged.push(currentGroup);
                }
                currentGroup = { role, content: parts };
            } else {
                currentGroup.content.push(...parts);
            }
        }
        if (currentGroup) {
            if (currentGroup.content.length === 1 && currentGroup.content[0].type === "text") {
                currentGroup.content = currentGroup.content[0].text;
            }
            merged.push(currentGroup);
        }
        return merged;
    }

    mapToolsToOpenAI(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            const decl = {
                type: "function",
                function: { name: tool.name, description: tool.description }
            };
            if (tool.parameters && tool.parameters.properties) {
                decl.function.parameters = { type: "object", properties: {}, additionalProperties: false };
                if (tool.parameters.required) decl.function.parameters.required = tool.parameters.required;
                for (const [key, prop] of Object.entries(tool.parameters.properties)) {
                    decl.function.parameters.properties[key] = {
                        type: prop.type === "NUMBER" ? "number" : "string",
                        description: prop.description
                    };
                    if (prop.enum) decl.function.parameters.properties[key].enum = prop.enum;
                }
            }
            return decl;
        });
    }

    /**
     * Tiêu chuẩn hóa xử lý luồng stream Server-Sent Events (SSE) cho OpenAI/Nvidia NIM
     * Hỗ trợ tự động bóc tách reasoning_content thô
     */
    async parseSSE(response, onChunk) {
        const body = response.body;
        if (!body) return;

        if (typeof body.getReader === "function") {
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let lines = buffer.split("\n");
                buffer = lines.pop();
                for (const line of lines) {
                    const cleaned = line.trim();
                    if (!cleaned) continue;
                    if (cleaned === "data: [DONE]") continue;
                    if (cleaned.startsWith("data: ")) {
                        try {
                            const json = JSON.parse(cleaned.slice(6));
                            const delta = json.choices?.[0]?.delta;
                            const content = delta?.content || "";
                            const reasoning = delta?.reasoning_content || "";
                            
                            // Phân luồng dữ liệu thô: reasoning (isThought=true) vs text thường (isThought=false)
                            if (reasoning) {
                                onChunk(reasoning, true);
                            } else if (content) {
                                onChunk(content, false);
                            }
                        } catch (e) {}
                    }
                }
            }
        } else if (typeof body.on === "function") {
            return new Promise((resolve) => {
                let buffer = "";
                body.on("data", (chunk) => {
                    buffer += chunk.toString("utf8");
                    let lines = buffer.split("\n");
                    buffer = lines.pop();
                    for (const line of lines) {
                        const cleaned = line.trim();
                        if (!cleaned) continue;
                        if (cleaned === "data: [DONE]") continue;
                        if (cleaned.startsWith("data: ")) {
                            try {
                                const json = JSON.parse(cleaned.slice(6));
                                const delta = json.choices?.[0]?.delta;
                                const content = delta?.content || "";
                                const reasoning = delta?.reasoning_content || "";

                                if (reasoning) {
                                    onChunk(reasoning, true);
                                } else if (content) {
                                    onChunk(content, false);
                                }
                            } catch (e) {}
                        }
                    }
                });
                body.on("end", () => {
                    resolve();
                });
            });
        }
    }
}

module.exports = BaseProvider;