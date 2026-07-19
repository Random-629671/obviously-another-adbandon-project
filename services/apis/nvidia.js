const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js');
const mcpHandler = require('../mcpHandler.js');
const projectConstantsHandler = require('../../utils/projectConstantsHandler');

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

class NvidiaNimProvider extends BaseProvider {
    constructor() {
        super();
        this.apiKey = "";
        this.baseURL = "https://integrate.api.nvidia.com/v1";
        this.modelName = "minimaxai/minimax-m3";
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
        const nimConfig = config.apis?.nvidia || {};
        const constants = projectConstantsHandler.getConstantsSync();

        this.apiKey = nimConfig.apiKey || config.apis?.ext || process.env.NVIDIA_API_KEY;
        
        const defaultBaseUrl = constants.defaults?.nvidiaBaseURL || "https://integrate.api.nvidia.com/v1";
        this.baseURL = nimConfig.baseURL || defaultBaseUrl;
        this.modelName = nimConfig.model || "minimaxai/minimax-m3";
        
        this.modelParams = (await modelParamsHandler.getParams(this.modelName)) || {};
        this.capacity = (await modelParamsHandler.getCapacity(this.modelName)) || { isMultimodal: false, isNativeTools: false };
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null) {
        const constants = projectConstantsHandler.getConstantsSync();
        const chatMode = this.state.config.chatMode || constants.defaults?.chatMode || "neuro";
        
        // Truyền trực tiếp config từ RAM vào getSystemInstruction để ngăn đọc ổ đĩa đồng bộ liên tục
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

        const messages = [{ role: "system", content: ins }];
        const formattedHistory = this.combineSequentialTurnsForOpenAI([...historyTurns, ...prompt], this.capacity.isMultimodal);
        messages.push(...formattedHistory);

        const payload = {
            model: this.modelName,
            messages: messages
        };

        const activeMcpTools = mcpHandler.getTools();
        const oaiTools = this.capacity.isNativeTools ? this.mapToolsToOpenAI(activeMcpTools) : [];
        
        if (oaiTools.length > 0) {
            payload.tools = oaiTools;
            payload.tool_choice = "auto"; 
            log.info(`[Nvidia Provider] Dynamically bound ${oaiTools.length} tools to endpoint request payload with tool_choice: "auto"`);
        } else {
            log.info(`[Nvidia Provider] No active MCP Tools detected to bind.`);
        }

        if (chatMode === "neuro") {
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
                            required: ["tone", "delay", "message"], // Bổ sung delay vào trường required theo quy chuẩn Strict Schema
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
            payload.temperature = constants.defaults?.temperature || 1.0;
        }
        if (payload.max_tokens === undefined && this.modelParams?.max_tokens !== "remove" && this.modelParams?.max_tokens !== "REMOVE") {
            payload.max_tokens = constants.defaults?.maxTokens || 4096;
        }

        if (chatMode === "normal" && onChunk) {
            payload.stream = true;
        }

        try {
            log.debug(`[Nvidia Provider] POST request to ${this.baseURL}/chat/completions with payload:`, payload);
            
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error(`NVIDIA NIM HTTP Error ${res.status}: ${await res.text()}`);

            if (chatMode === "normal" && onChunk) {
                const streamResult = await this.parseSSE(res, onChunk);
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

                    log.info(`[Nvidia Provider] Stream parsing matched ${functionCalls.length} tool calls request.`);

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
            if (!choice) throw new Error("Response choice empty from NIM.");

            if (choice.tool_calls && choice.tool_calls.length > 0) {
                log.info("[Nvidia Provider] Non-stream JSON request returned a direct tool call.");
                const functionCalls = choice.tool_calls.map(tc => {
                    let argsObj = {};
                    try {
                        argsObj = JSON.parse(tc.function.arguments || "{}");
                    } catch (e) {}
                    return { name: tc.function.name, args: argsObj, id: tc.id }; 
                });

                let thoughts = choice.reasoning_content || "";
                let textContent = choice.content || "";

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

            let reasoning = "";
            if (this.capacity.reasoningPath) {
                reasoning = this.getNestedValue(data, this.capacity.reasoningPath) || "";
            } else if (choice.reasoning_content) {
                reasoning = choice.reasoning_content;
            }

            const contentText = choice.content || choice.reasoning_content;
            const parsed = this.cleanAndParseJSON(contentText) || { overallTone: "neutral", segments: [] };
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
            log.alert("Error sending message to NVIDIA NIM", error);
            throw error;
        }
    }

    async dailySummary(prompt) {
        log.debug("Nvidia dailySummary initiated");
        const constants = projectConstantsHandler.getConstantsSync();
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }],
            response_format: {
                type: "json_schema", // Sửa kiểu định dạng từ json_object thành json_schema đúng đặc tả API NIM
                json_schema: {
                    name: "daily_summary",
                    strict: true,
                    schema: this.dailySummarySchema
                }
            }
        };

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
            if (!res.ok) throw new Error(`Nvidia NIM HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            const text = choice ? (choice.content || choice.reasoning_content) : null;
            
            const fallback = {
                summary: "Error generating daily summary.",
                interests: [],
                sentiment: { tone: "neutral", reaction: "neutral" },
                openloop: [],
                improvementRoom: []
            };
            const parsed = this.cleanAndParseJSON(text, fallback);
            return parsed;
        } catch (error) {
            log.alert("Nvidia NIM dailySummary error", error);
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
        log.debug("Nvidia overallSummary initiated");
        const constants = projectConstantsHandler.getConstantsSync();
        const payload = {
            model: this.modelName,
            messages: [{ role: "user", content: prompt }],
            response_format: {
                type: "json_schema", // Sửa kiểu định dạng từ json_object thành json_schema đúng đặc tả API NIM
                json_schema: {
                    name: "overall_summary",
                    strict: true,
                    schema: this.overallSummarySchema
                }
            }
        };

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
            if (!res.ok) throw new Error(`Nvidia NIM HTTP ${res.status}`);
            const data = await res.json();
            const choice = data.choices?.[0]?.message;
            const text = choice ? (choice.content || choice.reasoning_content) : null;
            
            const fallback = {
                overallSummary: "Error generating overall summary.",
                overallOpenloop: [],
                overallInterests: [],
                overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
                improvementRoom: []
            };
            const parsed = this.cleanAndParseJSON(text, fallback);
            return parsed;
        } catch (error) {
            log.alert("Nvidia NIM overallSummary error", error);
            return {
                overallSummary: "Error generating overall summary.",
                overallOpenloop: [],
                overallInterests: [],
                overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
                improvementRoom: []
            };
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

module.exports = NvidiaNimProvider;