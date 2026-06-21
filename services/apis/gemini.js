const BaseProvider = require('./baseProvider.js');
const log = require('../../utils/logger.js');
const { GoogleGenAI } = require('@google/genai');
const promptGen = require('../../data/prompt/promptGen.js');
const modelParamsHandler = require('../../utils/modelParamsHandler.js'); // <--- IMPORT HANDLER MỚI

class GeminiProvider extends BaseProvider {
    constructor() {
        super();
        this.chatAPI = null;
        this.chatModel = null;
        this.modelNameChat = "gemini-2.5-flash";
        this.modelNameSummarizeAnalyze = "gemini-2.5-flash";
        this.toolList = [];
        this.modelParams = {}; // Lưu trữ tham số mô hình
    }

    async init(config, state, toolList) {
        this.toolList = toolList;
        const apiKey = config.apis?.ext || config.apis?.gemini || process.env.GEMINI_API_KEY;
        this.chatAPI = new GoogleGenAI({ apiKey: apiKey });

        this.modelNameChat = config.model || "gemini-2.5-flash";
        this.modelNameSummarizeAnalyze = config.model || "gemini-2.5-flash";

        // Nạp tham số động cho mô hình Gemini đang dùng
        this.modelParams = await modelParamsHandler.getParams(this.modelNameChat);

        const ins = promptGen.getSystemInstruction(
            state.persona,
            state.historyLite,
            state.interestData,
            state.notebook,
            toolList,
            state.example
        );

        const geminiTools = this.mapToolsToGemini(toolList);

        this.chatModel = this.chatAPI.chats.create({
            model: this.modelNameChat,
            config: {
                // Áp dụng tham số cấu hình động từ modelParams
                temperature: this.modelParams.temperature !== undefined ? this.modelParams.temperature : 1.0,
                maxOutputTokens: this.modelParams.max_tokens || 4096,
                systemInstruction: ins,
                mediaResolution: 'MEDIA_RESOLUTION_MEDIUM',
                safetySettings: [
                    { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
                    { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
                ],
                tools: geminiTools.length > 0 ? [{ functionDeclarations: geminiTools }] : undefined,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'OBJECT',
                    properties: {
                        overallTone: {
                            type: 'STRING',
                            enum: ["neutral","friendly","excited","curious","playful","empathetic","encouraging","serious","flirty","comforting","frustrated"]
                        },
                        segments: {
                            type: 'ARRAY',
                            items: {
                                type: 'OBJECT',
                                properties: {
                                    tone: {
                                        type: 'STRING',
                                        enum: ["neutral","friendly","excited","curious","playful","empathetic","encouraging","serious","flirty","comforting","frustrated"]
                                    },
                                    delay: { type: 'NUMBER' },
                                    message: { type: 'STRING' }
                                },
                                required: ["tone", "message"]
                            }
                        }
                    },
                    required: ["overallTone", "segments"]
                }
            }
        });
    }

    mapToolsToGemini(toolList) {
        if (!toolList || toolList.length === 0) return [];
        return toolList.map(tool => {
            const decl = {
                name: tool.name,
                description: tool.description,
            };
            if (tool.parameters && tool.parameters.properties) {
                decl.parameters = {
                    type: "OBJECT",
                    properties: {}
                };
                if (tool.parameters.required) {
                    decl.parameters.required = tool.parameters.required;
                }
                for (const [key, prop] of Object.entries(tool.parameters.properties)) {
                    decl.parameters.properties[key] = {
                        type: prop.type === "NUMBER" ? "NUMBER" : "STRING",
                        description: prop.description
                    };
                    if (prop.enum) {
                        decl.parameters.properties[key].enum = prop.enum;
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
        try {
            const response = await this.chatModel.sendMessage({ message: prompt });
            
            let nativeCalls = [];
            if (response.functionCalls) {
                nativeCalls = response.functionCalls;
            } else if (response.candidates?.[0]?.content?.parts) {
                const parts = response.candidates[0].content.parts;
                for (const part of parts) {
                    if (part.functionCall) {
                        nativeCalls.push(part.functionCall);
                    }
                }
            }

            if (nativeCalls && nativeCalls.length > 0) {
                const functionCalls = nativeCalls.map(call => {
                    const argsArray = this.convertArgsObjectToArray(call.name, call.args || {});
                    return {
                        name: call.name,
                        args: argsArray
                    };
                });

                return {
                    overallTone: "neutral",
                    segments: [{ tone: "neutral", message: "..." }],
                    functionCalls: functionCalls
                };
            }

            return JSON.parse(response.text);
        } catch (error) {
            log.alert("Error sending message to Gemini", error);
            return {
                overallTone: "neutral",
                segments: [{ tone: "neutral", message: "Gặp sự cố khi kết nối đến máy chủ Gemini." }],
                functionCalls: null
            };
        }
    }

    async gen(prompt, config) {
        // Áp dụng tham số cấu hình động cho các hoạt động generate tĩnh (tóm tắt, phân tích)
        const finalConfig = {
            ...config,
            temperature: this.modelParams.temperature !== undefined ? this.modelParams.temperature : 1.0,
            maxOutputTokens: this.modelParams.max_tokens || 4096
        };

        const result = await this.chatAPI.models.generateContent({
            model: this.modelNameSummarizeAnalyze,
            contents: prompt,
            config: finalConfig
        });
        return JSON.parse(result.candidates[0].content.parts[0].text);
    }

    async dailySummary(prompt) {
        return this.gen(prompt, {
            responseMimeType: 'application/json',
            responseSchema: {
                type: 'OBJECT',
                properties: {
                    summary: { type: 'STRING' },
                    interests: { type: 'ARRAY', items: { type: 'STRING' } },
                    sentiment: {
                        type: 'OBJECT',
                        properties: { tone: { type: 'STRING' }, reaction: { type: 'STRING' } },
                        required: ["tone", "reaction"]
                    },
                    improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
                    openloop: { type: 'ARRAY', items: { type: 'STRING' } }
                },
                required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"]
            }
        });
    }

    async overallSummary(prompt) {
        return this.gen(prompt, {
            responseMimeType: 'application/json',
            responseSchema: {
                type: 'OBJECT',
                properties: {
                    overallSummary: { type: 'STRING' },
                    overallInterests: { type: 'ARRAY', items: { type: 'STRING' } },
                    overallSentiment: {
                        type: 'OBJECT',
                        properties: { overall_tone: { type: 'STRING' }, recent_reaction: { type: 'STRING' } },
                        required: ["overall_tone", "recent_reaction"]
                    },
                    improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
                    overallOpenloop: { type: 'ARRAY', items: { type: 'STRING' } }
                },
                required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"]
            }
        });
    }

    async proactiveMessageMaker(prompt) {
        return this.gen(prompt, {
            responseMimeType: 'application/json',
            responseSchema: {
                type: 'OBJECT',
                properties: {
                    overallTone: { type: 'STRING' },
                    segments: {
                        type: 'ARRAY',
                        items: {
                            type: 'OBJECT',
                            properties: { tone: { type: 'STRING' }, message: { type: 'STRING' } },
                            required: ["tone", "message"]
                        }
                    }
                },
                required: ["overallTone", "segments"]
            }
        });
    }

    async initalMessageMaker(prompt) {
        return this.gen(prompt, {
            responseMimeType: 'application/json',
            responseSchema: {
                type: 'OBJECT',
                properties: {
                    overallTone: { type: 'STRING' },
                    segments: {
                        type: 'ARRAY',
                        items: {
                            type: 'OBJECT',
                            properties: { tone: { type: 'STRING' }, message: { type: 'STRING' } },
                            required: ["tone", "message"]
                        }
                    }
                },
                required: ["overallTone", "segments"]
            }
        });
    }
}

module.exports = GeminiProvider;