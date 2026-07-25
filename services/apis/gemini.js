const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/core/logger.js');
const { GoogleGenAI } = require('@google/genai');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/config/modelParamsHandler.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');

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
        // Need to re-define because gemini use different schema than OpenAI-compatitive's one.
    }

    async init(config, state, toolList) {
        this.state = state;
        this.toolList = toolList;
        const constants = projectConstantsHandler.getConstantsSync();
        
        const apiKey = config.apis?.ext || config.apis?.gemini?.apiKey || process.env.GEMINI_API_KEY;
        this.chatAPI = new GoogleGenAI({ apiKey: apiKey });

        const defaultModel = constants.defaults?.model || "gemini-2.5-flash";
        this.modelNameChat = config.apis?.gemini?.model || defaultModel;
        this.modelNameSummarizeAnalyze = this.modelNameChat;

        this.modelParams = (await modelParamsHandler.getParams(this.modelNameChat)) || {};
        this.capacity = (await modelParamsHandler.getCapacity(this.modelNameChat)) || { isMultimodal: false, isNativeTools: false };
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null) {
        log.debug('Gemini sendMessage requested', { promptCount: prompt?.length, historyCount: historyTurns?.length });
        try {
            const constants = projectConstantsHandler.getConstantsSync();
            const chatMode = this.state.config.chatMode || constants.defaults?.chatMode || "normal";
            
            const ins = promptGen.getSystemInstruction(
                this.state.persona,
                this.state.historyLite,
                this.state.interestData,
                this.state.notebook,
                this.state.example,
                chatMode,
                null,
                this.state.config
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

            const geminiTools = this.capacity.isNativeTools ? this.mapToolsToGemini(this.toolList) : [];
            if (geminiTools && geminiTools.length > 0) {
                config.tools = [{ functionDeclarations: geminiTools }];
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
                                required: ["tone", "delay", "message"]
                            }
                        }
                    },
                    required: ["overallTone", "segments"]
                };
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
                config.temperature = constants.defaults?.temperature || 1.0;
            }
            if (config.maxOutputTokens === undefined && this.modelParams?.max_tokens !== "remove" && this.modelParams?.max_tokens !== "REMOVE") {
                config.maxOutputTokens = constants.defaults?.maxTokens || 4096;
            }

            if (chatMode === "normal" && onChunk) {
                const responseStream = await this.chatAPI.models.generateContentStream({
                    model: this.modelNameChat,
                    contents: contents,
                    config: config
                });
                const rawChunks = [];
                let nativeCalls = [];
                for await (const chunk of responseStream) {
                    rawChunks.push(chunk);
                    if (chunk.functionCalls) {
                        nativeCalls.push(...chunk.functionCalls);
                    }
                    if (chunk.candidates?.[0]?.content?.parts) {
                        for (const part of chunk.candidates[0].content.parts) {
                            if (part.functionCall) {
                                nativeCalls.push(part.functionCall);
                            }
                            if (part.text) {
                                onChunk(part.text, !!part.thought);
                            }
                        }
                    } else if (chunk.text) {
                        onChunk(chunk.text, false);
                    }
                }

                if (nativeCalls.length > 0) {
                    const functionCalls = nativeCalls.map(call => ({
                        name: call.name,
                        args: call.args || {}
                    }));
                    return {
                        overallTone: "neutral",
                        segments: [{ tone: "neutral", message: "..." }],
                        functionCalls: functionCalls,
                        raw: rawChunks
                    };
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
                const functionCalls = nativeCalls.map(call => ({
                    name: call.name,
                    args: call.args || {}
                }));

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls,
                    precedingThoughts: thoughts,
                    precedingText: textContent,
                    usage: { total_tokens: response.usageMetadata?.totalTokenCount },
                    raw: response
                };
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
            throw error;
        }
    }

    async dailySummary(prompt) {
        log.debug("Gemini dailySummary initiated");
        const constants = projectConstantsHandler.getConstantsSync();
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
                    config.temperature = constants.defaults?.summarizeTemperature || 0.2;
                } else if (key === "top_p") {
                    config.topP = val;
                } else if (key === "top_k") {
                    config.topK = val;
                }
            }
        }

        if (config.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            config.temperature = constants.defaults?.summarizeTemperature || 0.2;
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

    async overrideSummary(prompt) {
        return this.overallSummary(prompt);
    }

    async overallSummary(prompt) {
        log.debug("Gemini overallSummary initiated");
        const constants = projectConstantsHandler.getConstantsSync();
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
                    config.temperature = constants.defaults?.summarizeTemperature || 0.2;
                } else if (key === "top_p") {
                    config.topP = val;
                } else if (key === "top_k") {
                    config.topK = val;
                }
            }
        }

        if (config.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            config.temperature = constants.defaults?.summarizeTemperature || 0.2;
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
            
            if (turn.toolResult) {
                role = "function"; 
            } else if (role === "system") {
                role = "user";
            }

            let textContent = turn.text || "";
            if (turn.isThought && textContent) {
                textContent = `<think>${textContent}</think>`;
            }

            const parts = [];

            if (turn.role === "model" && turn.toolCalls && turn.toolCalls.length > 0) {
                if (textContent) {
                    parts.push({ text: textContent });
                }
                turn.toolCalls.forEach(tc => {
                    parts.push({
                        functionCall: {
                            name: tc.name,
                            args: tc.args || {}
                        }
                    });
                });
            }
            else if ((role === "function" || role === "tool") && turn.toolResult) {
                let resObj = {};
                try {
                    resObj = JSON.parse(turn.toolResult.text);
                    if (typeof resObj !== "object" || resObj === null) {
                        resObj = { result: turn.toolResult.text };
                    }
                } catch (e) {
                    resObj = { result: turn.toolResult.text };
                }
                parts.push({
                    functionResponse: {
                        name: turn.toolResult.name,
                        response: resObj
                    }
                });
            } else {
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
                        } else if (att.type === 'video' && isMultimodal) {
                            if (att.frames && att.frames.length > 0) {
                                att.frames.forEach(frame => {
                                    parts.push({
                                        inlineData: {
                                            mimeType: frame.mimeType || "image/jpeg",
                                            data: frame.base64
                                        }
                                    });
                                });
                            } else if (att.data) {
                                parts.push({
                                    inlineData: {
                                        mimeType: att.mimeType || "video/mp4",
                                        data: att.data
                                    }
                                });
                            }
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

    mapJsonSchemaToGemini(schema) {
        if (!schema) return null;
        const copy = JSON.parse(JSON.stringify(schema));
        
        const convert = (node) => {
            if (node.type) {
                node.type = node.type.toUpperCase();
            }
            if (node.properties) {
                for (const prop of Object.values(node.properties)) {
                    convert(prop);
                }
            }
            if (node.items) {
                convert(node.items);
            }
        };
        convert(copy);
        return copy;
    }

    mapToolsToGemini(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            const decl = { 
                name: tool.name, 
                description: tool.description 
            };
            if (tool.inputSchema) {
                decl.parameters = this.mapJsonSchemaToGemini(tool.inputSchema);
            }
            return decl;
        });
    }
}

module.exports = GeminiProvider;
