const log = require('../../../utils/core/logger.js');
const mcpHandler = require('../mcpHandler.js');
const mcpInternalTools = require('../../../utils/mcp/mcpInternalTools.js');
const projectStringHandler = require('../../../utils/config/projectStringHandler.js');
const { createEnvelope } = require('../../../utils/core/contracts/envelopeContract.js');

const CODING_WRITE_TOOLS = new Set([
    'write_workspace_file',
    'write_file',
    'toolWriteFile',
    'patch_workspace_file',
    'patch_file',
    'toolPatchFile'
]);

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
    swarmMetadata = null,
    workingTurns = null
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

        if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
            await sessionScope.flushImmediately();
        }

        continueLoopObj.value = false;
        return;
    }

    // Gửi Tool Call dạng ChatEnvelope chuẩn đến Renderer UI (content để rỗng, dữ liệu đặt trong meta)
    sendChatMessageToUI([
        createEnvelope({
            type: 'tool_call',
            content: '',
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
        let mcpRes;

        // Ưu tiên định tuyến trực tiếp qua mcpInternalTools nếu là công cụ cục bộ/workspace
        if (mcpInternalTools && typeof mcpInternalTools.hasTool === 'function' && mcpInternalTools.hasTool(toolName)) {
            mcpRes = await mcpInternalTools.executeTool(toolName, args);
        } else {
            try {
                mcpRes = await mcpHandler.executeTool(toolName, args);
            } catch (handlerErr) {
                if (mcpInternalTools && typeof mcpInternalTools.executeTool === 'function') {
                    mcpRes = await mcpInternalTools.executeTool(toolName, args);
                } else {
                    throw handlerErr;
                }
            }
        }

        // Bẫy fallback: nếu mcpHandler báo lỗi không tìm thấy công cụ, thử giải quyết qua mcpInternalTools
        if (mcpRes && mcpRes.isError && mcpInternalTools && typeof mcpInternalTools.hasTool === 'function' && mcpInternalTools.hasTool(toolName)) {
            const hasNotFoundText = mcpRes.content && mcpRes.content.some(c => (c.text || '').toLowerCase().includes('not found') || (c.text || '').toLowerCase().includes('disabled'));
            if (hasNotFoundText) {
                log.info(`[ToolExecutor] Đang chuyển tiếp fallback công cụ '${toolName}' qua mcpInternalTools.`);
                mcpRes = await mcpInternalTools.executeTool(toolName, args);
            }
        }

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
        } else if (CODING_WRITE_TOOLS.has(toolName)) {
            // Kích hoạt postAgentWriteHook tự động tạo điểm commit Git sau khi ghi/vá file
            try {
                const codingManager = require('../../coding/codingManager.js');
                if (codingManager && typeof codingManager.postAgentWriteHook === 'function') {
                    await codingManager.postAgentWriteHook(toolName, args);
                }
            } catch (hookErr) {
                log.warn(`[ToolExecutor] Lỗi trong postAgentWriteHook sau khi chạy '${toolName}':`, hookErr);
            }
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

    const toolTurnMetadata = {
        ...(swarmMetadata || {}),
        callId,
        agentKey,
        isError
    };

    // Duy trì tính toàn vẹn của chuỗi workingTurns cho các vòng lặp LLM kế tiếp
    if (Array.isArray(workingTurns)) {
        workingTurns.push({
            role: "tool",
            text: toolResultStr,
            isThought: false,
            attachments: [],
            toolCalls: null,
            toolResult: toolResultPayload,
            metadata: toolTurnMetadata
        });
    }

    // Tool Result được ghi nhận là một lượt system để cung cấp context cho LLM
    await sessionScope.addTurn("system", toolResultStr, false, [], null, toolResultPayload, toolTurnMetadata);

    // Kích hoạt ghi đĩa tức thì, bypass bộ đệm debounce 1.500ms
    if (sessionScope && typeof sessionScope.flushImmediately === 'function') {
        await sessionScope.flushImmediately();
    }
}

module.exports = {
    executeSingleTool
};