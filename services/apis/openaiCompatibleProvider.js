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
const {
    createProviderTurnResult,
    createTokenUsage,
    createNormalizedToolCall
} = require('../../utils/core/contracts');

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
        this.activeControllers = new Map();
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

    abort(key = null) {
        log.info(`[${this.providerName}] abort requested for key: ${key || 'all'}`);
        if (!key) {
            let abortedAny = false;
            for (const [k, ctrl] of this.activeControllers.entries()) {
                try {
                    ctrl.abort();
                    abortedAny = true;
                } catch (err) {
                    log.warn(`[${this.providerName}] Failed to abort controller for ${k}:`, err);
                }
            }
            this.activeControllers.clear();
            return abortedAny;
        }

        const controller = this.activeControllers.get(key);
        if (controller) {
            try {
                controller.abort();
            } catch (err) {
                log.warn(`[${this.providerName}] Failed to abort controller for ${key}:`, err);
            }
            this.activeControllers.delete(key);
            return true;
        }

        if (this.activeControllers.has('current')) {
            const currentCtrl = this.activeControllers.get('current');
            try {
                currentCtrl.abort();
            } catch (err) {
                log.warn(`[${this.providerName}] Failed to abort fallback current controller:`, err);
            }
            this.activeControllers.delete('current');
            return true;
        }

        return false;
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

        const reqKey = safeOptions.sessionId || safeOptions.requestId || safeOptions.requestContext?.sessionId || 'current';
        const controller = new AbortController();
        this.activeControllers.set(reqKey, controller);

        try {
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload),
                signal: controller.signal
            });

            if (!res.ok) throw new Error(`HTTP Error ${res.status}: ${await res.text()}`);

            if (chatMode === "normal" && onChunk) {
                const streamResult = await parseSSE(res, onChunk);
                const rawChunks = streamResult.chunks;
                const toolCalls = streamResult.toolCalls;

                if (toolCalls && toolCalls.length > 0) {
                    const normalizedToolCalls = toolCalls.map((tc, idx) => {
                        let argsObj = {};
                        try {
                            argsObj = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || "{}") : (tc.function.arguments || {});
                        } catch (e) {
                            argsObj = {};
                        }
                        return createNormalizedToolCall({
                            id: tc.id || `call_${this.providerName}_${Date.now()}_${idx}`,
                            name: tc.function.name,
                            arguments: argsObj
                        });
                    });

                    const turnResult = createProviderTurnResult({
                        text: streamResult.text || "",
                        thoughts: streamResult.thoughts || "",
                        tone: "neutral",
                        toolCalls: normalizedToolCalls,
                        rawResponse: rawChunks,
                        usage: createTokenUsage({}),
                        finishReason: 'tool_calls'
                    });

                    turnResult.functionCalls = turnResult.toolCalls.map(tc => ({ name: tc.name, args: tc.arguments, id: tc.id }));
                    turnResult.segments = [{ tone: "neutral", message: "..." }];
                    turnResult.overallTone = "neutral";
                    turnResult.raw = rawChunks;
                    return turnResult;
                }

                const turnResult = createProviderTurnResult({
                    text: streamResult.text || "",
                    thoughts: streamResult.thoughts || "",
                    tone: "neutral",
                    toolCalls: [],
                    rawResponse: rawChunks,
                    usage: createTokenUsage({}),
                    finishReason: 'stop'
                });
                turnResult.raw = rawChunks;
                return turnResult;
            }

            let data;
            const contentType = res.headers?.get('content-type') || '';
            if (contentType.includes('text/event-stream')) {
                const streamResult = await parseSSE(res, null);
                data = {
                    choices: [{
                        message: {
                            content: streamResult.text || '',
                            reasoning_content: streamResult.thoughts || '',
                            role: 'assistant'
                        },
                        finish_reason: 'stop'
                    }],
                    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
                };
            } else {
                data = await res.json();
            }

            const choice = data.choices?.[0]?.message;
            if (!choice) throw new Error("Choice empty from provider response.");

            const usage = createTokenUsage({
                promptTokens: data.usage?.prompt_tokens || 0,
                completionTokens: data.usage?.completion_tokens || 0,
                totalTokens: data.usage?.total_tokens || 0
            });

            if (choice.tool_calls && choice.tool_calls.length > 0) {
                const normalizedToolCalls = choice.tool_calls.map((tc, idx) => {
                    let argsObj = {};
                    try {
                        argsObj = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || "{}") : (tc.function.arguments || {});
                    } catch (e) {
                        argsObj = {};
                    }
                    return createNormalizedToolCall({
                        id: tc.id || `call_${this.providerName}_${Date.now()}_${idx}`,
                        name: tc.function.name,
                        arguments: argsObj
                    });
                });

                const thoughts = choice.reasoning_content || choice.reasoning || "";
                const textContent = choice.content || "";

                const turnResult = createProviderTurnResult({
                    text: textContent,
                    thoughts: thoughts,
                    tone: "neutral",
                    toolCalls: normalizedToolCalls,
                    rawResponse: data,
                    usage,
                    finishReason: 'tool_calls'
                });

                turnResult.functionCalls = turnResult.toolCalls.map(tc => ({ name: tc.name, args: tc.arguments, id: tc.id }));
                turnResult.segments = [{ tone: "neutral", message: "..." }];
                turnResult.overallTone = "neutral";
                turnResult.precedingThoughts = thoughts;
                turnResult.precedingText = textContent;
                turnResult.raw = data;
                return turnResult;
            }

            if (chatMode === "normal") {
                const textContent = choice.content || "";
                const reasoning = choice.reasoning_content || choice.reasoning || "";
                const segments = [];
                if (reasoning.trim()) {
                    segments.push({ tone: "thinking", message: reasoning, isThought: true });
                }
                segments.push({ tone: "neutral", message: textContent });

                const turnResult = createProviderTurnResult({
                    text: textContent,
                    thoughts: reasoning,
                    tone: "neutral",
                    toolCalls: [],
                    rawResponse: data,
                    usage,
                    finishReason: choice.finish_reason || 'stop'
                });

                turnResult.overallTone = "neutral";
                turnResult.segments = segments;
                turnResult.raw = data;
                return turnResult;
            }

            let reasoning = "";
            if (this.capacity.reasoningPath) {
                reasoning = this.getNestedValue(data, this.capacity.reasoningPath) || "";
            } else if (choice.reasoning_content || choice.reasoning) {
                reasoning = choice.reasoning_content || choice.reasoning;
            }

            const contentText = choice.content || choice.reasoning_content || choice.reasoning || "";
            const parsed = cleanAndParseJSON(contentText);

            let tone = 'neutral';
            let text = contentText;
            let segments = [];

            if (parsed && typeof parsed === 'object') {
                tone = parsed.overallTone || 'neutral';
                if (Array.isArray(parsed.segments)) {
                    segments = [...parsed.segments];
                    text = segments.filter(s => !s.isThought).map(s => s.message).join('\n');
                }
            } else {
                log.warn(`[${this.providerName}] cleanAndParseJSON không thể phân tích JSON, giữ nguyên văn bản thô.`);
                segments.push({ tone: "neutral", message: contentText });
            }

            if (reasoning && !segments.some(s => s.isThought)) {
                segments.unshift({
                    tone: "thinking",
                    message: reasoning,
                    isThought: true
                });
            }

            const turnResult = createProviderTurnResult({
                text: text,
                thoughts: reasoning,
                tone: tone,
                toolCalls: [],
                rawResponse: data,
                usage,
                finishReason: choice.finish_reason || 'stop'
            });

            turnResult.overallTone = turnResult.tone;
            turnResult.segments = segments;
            turnResult.raw = data;
            return turnResult;
        } catch (error) {
            const isAborted = error.name === 'AbortError' ||
                              controller.signal.aborted ||
                              Boolean(safeOptions.isAborted) ||
                              Boolean(safeOptions.requestContext?.isAborted);

            if (isAborted) {
                log.info(`[${this.providerName}] Request aborted by user (key: ${reqKey}).`);
                return createProviderTurnResult({
                    text: "",
                    thoughts: "",
                    tone: "neutral",
                    toolCalls: [],
                    rawResponse: null,
                    usage: createTokenUsage({}),
                    finishReason: 'abort'
                });
            }

            const errMsg = String(error?.message || '').toLowerCase();
            const causeMsg = String(error?.cause?.message || '').toLowerCase();
            const errCode = error?.code || error?.cause?.code || '';

            const isSocketCrash =
                errMsg.includes('terminated') ||
                errMsg.includes('fetch failed') ||
                errMsg.includes('socket hang up') ||
                errMsg.includes('econnreset') ||
                errMsg.includes('etimedout') ||
                causeMsg.includes('terminated') ||
                causeMsg.includes('socket hang up') ||
                errCode === 'UND_ERR_SOCKET' ||
                errCode === 'UND_ERR_BODY_TIMEOUT' ||
                errCode === 'ECONNRESET' ||
                errCode === 'ETIMEDOUT';

            if (isSocketCrash) {
                log.alert(`[${this.providerName}] Socket crash / stream terminated:`, error);
                const crashErrorMessage = `⚠️ [Socket Crash] Kết nối tới Provider bị ngắt đột ngột: ${error.message || 'terminated'}`;

                if (chatMode === "normal" && typeof onChunk === 'function') {
                    onChunk({
                        id: `crash_${Date.now()}`,
                        type: 'error',
                        content: crashErrorMessage,
                        tone: 'serious',
                        isChunk: true,
                        isDone: true,
                        isFinal: true,
                        meta: {
                            isChunk: true,
                            isDone: true,
                            isFinal: true,
                            isError: true,
                            sender: 'bot',
                            errorCode: errCode || 'SOCKET_CRASH',
                            originalError: error.message
                        }
                    });
                }

                const crashResult = createProviderTurnResult({
                    text: "",
                    thoughts: "",
                    tone: "serious",
                    toolCalls: [],
                    rawResponse: null,
                    usage: createTokenUsage({}),
                    finishReason: 'error'
                });
                crashResult.isError = true;
                crashResult.errorMessage = crashErrorMessage;
                crashResult.errorCode = errCode || 'SOCKET_CRASH';
                return crashResult;
            }

            log.alert(`Error sending message to ${this.providerName}`, error);
            throw error;
        } finally {
            this.activeControllers.delete(reqKey);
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
