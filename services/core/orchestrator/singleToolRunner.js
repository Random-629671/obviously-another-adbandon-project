const log = require('../../../utils/core/logger.js');
const mcpHandler = require('../mcpHandler.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const { createEnvelope } = require('../../../utils/core/contracts/envelopeContract.js');

/**
 * Thực thi một công cụ đơn lẻ, phòng vệ lỗi lặp vô hạn và ghi nhật ký đồng bộ lên UI/Lịch sử qua ChatEnvelope.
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
    const args = call.args || {};
    const callId = call.id || `call_${Date.now()}`;
    const argsStr = JSON.stringify(args);

    const agentKey = swarmMetadata ? swarmMetadata.agentKey : null;
    const agentName = swarmMetadata ? swarmMetadata.agentName : null;

    // Safeguard: Phát hiện bẫy lặp vô hạn (Duplicate failed tool calls)
    const previousCall = executedToolCalls.find(c => c.name === toolName && c.argsStr === argsStr);
    if (previousCall && previousCall.isError) {
        log.warn(`[ToolExecutor] Phát hiện bẫy lặp vô hạn với công cụ '${toolName}' và cùng tham số. Đang dừng vòng lặp.`);
        const warningMsg = projectStringHandler.getString('safeguardLoopDetected', toolName);
        
        sendChatMessageToUI([
            createEnvelope({
                type: 'error',
                content: warningMsg,
                tone: 'serious',
                meta: {
                    isError: true,
                    isWarning: true,
                    agentKey,
                    agentName,
                    callId,
                    toolName
                }
            })
        ], {}, sessionScope);

        await sessionScope.addTurn("system", warningMsg, false, [], null, null, {
            ...(swarmMetadata || {}),
            type: "warning",
            isError: true,
            callId,
            toolName
        });
        continueLoopObj.value = false;
        return;
    }

    // Gửi Tool Call dạng ChatEnvelope chuẩn đến Renderer UI
    sendChatMessageToUI([
        createEnvelope({
            type: 'tool_call',
            content: `[Calling ${toolName}...]`,
            tone: 'neutral',
            meta: {
                callId,
                toolName,
                args,
                agentKey,
                agentName
            }
        })
    ], {}, sessionScope);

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
            toolResultStr = typeof mcpRes === 'string' ? mcpRes : JSON.stringify(mcpRes, null, 2);
        }

        if (isError) {
            log.warn(`[ToolExecutor] Công cụ '${toolName}' trả về phản hồi lỗi:`, toolResultStr);
        }
    } catch (err) {
        log.alert(`[ToolExecutor] Ngoại lệ khi thực thi công cụ '${toolName}':`, err);
        toolResultStr = `Error executing tool '${toolName}': ${err.message}`;
        isError = true;
    }

    // Lưu vết để phục vụ kiểm tra bẫy lặp vô hạn
    executedToolCalls.push({ name: toolName, argsStr, isError });

    // Gửi kết quả Tool Result dạng ChatEnvelope chuẩn lên UI
    sendChatMessageToUI([
        createEnvelope({
            type: 'tool_result',
            content: toolResultStr,
            tone: isError ? 'frustrated' : 'neutral',
            meta: {
                callId,
                toolName,
                args,
                agentKey,
                agentName,
                isError
            }
        })
    ], {}, sessionScope);

    const toolResultPayload = {
        id: callId,
        name: toolName,
        text: toolResultStr
    };

    // Tool Result được ghi nhận là một lượt system để cung cấp context cho LLM
    await sessionScope.addTurn("system", toolResultStr, false, [], null, toolResultPayload, {
        ...(swarmMetadata || {}),
        callId,
        agentKey,
        isError
    });
}

module.exports = {
    executeSingleTool
};