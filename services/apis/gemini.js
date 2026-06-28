const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const { GoogleGenAI } = require('@google/genai');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js');

const defaultDailySummarySchema = {
    type: 'OBJECT',
    properties: {
        summary: { type: 'STRING' },
        interests: { type: 'ARRAY', items: { type: 'STRING' } },
        sentiment: {
            type: 'OBJECT',
            properties: {
                tone: { type: 'STRING' },
                reaction: { type: 'STRING' }
            },
            required: ["tone", "reaction"]
        },
        improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
        openloop: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"]
};

const defaultOverallSummarySchema = {
    type: 'OBJECT',
    properties: {
        overallSummary: { type: 'STRING' },
        overallInterests: { type: 'ARRAY', items: { type: 'STRING' } },
        overallSentiment: {
            type: 'OBJECT',
            properties: {
                overall_tone: { type: 'STRING' },
                recent_reaction: { type: 'STRING' }
            },
            required: ["overall_tone", "recent_reaction"]
        },
        improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
        overallOpenloop: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"]
};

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
        this.dailySummarySchema = defaultDailySummarySchema;
        this.overallSummarySchema = defaultOverallSummarySchema;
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
        log.debug(`Gemini sendMessage requested. Prompt: ${JSON.stringify(prompt)}`);
        try {
            const chatMode = this.state.config.chat_mode || "neuro";
            const ins = promptGen.getSystemInstruction(
                this.state.persona,
                this.state.historyLite,
                this.state.interestData,
                this.state.notebook,
                this.toolList,
                this.state.example,
                chatMode,
                this.capacity.isNativeTools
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

            if (chatMode === "normal" && onChunk) {
                const responseStream = await this.chatAPI.models.generateContentStream({
                    model: this.modelNameChat,
                    contents: contents,
                    config: config
                });
                const rawChunks = []; // Tích lũy chunk dữ liệu thô
                for await (const chunk of responseStream) {
                    rawChunks.push(chunk);
                    if (chunk.candidates?.[0]?.content?.parts) {
                        for (const part of chunk.candidates[0].content.parts) {
                            if (part.text) {
                                onChunk(part.text, !!part.thought);
                            }
                        }
                    } else if (chunk.text) {
                        onChunk(chunk.text, false);
                    }
                }
                return { raw: rawChunks };
            }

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
                    segments: segments,
                    usage: { total_tokens: response.usageMetadata?.totalTokenCount },
                    raw: response
                };
            }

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
                    functionCalls: functionCalls,
                    usage: { total_tokens: response.usageMetadata?.totalTokenCount },
                    raw: response
                };
            }

            const parsed = this.cleanAndParseJSON(textContent || response.text) || { overallTone: "neutral", segments: [] };
            if (!parsed.segments) parsed.segments = [];
            
            if (thoughts.trim()) {
                parsed.segments.unshift({
                    tone: "thinking",
                    message: thoughts,
                    isThought: true
                });
            }

            parsed.usage = { total_tokens: response.usageMetadata?.totalTokenCount };
            parsed.raw = response;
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
        log.debug("Gemini dailySummary initiated");
        const config = {
            responseMimeType: 'application/json',
            responseSchema: this.dailySummarySchema
        };

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                if (key === "max_tokens") {
                    config.maxOutputTokens = val;
                } else if (key === "temperature") {
                    config.temperature = 0.2;
                } else if (key === "top_p") {
                    config.topP = val;
                } else if (key === "top_k") {
                    config.topK = val;
                }
            }
        }

        if (config.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            config.temperature = 0.2;
        }

        try {
            const response = await this.chatAPI.models.generateContent({
                model: this.modelNameSummarizeAnalyze,
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                config: config
            });
            const parsed = this.cleanAndParseJSON(response.text);
            if (!parsed) {
                throw new Error("Phản hồi tóm tắt của Gemini bị trống hoặc không đúng định dạng JSON.");
            }
            return parsed;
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
        log.debug("Gemini overallSummary initiated");
        const config = {
            responseMimeType: 'application/json',
            responseSchema: this.overallSummarySchema
        };

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                if (key === "max_tokens") {
                    config.maxOutputTokens = val;
                } else if (key === "temperature") {
                    config.temperature = 0.2;
                } else if (key === "top_p") {
                    config.topP = val;
                } else if (key === "top_k") {
                    config.topK = val;
                }
            }
        }

        if (config.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            config.temperature = 0.2;
        }

        try {
            const response = await this.chatAPI.models.generateContent({
                model: this.modelNameSummarizeAnalyze,
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                config: config
            });
            const parsed = this.cleanAndParseJSON(response.text);
            if (!parsed) {
                throw new Error("Phản hồi tóm tắt hợp nhất của Gemini bị trống hoặc không đúng định dạng JSON.");
            }
            return parsed;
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
            
            const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
            if (turnAttachments && turnAttachments.length > 0) {
                for (const att of turnAttachments) {
                    if (att.type === 'image' && isMultimodal && att.data) {
                        parts.push({
                            inlineData: {
                                mimeType: att.mimeType || "image/jpeg",
                                data: att.data
                            }
                        });
                    } else if (att.type === 'text' && att.data) {
                        parts.push({
                            text: `--- ATTACHED FILE: ${att.name || 'Unnamed Code'} ---\n${att.data}\n--- END OF ATTACHED FILE ---`
                        });
                    }
                }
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