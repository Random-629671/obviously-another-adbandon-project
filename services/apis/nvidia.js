const OpenAICompatibleProvider = require('./openaiCompatibleProvider.js');
const modelParamsHandler = require('../../utils/config/modelParamsHandler.js');
const projectConstantsHandler = require('../../utils/config/projectConstantsHandler.js');

class NvidiaNimProvider extends OpenAICompatibleProvider {
    constructor() {
        super("NVIDIA NIM");
        this.baseURL = "https://integrate.api.nvidia.com/v1";
        this.modelName = "minimaxai/minimax-m3";
        this.useStrictSummarySchema = true;
    }

    async init(config, state, toolList) {
        await super.init(config, state, toolList);
        const nimConfig = config.apis?.nvidia || {};
        const constants = projectConstantsHandler.getConstantsSync();

        this.apiKey = nimConfig.apiKey || config.apis?.ext || process.env.NVIDIA_API_KEY;
        this.baseURL = nimConfig.baseURL || constants.defaults?.nvidiaBaseURL || "https://integrate.api.nvidia.com/v1";
        this.modelName = nimConfig.model || "minimaxai/minimax-m3";
        
        this.modelParams = (await modelParamsHandler.getParams(this.modelName)) || {};
        this.capacity = (await modelParamsHandler.getCapacity(this.modelName)) || { isMultimodal: false, isNativeTools: false };
    }
}

module.exports = NvidiaNimProvider;