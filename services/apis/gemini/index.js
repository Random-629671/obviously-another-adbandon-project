const BaseProvider = require('../baseProvider.js');
const log = require('../../../utils/core/logger.js');
const { GoogleGenAI } = require('@google/genai');
const promptGen = require('../../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../../utils/config/modelParamsHandler.js');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const { geminiDailySummarySchema, geminiOverallSummarySchema, mapToolsToGemini } = require('./geminiSchemas.js');
const { combineSequentialTurnsForGemini } = require('./geminiTurnMapper.js');
const { buildGeminiConfig } = require('./geminiConfigBuilder.js');
const { cleanAndParseJSON } = require('../shared/jsonRepair.js');
const { dailySummaryFallback, overallSummaryFallback } = require('../shared/summarySchemas.js');
const { 
    createProviderTurnResult, 
    createTokenUsage, 
    createNormalizedToolCall 
} = require('../../../utils/core/contracts');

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
        this.dailySummarySchema = geminiDailySummarySchema;
        this.overallSummarySchema = geminiOverallSummarySchema;
    }

    async init(config, state, toolList) {
        this.state = state;
        this.toolList = toolList || [];
        const constants = projectConstantsHandler.getConstantsSync();
        
        const apiKey = config.apis?.ext || config.apis?.gemini?.apiKey || process.env.GEMINI_API_KEY;
        this.chatAPI = new GoogleGenAI({ apiKey: apiKey });

        const defaultModel = constants.defaults?.model || "gemini-2.5-flash";
        this.modelNameChat = config.apis?.gemini?.model || defaultModel;
        this.modelNameSummarizeAnalyze = this.modelNameChat;

        this.modelParams = (await modelParamsHandler.getParams(this.modelNameChat)) || {};
        this.capacity = (await modelParamsHandler.getCapacity(this.modelNameChat)) || { isMultimodal: false, isNativeTools: false };
    }

    resolveSystemInstruction(options = {}, chatMode = "normal") {
        if (options.systemInstruction || options.systemInstructionOverride) {
            return options.systemInstruction || options.systemInstructionOverride;
        }

        if (this.state) {
            return promptGen.getSystemInstruction(
                this.state.persona,
                this.state.historyLite,
                this.state.interestData,
                this.state.notebook,
                this.state.example,
                chatMode,
                null,
                this.state.config
            );
        }
        return "";
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null, options = {}) {
        log.debug('[Gemini] sendMessage requested', { promptCount: prompt?.length, historyCount: historyTurns?.length });
        try {
            const constants = projectConstantsHandler.getConstantsSync();
            const chatMode = options.chatMode || this.state?.config?.chatMode || constants.defaults?.chatMode || "normal";
            
            let systemInstruction = this.resolveSystemInstruction(options, chatMode);

            const combinedTurns = combineSequentialTurnsForGemini([...historyTurns, ...prompt], this.capacity.isMultimodal);
            const contents = [];

            for (const item of combinedTurns) {
                if (item.role === "system") {
                    systemInstruction += "\n" + item.parts.map(p => p.text).join("\n");
                } else {
                    contents.push(item);
                }
            }

            const config = buildGeminiConfig({
                modelName: this.modelNameChat,
                modelParams: this.modelParams,
                chatMode,
                capacity: this.capacity,
                systemInstruction,
                constants,
                activeAgentKey: options.activeAgentKey
            });

            if (chatMode === "normal" && onChunk) {
                const responseStream = await this.chatAPI.models.generateContentStream({
                    model: this.modelNameChat,
                    contents: contents,
                    config: config
                });
                const rawChunks = [];
                const nativeCalls = [];
                let accumulatedText = "";
                let accumulatedThoughts = "";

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
                                if (part.thought) {
                                    accumulatedThoughts += part.text;
                                } else {
                                    accumulatedText += part.text;
                                }
                                onChunk(part.text, !!part.thought);
                            }
                        }
                    } else if (chunk.text) {
                        accumulatedText += chunk.text;
                        onChunk(chunk.text, false);
                    }
                }

                if (nativeCalls.length > 0) {
                    const toolCalls = nativeCalls.map((call, idx) => createNormalizedToolCall({
                        id: call.id || `call_gemini_${Date.now()}_${idx}`,
                        name: call.name,
                        arguments: call.args || {}
                    }));

                    const turnResult = createProviderTurnResult({
                        text: accumulatedText,
                        thoughts: accumulatedThoughts,
                        tone: "neutral",
                        toolCalls,
                        rawResponse: rawChunks,
                        usage: createTokenUsage({}),
                        finishReason: 'tool_calls'
                    });

                    // Bí danh tương thích ngược
                    turnResult.functionCalls = turnResult.toolCalls.map(tc => ({ name: tc.name, args: tc.arguments, id: tc.id }));
                    turnResult.segments = [{ tone: "neutral", message: "..." }];
                    turnResult.overallTone = "neutral";
                    turnResult.raw = rawChunks;
                    return turnResult;
                }

                const turnResult = createProviderTurnResult({
                    text: accumulatedText,
                    thoughts: accumulatedThoughts,
                    tone: "neutral",
                    toolCalls: [],
                    rawResponse: rawChunks,
                    usage: createTokenUsage({}),
                    finishReason: 'stop'
                });
                turnResult.raw = rawChunks;
                return turnResult;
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

            const usage = createTokenUsage({
                totalTokens: response.usageMetadata?.totalTokenCount || 0,
                promptTokens: response.usageMetadata?.promptTokenCount || 0,
                completionTokens: response.usageMetadata?.candidatesTokenCount || 0
            });

            if (nativeCalls && nativeCalls.length > 0) {
                const toolCalls = nativeCalls.map((call, idx) => createNormalizedToolCall({
                    id: call.id || `call_gemini_${Date.now()}_${idx}`,
                    name: call.name,
                    arguments: call.args || {}
                }));

                const turnResult = createProviderTurnResult({
                    text: textContent,
                    thoughts: thoughts,
                    tone: "neutral",
                    toolCalls,
                    rawResponse: response,
                    usage,
                    finishReason: 'tool_calls'
                });

                turnResult.functionCalls = turnResult.toolCalls.map(tc => ({ name: tc.name, args: tc.arguments, id: tc.id }));
                turnResult.segments = [{ tone: "neutral", message: "..." }];
                turnResult.overallTone = "neutral";
                turnResult.precedingThoughts = thoughts;
                turnResult.precedingText = textContent;
                turnResult.raw = response;
                return turnResult;
            }

            if (chatMode === "normal") {
                const segments = [];
                if (thoughts.trim()) {
                    segments.push({ tone: "thinking", message: thoughts, isThought: true });
                }
                segments.push({ tone: "neutral", message: textContent });

                const turnResult = createProviderTurnResult({
                    text: textContent,
                    thoughts: thoughts,
                    tone: "neutral",
                    toolCalls: [],
                    rawResponse: response,
                    usage,
                    finishReason: 'stop'
                });

                turnResult.overallTone = "neutral";
                turnResult.segments = segments;
                turnResult.raw = response;
                return turnResult;
            }

            const parsed = cleanAndParseJSON(textContent || response.text);
            let tone = "neutral";
            let text = textContent;
            let segments = [];

            if (parsed && typeof parsed === 'object') {
                tone = parsed.overallTone || "neutral";
                if (Array.isArray(parsed.segments)) {
                    segments = [...parsed.segments];
                    text = segments.filter(s => !s.isThought).map(s => s.message).join('\n');
                }
            } else {
                log.warn("[Gemini] cleanAndParseJSON không thể phân tích phản hồi JSON, giữ nguyên chuỗi textContent.");
                segments.push({ tone: "neutral", message: textContent });
            }
            
            if (thoughts.trim() && !segments.some(s => s.isThought)) {
                segments.unshift({
                    tone: "thinking",
                    message: thoughts,
                    isThought: true
                });
            }

            const turnResult = createProviderTurnResult({
                text: text,
                thoughts: thoughts,
                tone: tone,
                toolCalls: [],
                rawResponse: response,
                usage,
                finishReason: 'stop'
            });

            turnResult.overallTone = turnResult.tone;
            turnResult.segments = segments;
            turnResult.raw = response;
            return turnResult;
        } catch (error) {
            log.alert("[Gemini] Error sending message", error);
            throw error;
        }
    }

    async dailySummary(prompt) {
        log.debug("[Gemini] dailySummary initiated");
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
            const parsed = cleanAndParseJSON(response.text, dailySummaryFallback);
            return parsed;
        } catch (error) {
            log.alert("[Gemini] dailySummary error", error);
            return dailySummaryFallback;
        }
    }

    async overrideSummary(prompt) {
        return this.overallSummary(prompt);
    }

    async overallSummary(prompt) {
        log.debug("[Gemini] overallSummary initiated");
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
            const parsed = cleanAndParseJSON(response.text, overallSummaryFallback);
            return parsed;
        } catch (error) {
            log.alert("[Gemini] overallSummary error", error);
            return overallSummaryFallback;
        }
    }

    mapToolsToGemini(toolList) {
        return mapToolsToGemini(toolList);
    }
}

module.exports = GeminiProvider;
