/**
 * services/titleGenerator.js
 * Quản lý sinh tiêu đề hội thoại tự động bằng LLM
 *
 * [CONSTANT EXTERNALIZATION H] Dynamic loading from projectConstants.json
 */

const stateManager = require('./stateManager.js');
const log = require('../utils/logger.js');
const projectConstantsHandler = require('../utils/projectConstantsHandler');

async function generateAutoTitle(userText, botText, currentApiInstance = null) {
    const state = stateManager.getState();
    const constants = projectConstantsHandler.getConstantsSync();
    
    const titleConf = state.config.titleGeneration || constants.titleGeneration;
    
    if (!titleConf.enabled || !titleConf) {
        return constants.orchestrator?.fallbackSessionTitle || "Untitled Chat";
    }

    log.debug(`generateAutoTitle invoking auto-title using: ${titleConf.provider} [${titleConf.model}]`);
    try {
        // TỐI ƯU HÓA: Tái sử dụng trực tiếp kết nối API Provider đang hoạt động để tránh lãng phí RAM tạo mới
        let titleApi = currentApiInstance;
        
        if (!titleApi) {
            log.info("[Title Generator] Dedicated API Instance missing. Creating fallback clone instance.");
            const clonedConfig = { ...state.config, chatMode: constants.defaults?.chatMode || "normal" };
            const clonedState = { ...state, config: clonedConfig };

            switch (titleConf.provider) {
                case "gemini":
                    const GeminiProvider = require('./apis/gemini.js');
                    titleApi = new GeminiProvider();
                    break;
                case "openai":
                    const OpenAIProvider = require('./apis/openai.js');
                    titleApi = new OpenAIProvider();
                    break;
                case "nvidia":
                    const NvidiaProvider = require('./apis/nvidia.js');
                    titleApi = new NvidiaProvider();
                    break;
                default:
                    if (state.config.provider === "gemini") {
                        const GeminiProvider = require('./apis/gemini.js');
                        titleApi = new GeminiProvider();
                    } else if (state.config.provider === "openai") {
                        const OpenAIProvider = require('./apis/openai.js');
                        titleApi = new OpenAIProvider();
                    } else {
                        const NvidiaProvider = require('./apis/nvidia.js');
                        titleApi = new NvidiaProvider();
                    }
            }

            if (titleApi) {
                await titleApi.init(clonedConfig, clonedState, []);
            }
        }

        if (!titleApi) {
            throw new Error("No API provider available for title generation.");
        }

        const payload = [
            {
                role: "user",
                text: `Role: Professional Conversation Title Generator.
Task: Create a highly concise, descriptive title summarizing the start of this conversation.

Rules:
1. Keep it in the exact same language as the conversation (e.g. Vietnamese if the conversation is in Vietnamese, English if English).
2. Respond with ONLY the title.
3. Absolutely NO quotes, NO periods, NO markdown formatting (no asterisks, no hashes, no backticks), NO prefix explanation (do NOT say "Title:", "Here is the title:", etc.).
4. Focus on the core topic or action being discussed.

Conversation:
User: "${userText}"
Assistant: "${botText}"

Title:`
            }
        ];

        const response = await titleApi.sendMessage(payload, []);

        let title = "";
        if (response && response.segments) {
            title = response.segments
                .filter(s => !s.isThought && s.tone !== "thinking")
                .map(s => s.message)
                .join(" ")
                .trim();
        } else if (typeof response === "string") {
            title = response;
        }

        const fallbackTitle = constants.orchestrator?.fallbackAutoTitle || "New Conversation";
        if (!title || title.includes("{") || title.trim() === "...") {
            title = fallbackTitle;
        }

        title = title.replace(/^(Title|Topic|Subject|Tiêu đề|Chủ đề):\s*/i, "");
        title = title.replace(/^["'`*#\s\[]+|["'`*#\s\]]+$/g, "");

        const maxLen = constants.orchestrator?.autoTitleMaxLength || 30;
        return title.replace(/["'<>:/\\|?*]/g, "").substring(0, maxLen).trim();
    } catch (error) {
        log.warn("Failed to generate title with dedicated config, fallback.", error);
        return constants.orchestrator?.fallbackSessionTitle || "Untitled Chat";
    }
}

module.exports = {
    generateAutoTitle
};
