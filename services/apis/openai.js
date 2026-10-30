const OpenAICompatibleProvider = require('./openaiCompatibleProvider.js');
const modelParamsHandler = require('../../utils/config/modelParamsHandler.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');

class OpenAIProvider extends OpenAICompatibleProvider {
    constructor() {
        super("OpenAI");
        this.baseURL = "https://api.openai.com/v1";
        this.modelName = "gpt-4o";
        this.useStrictSummarySchema = false;
    }

    async init(config, state, toolList) {
        await super.init(config, state, toolList);
        const oaiConfig = config.apis?.openai || {};
        const constants = projectConstantsHandler.getConstantsSync();

        this.apiKey = oaiConfig.apiKey || config.apis?.ext || process.env.OPENAI_API_KEY;
        this.baseURL = oaiConfig.baseURL || constants.defaults?.openaiBaseURL || "https://api.openai.com/v1";
        this.modelName = oaiConfig.model || "gpt-4o";

        this.modelParams = (await modelParamsHandler.getParams(this.modelName)) || {};
        this.capacity = (await modelParamsHandler.getCapacity(this.modelName)) || { isMultimodal: false, isNativeTools: false };
    }
}

module.exports = OpenAIProvider;