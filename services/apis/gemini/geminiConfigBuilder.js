const { geminiNeuroResponseSchema, mapToolsToGemini } = require('./geminiSchemas.js');
const mcpHandler = require('../../core/mcpHandler.js');

function buildGeminiConfig({
    modelName,
    modelParams,
    chatMode,
    capacity,
    systemInstruction,
    constants,
    activeAgentKey = null
}) {
    const config = {
        systemInstruction: systemInstruction
    };

    if (modelName.startsWith("gemini-2.5") || modelName.startsWith("gemini-3")) {
        config.thinkingConfig = {
            includeThoughts: true
        };
    }

    const activeMcpTools = mcpHandler.getTools(activeAgentKey);
    const geminiTools = capacity.isNativeTools ? mapToolsToGemini(activeMcpTools) : [];
    if (geminiTools && geminiTools.length > 0) {
        config.tools = [{ functionDeclarations: geminiTools }];
    }

    if (chatMode === "neuro") {
        config.responseMimeType = 'application/json';
        config.responseSchema = geminiNeuroResponseSchema;
    }

    if (modelParams) {
        for (const [key, val] of Object.entries(modelParams)) {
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

    if (config.temperature === undefined && modelParams?.temperature !== "remove" && modelParams?.temperature !== "REMOVE") {
        config.temperature = constants.defaults?.temperature || 1.0;
    }
    if (config.maxOutputTokens === undefined && modelParams?.max_tokens !== "remove" && modelParams?.max_tokens !== "REMOVE") {
        config.maxOutputTokens = constants.defaults?.maxTokens || 4096;
    }

    return config;
}

module.exports = {
    buildGeminiConfig
};