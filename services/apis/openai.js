const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js');

const defaultDailySummarySchema = {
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

const defaultOverallSummarySchema = {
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

class OpenAIProvider extends BaseProvider {
    constructor() {
        super();
        this.apiKey = "";
        this.baseURL = "https://api.openai.com/v1";
        this.modelName = "gpt-4o";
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
        const oaiConfig = config.apis?.openai || {};
        this.apiKey = oaiConfig.apiKey || config.apis?.ext;
        this.baseURL = oaiConfig.baseURL || "https://api.openai.com/v1";
        this.modelName = oaiConfig.model || "gpt-4o";

        this.modelParams = await modelParamsHandler.getParams(this.modelName);
        this.capacity = await modelParamsHandler.getCapacity(this.modelName);
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null) {
        log.debug(`OpenAI sendMessage requested. Prompt: ${JSON.stringify(prompt)}`);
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

        const messages = [{ role: "system", content: ins }];
        const formattedHistory = this.combineSequentialTurnsForOpenAI([...historyTurns, ...prompt], this.capacity.isMultimodal);
        messages.push(...formattedHistory);

        const payload = {
            model: this.modelName,
            messages: messages
        };

        if (chatMode === "neuro") {
            const oaiTools = this.capacity.isNativeTools ? this.mapToolsToOpenAI(this.toolList) : [];
            if (oaiTools.length > 0) payload.tools = oaiTools;

            const responseSchema = {
                type: "object",
                properties: {
                    overallTone: { type: "string" },
                    segments: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                tone: { type: "string" },
                                delay: { type: "number" },
                                message: { type: "string" }
                            },
                            required: ["tone", "message"],
                            additionalProperties: false
                        }
                    }
                },
                required: ["overallTone", "segments"],
                additionalProperties: false
            };

            payload.response_format = {
                type: "json_schema",
                json_schema: {
                    name: "companion_response",
                    strict: true,
                    schema: responseSchema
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
            payload.temperature = 1.0;
        }
        if (payload.max_tokens === undefined && this.modelParams?.max_tokens !== "remove" && this.modelParams?.max_tokens !== "REMOVE") {
            payload.max_tokens = 4096;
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
                // TỐI ƯU HÓA: Lấy toàn bộ mảng chunks tích lũy từ baseProvider
                const rawChunks = await this.parseSSE(res, onChunk);
                return { raw: rawChunks };
            }

            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            if (!choice) throw new Error("Choice empty from provider.");

            if (chatMode === "normal") {
                let textContent = choice.content || "";
                let reasoning = choice.reasoning_content || "";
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

            if (choice.tool_calls && choice.tool_calls.length > 0) {
                const functionCalls = choice.tool_calls.map(tc => {
                    const argsObj = JSON.parse(tc.function.arguments || "{}");
                    const argsArray = this.convertArgsObjectToArray(tc.function.name, argsObj);
                    return { name: tc.function.name, args: argsArray };
                });

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls,
                    usage: { total_tokens: data.usage?.total_tokens },
                    raw: data
                };
            }

            let reasoning = "";
            if (this.capacity.reasoningPath) {
                reasoning = this.getNestedValue(data, this.capacity.reasoningPath) || "";
            } else if (choice.reasoning_content) {
                reasoning = choice.reasoning_content;
            }

            const parsed = this.cleanAndParseJSON(choice.content) || { overallTone: "neutral", segments: [] };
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
            log.alert("Error sending message to OpenAI", error);
            return {
                overallTone: "neutral",
                segments: [{ tone: "neutral", message: "Gặp sự cố khi gửi tín hiệu đến OpenAI provider." }],
                functionCalls: null
            };
        }
    }

    async dailySummary(prompt) {
        log.debug("OpenAI dailySummary initiated");
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }],
            response_format: {
                type: "json_object"
            }
        };

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                payload[key] = val;
            }
        }

        if (this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            payload.temperature = 0.2;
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
            if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            // PHÒNG THỦ: Kiểm tra cả content và reasoning_content
            const text = choice ? (choice.content || choice.reasoning_content) : null;
            const parsed = this.cleanAndParseJSON(text);
            if (!parsed) {
                throw new Error("Phản hồi tóm tắt hàng ngày bị trống hoặc không đúng định dạng JSON.");
            }
            return parsed;
        } catch (error) {
            log.alert("OpenAI dailySummary error", error);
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
        log.debug("OpenAI overallSummary initiated");
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }],
            response_format: {
                type: "json_object"
            }
        };

        if (this.modelParams) {
            for (const [key, val] of Object.entries(this.modelParams)) {
                if (val === "remove" || val === "REMOVE") continue;
                payload[key] = val;
            }
        }

        if (this.modelParams?.temperature !== "remove" && this.modelParams?.temperature !== "REMOVE") {
            payload.temperature = 0.2;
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
            if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            // PHÒNG THỦ: Kiểm tra cả content và reasoning_content
            const text = choice ? (choice.content || choice.reasoning_content) : null;
            const parsed = this.cleanAndParseJSON(text);
            if (!parsed) {
                throw new Error("Phản hồi tóm tắt tổng thể bị trống hoặc không đúng định dạng JSON.");
            }
            return parsed;
        } catch (error) {
            log.alert("OpenAI overallSummary error", error);
            return {
                overallSummary: "Error generating overall summary.",
                overallOpenloop: [],
                overallInterests: [],
                overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
                improvementRoom: []
            };
        }
    }
}

module.exports = OpenAIProvider;