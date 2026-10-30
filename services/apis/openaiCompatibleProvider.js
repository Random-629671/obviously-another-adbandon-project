const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/core/logger.js');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/config/modelParamsHandler.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');
const mcpHandler = require('../core/mcpHandler.js');
const { neuroResponseSchema, dailySummaryFallback, overallSummaryFallback } = require('./shared/summarySchemas.js');
const { cleanAndParseJSON } = require('./shared/jsonRepair.js');
const { parseSSE } = require('./shared/sseParser.js');
const { combineSequentialTurnsForOpenAI } = require('./shared/openaiTurnFormatter.js');

class OpenAICompatibleProvider extends BaseProvider {
    constructor(providerName = "OpenAICompatible") {
        super();
        this.providerName = providerName;
        this.apiKey = "";
        this.baseURL = "https://api.openai.com/v1";
        this.modelName = "gpt-4o";
        this.toolList = [];
        this.modelParams = {};
        this.capacity = {};
        this.state = null;
        this.useStrictSummarySchema = false;
    }

    async init(config, state, toolList) {
        this.state = state;
        this.toolList = toolList || [];
    }

    resolveSystemInstruction(options = {}, chatMode = "normal") {
        const safeOptions = options || {};
        if (safeOptions.systemInstruction || safeOptions.systemInstructionOverride) {
            return safeOptions.systemInstruction || safeOptions.systemInstructionOverride;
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
        const safeOptions = options || {};
        log.debug(`[${this.providerName}] sendMessage requested. Prompt turns: ${prompt?.length || 0}`);
        const constants = projectConstantsHandler.getConstantsSync();
        const chatMode = safeOptions.chatMode || this.state?.config?.chatMode || constants.defaults?.chatMode || "normal";

        const ins = this.resolveSystemInstruction(safeOptions, chatMode);
        const messages = [{ role: "system", content: ins }];
        const formattedHistory = combineSequentialTurnsForOpenAI([...historyTurns, ...prompt], this.capacity.isMultimodal);
        messages.push(...formattedHistory);

        const payload = {
            model: this.modelName,
            messages: messages
        };

        const activeMcpTools = mcpHandler.getTools(safeOptions.activeAgentKey);
        const oaiTools = this.capacity.isNativeTools ? this.mapToolsToOpenAI(activeMcpTools) : [];
        if (oaiTools.length > 0) {
            payload.tools = oaiTools;
            payload.tool_choice = "auto";
            log.info(`[${this.providerName}] Bound ${oaiTools.length} tools to endpoint payload with tool_choice: "auto"`);
        }

        if (chatMode === "neuro") {
            payload.response_format = {
                type: "json_schema",
                json_schema: {
                    name: "companion_response",
                    strict: true,
                    schema: neuroResponseSchema
                }
            };
        }

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                payload[key] = val;
            }
        }

        if (payload.temperature === undefined && this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            payload.temperature = constants.defaults?.temperature || 1.0;
        }
        if (payload.max_tokens === undefined && this.modelParams?.max_tokens !== "remove" && this.modelParams?.max_tokens !== "REMOVE") {
            payload.max_tokens = constants.defaults?.maxTokens || 4096;
        }

        if (chatMode === "normal" && onChunk) {
            payload.stream = true;
        }

        try {
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error(`HTTP Error ${res.status}: ${await res.text()}`);

            if (chatMode === "normal" && onChunk) {
                const streamResult = await parseSSE(res, onChunk);
                const rawChunks = streamResult.chunks;
                const toolCalls = streamResult.toolCalls;

                if (toolCalls && toolCalls.length > 0) {
                    const functionCalls = toolCalls.map(tc => {
                        let argsObj = {};
                        try {
                            argsObj = JSON.parse(tc.function.arguments || "{}");
                        } catch (e) {}
                        return { name: tc.function.name, args: argsObj, id: tc.id }; 
                    });

                    return {
                        overallTone: "neutral",
                        segments: [{ tone: "neutral", message: "..." }],
                        functionCalls: functionCalls,
                        raw: rawChunks
                    };
                }
                return { raw: rawChunks };
            }

            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            if (!choice) throw new Error("Choice empty from provider response.");

            if (choice.tool_calls && choice.tool_calls.length > 0) {
                const functionCalls = choice.tool_calls.map(tc => {
                    let argsObj = {};
                    try {
                        argsObj = JSON.parse(tc.function.arguments || "{}");
                    } catch (e) {}
                    return { name: tc.function.name, args: argsObj, id: tc.id }; 
                });

                const thoughts = choice.reasoning_content || choice.reasoning || "";
                const textContent = choice.content || "";

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls,
                    precedingThoughts: thoughts,
                    precedingText: textContent,
                    usage: { total_tokens: data.usage?.total_tokens },
                    raw: data
                };
            }

            if (chatMode === "normal") {
                const textContent = choice.content || "";
                const reasoning = choice.reasoning_content || choice.reasoning || "";
                const segments = [];
                if (reasoning.trim()) {
                    segments.push({ tone: "thinking", message: reasoning, isThought: true });
                }
                segments.push({ tone: "neutral", message: textContent });
                return {
                    overallTone: "neutral",
                    segments: segments,
                    usage: { total_tokens: data.usage?.total_tokens },
                    raw: data
                };
            }

            let reasoning = "";
            if (this.capacity.reasoningPath) {
                reasoning = this.getNestedValue(data, this.capacity.reasoningPath) || "";
            } else if (choice.reasoning_content || choice.reasoning) {
                reasoning = choice.reasoning_content || choice.reasoning;
            }

            const contentText = choice.content || choice.reasoning_content || choice.reasoning;
            const parsed = cleanAndParseJSON(contentText) || { overallTone: "neutral", segments: [] };
            if (!parsed.segments) parsed.segments = [];
            
            if (reasoning) {
                parsed.segments.unshift({
                    tone: "thinking",
                    message: reasoning,
                    isThought: true
                });
            }

            parsed.usage = { total_tokens: data.usage?.total_tokens };
            parsed.raw = data;
            return parsed;
        } catch (error) {
            log.alert(`Error sending message to ${this.providerName}`, error);
            throw error;
        }
    }

    async dailySummary(prompt) {
        log.debug(`[${this.providerName}] dailySummary initiated`);
        const constants = projectConstantsHandler.getConstantsSync();
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }]
        };

        if (this.useStrictSummarySchema) {
            payload.response_format = {
                type: "json_schema",
                json_schema: {
                    name: "daily_summary",
                    strict: true,
                    schema: this.dailySummarySchema
                }
            };
        } else {
            payload.response_format = {
                type: "json_object"
            };
        }

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                payload[key] = val;
            }
        }

        if (this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            payload.temperature = constants.defaults?.summarizeTemperature || 0.2;
        } else {
            delete payload.temperature;
        }

        try {
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload)
            });
            if (!res.ok) throw new Error(`${this.providerName} HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            const text = choice ? (choice.content || choice.reasoning_content || choice.reasoning) : null;
            return cleanAndParseJSON(text, dailySummaryFallback);
        } catch (error) {
            log.alert(`[${this.providerName}] dailySummary error`, error);
            return dailySummaryFallback;
        }
    }

    async overallSummary(prompt) {
        log.debug(`[${this.providerName}] overallSummary initiated`);
        const constants = projectConstantsHandler.getConstantsSync();
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }]
        };

        if (this.useStrictSummarySchema) {
            payload.response_format = {
                type: "json_schema",
                json_schema: {
                    name: "overall_summary",
                    strict: true,
                    schema: this.overallSummarySchema
                }
            };
        } else {
            payload.response_format = {
                type: "json_object"
            };
        }

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                payload[key] = val;
            }
        }

        if (this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            payload.temperature = constants.defaults?.summarizeTemperature || 0.2;
        } else {
            delete payload.temperature;
        }

        try {
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload)
            });
            if (!res.ok) throw new Error(`${this.providerName} HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            const text = choice ? (choice.content || choice.reasoning_content || choice.reasoning) : null;
            return cleanAndParseJSON(text, overallSummaryFallback);
        } catch (error) {
            log.alert(`[${this.providerName}] overallSummary error`, error);
            return overallSummaryFallback;
        }
    }

    mapToolsToOpenAI(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            return {
                type: "function",
                function: { 
                    name: tool.name, 
                    description: tool.description,
                    parameters: tool.inputSchema || { type: "object", properties: {} }
                }
            };
        });
    }
}

module.exports = OpenAICompatibleProvider;