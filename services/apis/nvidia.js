const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js'); // <--- IMPORT HANDLER MỚI

class NvidiaNimProvider extends BaseProvider {
    constructor() {
        super();
        this.apiKey = "";
        this.baseURL = "https://integrate.api.nvidia.com/v1";
        this.modelName = "minimaxai/minimax-m3";
        this.toolList = [];
        this.messages = [];
        this.modelParams = {}; // Lưu trữ tham số mô hình
    }

    async init(config, state, toolList) {
        this.toolList = toolList;
        const nimConfig = config.apis?.nvidia || {};
        this.apiKey = nimConfig.apiKey || config.apis?.ext || process.env.NVIDIA_API_KEY;
        this.baseURL = nimConfig.baseURL || "https://integrate.api.nvidia.com/v1";
        this.modelName = nimConfig.model || "minimaxai/minimax-m3";
        
        // Nạp tham số động của mô hình tương ứng
        this.modelParams = await modelParamsHandler.getParams(this.modelName);

        const ins = promptGen.getSystemInstruction(
            state.persona,
            state.historyLite,
            state.interestData,
            state.notebook,
            toolList,
            state.example
        );

        this.messages = [
            { role: "system", content: ins }
        ];
    }

    mapToolsToOpenAI(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            const decl = {
                type: "function",
                function: {
                    name: tool.name,
                    description: tool.description,
                }
            };
            if (tool.parameters && tool.parameters.properties) {
                decl.function.parameters = {
                    type: "object",
                    properties: {},
                    additionalProperties: false
                };
                if (tool.parameters.required) {
                    decl.function.parameters.required = tool.parameters.required;
                }
                for (const [key, prop] of Object.entries(tool.parameters.properties)) {
                    decl.function.parameters.properties[key] = {
                        type: prop.type === "NUMBER" ? "number" : "string",
                        description: prop.description
                    };
                    if (prop.enum) {
                        decl.function.parameters.properties[key].enum = prop.enum;
                    }
                }
            }
            return decl;
        });
    }

    convertArgsObjectToArray(funcName, argsObj) {
        const tool = this.toolList.find(t => t.name === funcName);
        if (!tool || !tool.parameters || !tool.parameters.call) {
            return [];
        }
        const paramNames = tool.parameters.call.split(',').map(p => p.trim());
        return paramNames.map(name => {
            const val = argsObj[name];
            return val !== undefined ? val : null;
        });
    }

    async sendMessage(prompt) {
        let content = "";
        if (typeof prompt === 'string') {
            content = prompt;
        } else if (Array.isArray(prompt)) {
            const parts = [];
            for (const p of prompt) {
                if (p.text) {
                    parts.push({ type: "text", text: p.text });
                } else if (p.inlineData) {
                    parts.push({
                        type: "image_url",
                        image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
                    });
                }
            }
            content = parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts;
        }

        this.messages.push({ role: "user", content: content });

        const oaiTools = this.mapToolsToOpenAI(this.toolList);
        const responseSchema = {
            type: "object",
            properties: {
                overallTone: {
                    type: "string",
                    enum: ["neutral","friendly","excited","curious","playful","empathetic","encouraging","serious","flirty","comforting","frustrated"]
                },
                segments: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            tone: {
                                type: "string",
                                enum: ["neutral","friendly","excited","curious","playful","empathetic","encouraging","serious","flirty","comforting","frustrated"]
                            },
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

        // Kết xuất payload sử dụng toàn bộ tham số động
        const payload = {
            model: this.modelName,
            messages: this.messages,
            temperature: this.modelParams.temperature !== undefined ? this.modelParams.temperature : 1.0,
            max_tokens: this.modelParams.max_tokens || 4096,
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "companion_response",
                    strict: true,
                    schema: responseSchema
                }
            }
        };

        if (this.modelParams.top_p !== undefined) {
            payload.top_p = this.modelParams.top_p;
        }

        if (this.modelParams.chat_template_kwargs) {
            payload.chat_template_kwargs = this.modelParams.chat_template_kwargs;
        }

        if (oaiTools.length > 0) payload.tools = oaiTools;

        try {
            const res = await fetch(`${this.baseURL}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${this.apiKey}`
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error(`NVIDIA NIM HTTP Error ${res.status}: ${await res.text()}`);

            const data = await res.json();
            log.info("Raw response from NVIDIA NIM:", JSON.stringify(data));
            const choice = data.choices?.[0]?.message;

            if (!choice) throw new Error("Response choice empty from NIM.");
            this.messages.push(choice);

            if (choice.reasoning_content) {
                log.info(`[NIM Reasoning Process]: ${choice.reasoning_content}`);
            }

            if (choice.tool_calls && choice.tool_calls.length > 0) {
                const functionCalls = choice.tool_calls.map(tc => {
                    const argsObj = JSON.parse(tc.function.arguments || "{}");
                    const argsArray = this.convertArgsObjectToArray(tc.function.name, argsObj);
                    return {
                        name: tc.function.name,
                        args: argsArray
                    };
                });

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls
                };
            }

            // SỬA ĐỔI ĐOẠN NÀY ĐỂ TRÁNH BỊ LỖI KHI choice.content LÀ NULL
            const contentToParse = choice.content || choice.reasoning_content;
            if (!contentToParse) {
                throw new Error("Both content and reasoning_content are empty from NIM choice.");
            }
            return JSON.parse(contentToParse);

        } catch (error) {
            log.alert("Error sending message to NVIDIA NIM", error);
            return {
                overallTone: "neutral",
                segments: [{ tone: "neutral", message: "Gặp sự cố khi kết nối đến NVIDIA NIM." }],
                functionCalls: null
            };
        }
    }

    async gen(prompt, schema) {
        const payload = {
            model: this.modelName,
            messages: [
                { role: "system", content: "You are an analytical assistant." },
                { role: "user", content: prompt }
            ],
            temperature: this.modelParams.temperature !== undefined ? this.modelParams.temperature : 1.0,
            max_tokens: this.modelParams.max_tokens || 4096,
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "analytical_response",
                    strict: true,
                    schema: schema
                }
            }
        };

        if (this.modelParams.top_p !== undefined) {
            payload.top_p = this.modelParams.top_p;
        }

        if (this.modelParams.chat_template_kwargs) {
            payload.chat_template_kwargs = this.modelParams.chat_template_kwargs;
        }

        const res = await fetch(`${this.baseURL}/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${this.apiKey}`
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) throw new Error(`HTTP Error ${res.status}: ${await res.text()}`);

        const data = await res.json();
        
        const choice = data.choices?.[0]?.message;
        if (!choice) throw new Error("Choice empty from provider in gen().");
        
        const contentToParse = choice.content || choice.reasoning_content;
        if (!contentToParse) {
            throw new Error("Both content and reasoning_content are empty in gen().");
        }
        return JSON.parse(contentToParse);
    }

    async dailySummary(prompt) {
        const schema = {
            type: "object",
            properties: {
                summary: { type: "string" },
                interests: { type: "array", items: { type: "string" } },
                sentiment: {
                    type: "object",
                    properties: { tone: { type: "string" }, reaction: { type: "string" } },
                    required: ["tone", "reaction"],
                    additionalProperties: false
                },
                improvementRoom: { type: "array", items: { type: "string" } },
                openloop: { type: "array", items: { type: "string" } }
            },
            required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"],
            additionalProperties: false
        };
        return this.gen(prompt, schema);
    }

    async overallSummary(prompt) {
        const schema = {
            type: "object",
            properties: {
                overallSummary: { type: "string" },
                overallInterests: { type: "array", items: { type: "string" } },
                overallSentiment: {
                    type: "object",
                    properties: { overall_tone: { type: "string" }, recent_reaction: { type: "string" } },
                    required: ["overall_tone", "recent_reaction"],
                    additionalProperties: false
                },
                improvementRoom: { type: "array", items: { type: "string" } },
                overallOpenloop: { type: "array", items: { type: "string" } }
            },
            required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"],
            additionalProperties: false
        };
        return this.gen(prompt, schema);
    }

    async proactiveMessageMaker(prompt) {
        const schema = {
            type: "object",
            properties: {
                overallTone: { type: "string" },
                segments: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: { tone: { type: "string" }, message: { type: "string" } },
                        required: ["tone", "message"],
                        additionalProperties: false
                    }
                }
            },
            required: ["overallTone", "segments"],
            additionalProperties: false
        };
        return this.gen(prompt, schema);
    }

    async initalMessageMaker(prompt) {
        const schema = {
            type: "object",
            properties: {
                overallTone: { type: "string" },
                segments: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: { tone: { type: "string" }, message: { type: "string" } },
                        required: ["tone", "message"],
                        additionalProperties: false
                    }
                }
            },
            required: ["overallTone", "segments"],
            additionalProperties: false
        };
        return this.gen(prompt, schema);
    }
}

module.exports = NvidiaNimProvider;