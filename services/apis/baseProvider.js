class BaseProvider {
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

    // --- SHARED UTILS & HELPER LOGIC ---

    cleanAndParseJSON(rawText) {
        if (!rawText) return null;
        let cleaned = rawText.trim();
        if (cleaned.startsWith("```json")) {
            cleaned = cleaned.slice(7);
        } else if (cleaned.startsWith("```")) {
            cleaned = cleaned.slice(3);
        }
        if (cleaned.endsWith("```")) {
            cleaned = cleaned.slice(0, -3);
        }
        cleaned = cleaned.trim();
        return JSON.parse(cleaned);
    }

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
            
            // XỬ LÝ MẢNG ATTACHMENTS MỚI CHUẨN ĐA PHƯƠNG TIỆN
            const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
            if (turnAttachments && turnAttachments.length > 0) {
                for (const att of turnAttachments) {
                    if (att.type === 'image' && isMultimodal && att.data) {
                        parts.push({
                            type: "image_url",
                            image_url: { url: `data:${att.mimeType || "image/jpeg"};base64,${att.data}` }
                        });
                    } else if (att.type === 'text' && att.data) {
                        parts.push({
                            type: "text",
                            text: `--- ATTACHED FILE: ${att.name || 'Unnamed Code'} ---\n${att.data}\n--- END OF ATTACHED FILE ---`
                        });
                    }
                }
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

    async parseSSE(response, onChunk) {
        const body = response.body;
        if (!body) return [];
        const chunks = []; // Mảng tích lũy dữ liệu thô phục vụ in log debug

        const processLine = (line) => {
            const cleaned = line.trim();
            if (!cleaned) return;
            if (cleaned === "data: [DONE]") return;
            if (cleaned.startsWith("data: ")) {
                try {
                    const rawJson = cleaned.slice(6);
                    const json = JSON.parse(rawJson);
                    chunks.push(json); // Lưu trữ chunk JSON thô vào danh sách
                    
                    const delta = json.choices?.[0]?.delta;
                    const content = delta?.content || "";
                    const reasoning = delta?.reasoning_content || "";
                    
                    if (reasoning) {
                        onChunk(reasoning, true);
                    } else if (content) {
                        onChunk(content, false);
                    }
                } catch (e) {
                    // Bỏ qua lỗi cú pháp JSON dở dang
                }
            }
        };

        if (typeof body.getReader === "function") {
            const reader = body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (true) {
                const { value, done } = await reader.read();
                if (done) {
                    if (buffer.trim()) {
                        processLine(buffer);
                    }
                    break;
                }
                buffer += decoder.decode(value, { stream: true });
                let lines = buffer.split("\n");
                buffer = lines.pop();
                for (const line of lines) {
                    processLine(line);
                }
            }
        } else if (typeof body.on === "function") {
            await new Promise((resolve) => {
                let buffer = "";
                body.on("data", (chunk) => {
                    buffer += chunk.toString("utf8");
                    let lines = buffer.split("\n");
                    buffer = lines.pop();
                    for (const line of lines) {
                        processLine(line);
                    }
                });
                body.on("end", () => {
                    if (buffer.trim()) {
                        processLine(buffer);
                    }
                    resolve();
                });
            });
        }
        return chunks; // Trả về danh sách chứa toàn bộ các chunk thô
    }
}

module.exports = BaseProvider;