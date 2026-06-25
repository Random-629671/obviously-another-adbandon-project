const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const { GoogleGenAI } = require('@google/genai');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js');

class GeminiProvider extends BaseProvider {
    constructor() {
        super();
        this.chatAPI = null;
        this.modelNameChat = "gemini-2.5-flash";
        this.modelNameSummarizeAnalyze = "gemini-2.5-flash";
        this.toolList = [];
        this.modelParams = {};
        this.capacity = {};
        this.state = null;
    }

    async init(config, state, toolList) {
        this.state = state;
        this.toolList = toolList;
        const apiKey = config.apis?.ext || config.apis?.gemini?.apiKey || process.env.GEMINI_API_KEY;
        this.chatAPI = new GoogleGenAI({ apiKey: apiKey });

        this.modelNameChat = config.apis?.gemini?.model || "gemini-2.5-flash";
        this.modelNameSummarizeAnalyze = this.modelNameChat;

        this.modelParams = await modelParamsHandler.getParams(this.modelNameChat);
        this.capacity = await modelParamsHandler.getCapacity(this.modelNameChat);
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null) {
        try {
            const chatMode = this.state.config.chat_mode || "neuro";
            const ins = promptGen.getSystemInstruction(
                this.state.persona,
                this.state.historyLite,
                this.state.interestData,
                this.state.notebook,
                this.capacity.isNativeTools ? this.toolList : [],
                this.state.example,
                chatMode
            );

            const combinedTurns = this.combineSequentialTurns([...historyTurns, ...prompt], this.capacity.isMultimodal);
            const contents = [];
            let systemInstruction = ins;

            for (const item of combinedTurns) {
                if (item.role === "system") {
                    systemInstruction += "\n" + item.parts.map(p => p.text).join("\n");
                } else {
                    contents.push(item);
                }
            }

            const config = {
                systemInstruction: systemInstruction
            };

            // Tự động kích hoạt thinking_config trên các mô hình Gemini hỗ trợ suy nghĩ
            if (this.modelNameChat.startsWith("gemini-2.5") || this.modelNameChat.startsWith("gemini-3")) {
                config.thinkingConfig = {
                    includeThoughts: true
                };
            }

            if (chatMode === "neuro") {
                config.responseMimeType = 'application/json';
                config.responseSchema = {
                    type: 'OBJECT',
                    properties: {
                        overallTone: { type: 'STRING' },
                        segments: {
                            type: 'ARRAY',
                            items: {
                                type: 'OBJECT',
                                properties: {
                                    tone: { type: 'STRING' },
                                    delay: { type: 'NUMBER' },
                                    message: { type: 'STRING' }
                                },
                                required: ["tone", "message"]
                            }
                        }
                    },
                    required: ["overallTone", "segments"]
                };

                const geminiTools = this.capacity.isNativeTools ? this.mapToolsToGemini(this.toolList) : [];
                if (geminiTools && geminiTools.length > 0) {
                    config.tools = [{ functionDeclarations: geminiTools }];
                }
            }

            if (this.modelParams) {
                for (const [key, val] of Object.entries(this.modelParams)) {
                    if (val === "remove" || val === "REMOVE") continue;

                    if (key === "max_tokens") {
                        config.maxOutputTokens = val;
                    } else if (key === "temperature") {
                        config.temperature = val;
                    } else if (key === "top_p") {
                        config.topP = val;
                    } else if (key === "top_k") {
                        config.topK = val;
                    } else {
                        config[key] = val;
                    }
                }
            }

            if (config.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
                config.temperature = 1.0;
            }
            if (config.maxOutputTokens === undefined && this.modelParams?.max_tokens !== "remove" && this.modelParams?.max_tokens !== "REMOVE") {
                config.maxOutputTokens = 4096;
            }

            // CHẾ ĐỘ STREAM THƯỜNG (Có bóc tách thoughts)
            if (chatMode === "normal" && onChunk) {
                const responseStream = await this.chatAPI.models.generateContentStream({
                    model: this.modelNameChat,
                    contents: contents,
                    config: config
                });
                for await (const chunk of responseStream) {
                    if (chunk.candidates?.[0]?.content?.parts) {
                        for (const part of chunk.candidates[0].content.parts) {
                            if (part.text) {
                                // Truyền trạng thái part.thought thô về luồng xử lý
                                onChunk(part.text, !!part.thought);
                            }
                        }
                    } else if (chunk.text) {
                        onChunk(chunk.text, false);
                    }
                }
                return null;
            }

            // CHẾ ĐỘ NON-STREAM (Bao gồm cả Neuro Mode)
            const response = await this.chatAPI.models.generateContent({
                model: this.modelNameChat,
                contents: contents,
                config: config
            });

            let thoughts = "";
            let textContent = "";

            if (response.candidates?.[0]?.content?.parts) {
                for (const part of response.candidates[0].content.parts) {
                    if (part.thought) {
                        thoughts += part.text;
                    } else if (part.text) {
                        textContent += part.text;
                    }
                }
            }

            if (chatMode === "normal") {
                const segments = [];
                if (thoughts.trim()) {
                    segments.push({ tone: "thinking", message: thoughts, isThought: true });
                }
                segments.push({ tone: "neutral", message: textContent });
                return {
                    overallTone: "neutral",
                    segments: segments
                };
            }

            // Chế độ Neuro (Cần ghép suy nghĩ thô thu được từ parts vào trước cấu trúc JSON)
            let nativeCalls = [];
            if (response.functionCalls) {
                nativeCalls = response.functionCalls;
            } else if (response.candidates?.[0]?.content?.parts) {
                const parts = response.candidates[0].content.parts;
                for (const part of parts) {
                    if (part.functionCall) nativeCalls.push(part.functionCall);
                }
            }

            if (nativeCalls && nativeCalls.length > 0) {
                const functionCalls = nativeCalls.map(call => {
                    const argsArray = this.convertArgsObjectToArray(call.name, call.args || {});
                    return { name: call.name, args: argsArray };
                });

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls
                };
            }

            const parsed = JSON.parse(textContent || response.text);
            if (thoughts.trim()) {
                parsed.segments.unshift({
                    tone: "thinking",
                    message: thoughts,
                    isThought: true
                });
            }
            return parsed;
        } catch (error) {
            log.alert("Error sending message to Gemini", error);
            return {
                overallTone: "neutral",
                segments: [{ tone: "neutral", message: "Gặp sự cố khi kết nối đến máy chủ Gemini." }],
                functionCalls: null
            };
        }
    }

    async dailySummary(prompt) {
        try {
            const response = await this.chatAPI.models.generateContent({
                model: this.modelNameSummarizeAnalyze,
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                config: {
                    temperature: 0.2,
                    responseMimeType: 'application/json'
                }
            });
            return JSON.parse(response.text);
        } catch (error) {
            log.alert("Gemini dailySummary error", error);
            return {
                summary: "Error generating daily summary.",
                interests: [],
                sentiment: { tone: "neutral", reaction: "neutral" },
                openloop: [],
                improvementRoom: []
            };
        }
    }

    async overallSummary(prompt) {
        try {
            const response = await this.chatAPI.models.generateContent({
                model: this.modelNameSummarizeAnalyze,
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                config: {
                    temperature: 0.2,
                    responseMimeType: 'application/json'
                }
            });
            return JSON.parse(response.text);
        } catch (error) {
            log.alert("Gemini overallSummary error", error);
            return {
                overallSummary: "Error generating overall summary.",
                overallOpenloop: [],
                overallInterests: [],
                overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
                improvementRoom: []
            };
        }
    }

    combineSequentialTurns(turns, isMultimodal) {
        const merged = [];
        let currentGroup = null;

        for (const turn of turns) {
            let role = turn.role === "model" ? "model" : turn.role;
            if (role === "system") role = "system";

            let textContent = turn.text || "";
            if (turn.isThought && textContent) {
                textContent = `<think>${textContent}</think>`;
            }

            const parts = [];
            if (turn.attachment && turn.attachment.data && isMultimodal) {
                parts.push({
                    inlineData: {
                        mimeType: turn.attachment.mimeType || "image/jpeg",
                        data: turn.attachment.data
                    }
                });
            }
            if (textContent) {
                parts.push({ text: textContent });
            }

            if (!currentGroup || currentGroup.role !== role) {
                if (currentGroup) merged.push(currentGroup);
                currentGroup = { role, parts };
            } else {
                currentGroup.parts.push(...parts);
            }
        }
        if (currentGroup) merged.push(currentGroup);
        return merged;
    }

    mapToolsToGemini(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            const decl = { name: tool.name, description: tool.description };
            if (tool.parameters && tool.parameters.properties) {
                decl.parameters = { type: "OBJECT", properties: {} };
                if (tool.parameters.required) decl.parameters.required = tool.parameters.required;
                for (const [key, prop] of Object.entries(tool.parameters.properties)) {
                    decl.parameters.properties[key] = {
                        type: prop.type === "NUMBER" ? "NUMBER" : "STRING",
                        description: prop.description
                    };
                    if (prop.enum) decl.parameters.properties[key].enum = prop.enum;
                }
            }
            return decl;
        });
    }
}

module.exports = GeminiProvider;