const log = require('../../../utils/core/logger.js');
const mcpHandler = require('../mcpHandler.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');

/**
 * Thực thi một công cụ đơn lẻ, phòng vệ lỗi lặp vô hạn và ghi nhật ký đồng bộ lên UI/Lịch sử
 */
async function executeSingleTool({
    call,
    executedToolCalls,
    sessionScope,
    sendChatMessageToUI,
    continueLoopObj,
    isNeuro = false,
    swarmMetadata = null
}) {
    const toolName = call.name;
    const args = call.args;
    const callId = call.id;
    const argsStr = JSON.stringify(args);

    const agentKey = swarmMetadata ? swarmMetadata.agentKey : null;
    const agentName = swarmMetadata ? swarmMetadata.agentName : null;

    // Safeguard: Phát hiện bẫy lặp vô hạn (Duplicate failed tool calls)
    const previousCall = executedToolCalls.find(c => c.name === toolName && c.argsStr === argsStr);
    if (previousCall && previousCall.isError) {
        log.warn(`[ToolExecutor] Phát hiện bẫy lặp vô hạn với công cụ '${toolName}' và cùng tham số. Đang dừng vòng lặp.`);
        const warningMsg = projectStringHandler.getString('safeguardLoopDetected', toolName);
        sendChatMessageToUI([{ tone: "serious", message: warningMsg, agentKey, agentName }], {}, sessionScope);
        await sessionScope.addTurn("system", warningMsg, false, [], null, null, swarmMetadata);
        continueLoopObj.value = false;
        return;
    }

    // Hiển thị tiến trình gọi công cụ trên UI Chat
    const toolCallMsg = projectStringHandler.getString('mcpCalling', toolName, JSON.stringify(args, null, 2));
    sendChatMessageToUI([{
        tone: "mcp-call",
        message: toolCallMsg,
        id: callId,
        agentKey,
        agentName
    }], {}, sessionScope);

    let toolResultStr = "";
    let isError = false;
    try {
        const mcpRes = await mcpHandler.executeTool(toolName, args);
        
        if (mcpRes && mcpRes.isError) {
            isError = true;
        }

        if (mcpRes && mcpRes.content) {
            toolResultStr = mcpRes.content.map(c => c.text || '').join('\n');
        } else {
            toolResultStr = JSON.stringify(mcpRes);
        }

        if (isError) {
            log.warn(`[ToolExecutor] Công cụ '${toolName}' trả về phản hồi lỗi:`, toolResultStr);
        }
    } catch (err) {
        log.alert(`[ToolExecutor] Ngoại lệ (Exception) khi thực thi công cụ '${toolName}':`, err);
        toolResultStr = `Error executing tool '${toolName}': ${err.message}`;
        isError = true;
    }

    executedToolCalls.push({ name: toolName, argsStr, isError });

    // Hiển thị kết quả công cụ lên UI Chat
    const toolResultMsg = projectStringHandler.getString('mcpResult', toolName, toolResultStr);
    sendChatMessageToUI([{
        tone: "mcp-result",
        message: toolResultMsg,
        id: callId,
        agentKey,
        agentName
    }], {}, sessionScope);

    // Đồng bộ kết quả vào cơ sở dữ liệu lịch sử hội thoại dưới dạng System Turn
    const toolResultPayload = {
        id: callId,
        name: toolName,
        text: toolResultStr
    };

    if (isNeuro) {
        await sessionScope.addTurn("system", `[Tool ${toolName} returned: ${toolResultStr}]`, false, [], null, toolResultPayload, swarmMetadata);
    } else {
        await sessionScope.addTurn("system", toolResultMsg, false, [], null, toolResultPayload, swarmMetadata);
    }
}

module.exports = {
    executeSingleTool
};
