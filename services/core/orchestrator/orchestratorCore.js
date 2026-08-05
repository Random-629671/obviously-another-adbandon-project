const { executeIndependentAgent } = require('./independentAgent.js');
const { rerunTurn } = require('./turnRerunner.js');
const { sendMessage: originalSendMessage } = require('./messageSender.js');
const { preprocessAndDispatch } = require('./queryPreprocessor.js');

/**
 * Entry point trung tâm điều phối gửi tin nhắn hội thoại
 */
async function sendMessage(options) {
    const { message, isSystem = false, sessionScope } = options;
    const role = isSystem ? "system" : "user";
    let textContent = "";
    let attachments = [];

    if (typeof message === "string") {
        textContent = message;
    } else if (typeof message === "object" && message !== null) {
        textContent = message.message || "";
        attachments = message.attachments || [];
    }

    // Ghi nhận lượt người gửi vào session bối cảnh trước khi xử lý
    const initialTurnsCount = sessionScope.getTurns().length;
    await sessionScope.addTurn(role, textContent, false, attachments);

    // Kiểm tra và tiền xử lý lệnh hệ thống (/swarm, /agent)
    const isCommandHandled = await preprocessAndDispatch({
        ...options,
        textContent
    });

    if (isCommandHandled) {
        return;
    }

    // Thực thi luồng xử lý LLM và Vòng lặp gọi công cụ tiêu chuẩn
    return originalSendMessage({
        ...options,
        textContent,
        initialTurnsCount
    });
}

module.exports = {
    sendMessage,
    rerunTurn,
    executeIndependentAgent
};