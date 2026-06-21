/**
 * Lớp trừu tượng BaseProvider làm hợp đồng (Interface) cho các API Provider.
 */
class BaseProvider {
    /**
     * Khởi tạo kết nối API và tạo System Instruction dựa trên Persona
     * @param {Object} config - Cấu hình hệ thống từ config.json
     * @param {Object} state - Trạng thái hệ thống (persona, historyLite, interestData, notebook, example)
     * @param {Array} toolList - Danh sách các function calling khả dụng
     */
    async init(config, state, toolList) {
        throw new Error("init() must be implemented by the provider class");
    }

    /**
     * Gửi tin nhắn thoại/văn bản và kỳ vọng nhận phản hồi dạng cấu trúc
     * @param {Array|string} prompt - Prompt hoặc danh sách các input parts
     * @returns {Promise<Object>} Trả về đối tượng JSON dạng:
     * {
     *   overallTone: string,
     *   segments: [{ tone: string, delay: number, message: string }],
     *   functionCalls: [{ name: string, args: any[] }] | null
     * }
     */
    async sendMessage(prompt) {
        throw new Error("sendMessage() must be implemented by the provider class");
    }

    async dailySummary(prompt) {
        throw new Error("dailySummary() must be implemented by the provider class");
    }

    async overallSummary(prompt) {
        throw new Error("overallSummary() must be implemented by the provider class");
    }

    async proactiveMessageMaker(prompt) {
        throw new Error("proactiveMessageMaker() must be implemented by the provider class");
    }

    async initalMessageMaker(prompt) {
        throw new Error("initalMessageMaker() must be implemented by the provider class");
    }
}

module.exports = BaseProvider;