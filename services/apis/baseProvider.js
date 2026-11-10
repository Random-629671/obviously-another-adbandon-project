const { 
    defaultDailySummarySchema, 
    defaultOverallSummarySchema, 
    dailySummaryFallback, 
    overallSummaryFallback 
} = require('./shared/summarySchemas.js');
const { repairJSONString, findBalancedJSONObject, cleanAndParseJSON } = require('./shared/jsonRepair.js');
const { parseSSE } = require('./shared/sseParser.js');
const { combineSequentialTurnsForOpenAI } = require('./shared/openaiTurnFormatter.js');
const { 
    createProviderTurnResult, 
    validateProviderTurnResult, 
    createTokenUsage, 
    createNormalizedToolCall 
} = require('../../utils/core/contracts');

class BaseProvider {
    static defaultDailySummarySchema = defaultDailySummarySchema;
    static defaultOverallSummarySchema = defaultOverallSummarySchema;
    static dailySummaryFallback = dailySummaryFallback;
    static overallSummaryFallback = overallSummaryFallback;

    constructor() {
        this.dailySummarySchema = BaseProvider.defaultDailySummarySchema;
        this.overallSummarySchema = BaseProvider.defaultOverallSummarySchema;
    }

    async init(config, state, toolList) {
        throw new Error("init() must be implemented by the provider class");
    }

    async sendMessage(prompt, historyTurns = [], onChunk = null, options = {}) {
        throw new Error("sendMessage() must be implemented by the provider class");
    }

    abort(key = null) {
        return false;
    }

    async dailySummary(prompt) {
        throw new Error("dailySummary() must be implemented by the provider class");
    }

    async overallSummary(prompt) {
        throw new Error("overallSummary() must be implemented by the provider class");
    }

    async proactiveMessageMaker(prompt) {
        return "";
    }

    async initalMessageMaker(prompt) {
        return "";
    }

    createProviderResult(params) {
        return createProviderTurnResult(params);
    }

    validateProviderResult(res) {
        return validateProviderTurnResult(res);
    }

    createUsage(params) {
        return createTokenUsage(params);
    }

    createToolCall(params) {
        return createNormalizedToolCall(params);
    }

    // Helper utilities delegating to shared modules for backward compatibility
    repairJSONString(jsonStr) {
        return repairJSONString(jsonStr);
    }

    findBalancedJSONObject(str) {
        return findBalancedJSONObject(str);
    }

    cleanAndParseJSON(rawText, fallbackObj = null) {
        return cleanAndParseJSON(rawText, fallbackObj);
    }

    getNestedValue(obj, pathStr) {
        if (!pathStr) return "";
        return pathStr.split('.').reduce((acc, part) => acc && acc[part], obj);
    }

    combineSequentialTurnsForOpenAI(turns, isMultimodal) {
        return combineSequentialTurnsForOpenAI(turns, isMultimodal);
    }

    async parseSSE(response, onChunk) {
        return parseSSE(response, onChunk);
    }
}

module.exports = BaseProvider;