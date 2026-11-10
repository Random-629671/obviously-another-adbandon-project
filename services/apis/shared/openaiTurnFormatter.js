const log = require('../../../utils/core/logger.js');
const { extractCleanPrompt } = require('../../../services/core/orchestrator/promptCleaner.js');

/**
 * Chuẩn hóa và kiểm tra tính toàn vẹn của chuỗi tin nhắn OpenAI.
 * Đảm bảo mọi turn role "tool" đều có assistant turn tương ứng chứa tool_calls hợp lệ ngay trước đó.
 *
 * @param {Array<Object>} messages
 * @returns {Array<Object>}
 */
function validateAndNormalizeOpenAIMessages(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
        return [];
    }

    const validated = [];
    /** @type {Map<string, Object>} */
    const pendingToolCalls = new Map();

    for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];

        if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            pendingToolCalls.clear();
            for (const tc of msg.tool_calls) {
                if (tc.id) {
                    pendingToolCalls.set(tc.id, tc);
                }
            }
            validated.push(msg);
        } else if (msg.role === "tool") {
            const callId = msg.tool_call_id || "";
            const matchingCall = pendingToolCalls.get(callId);
            if (matchingCall) {
                pendingToolCalls.delete(callId);
                validated.push(msg);
            } else if (pendingToolCalls.size === 1) {
                // Phục hồi an toàn nếu chỉ có 1 tool_call đang chờ duy nhất nhưng id bị lệch nhẹ
                const [singleId] = pendingToolCalls.keys();
                pendingToolCalls.delete(singleId);
                validated.push({
                    ...msg,
                    tool_call_id: singleId
                });
            } else {
                // Orphan tool message: không có assistant tool_calls tương ứng ngay trước đó
                log.warn(`[OpenAITurnFormatter] Phát hiện orphan tool message không hợp lệ (tool_call_id: ${callId}). Đang chuẩn hóa thành user role.`);
                validated.push({
                    role: "user",
                    content: `[Tool Output (${msg.name || "unknown"})]: ${msg.content}`
                });
            }
        } else {
            // Lượt văn bản thường: nếu vẫn còn tool_calls chưa được trả lời, bổ sung fallback rỗng để tránh lỗi HTTP 400
            if (pendingToolCalls.size > 0) {
                log.warn(`[OpenAITurnFormatter] Phát hiện ${pendingToolCalls.size} tool_call chưa có kết quả phản hồi trước khi chuyển sang turn mới. Đang tự động bù fallback tool response.`);
                for (const [missingId, tc] of pendingToolCalls.entries()) {
                    validated.push({
                        role: "tool",
                        tool_call_id: missingId,
                        name: tc.function?.name || "unknown",
                        content: "[Tool execution completed without response]"
                    });
                }
                pendingToolCalls.clear();
            }
            validated.push(msg);
        }
    }

    return validated;
}

function combineSequentialTurnsForOpenAI(turns, isMultimodal) {
    const messages = [];

    for (const turn of turns) {
        if (turn.metadata?.isSwarmInternal) {
            continue;
        }

        let role = turn.role === "model" ? "assistant" : turn.role;

        // 1. Ánh xạ Native Tool Call (Assistant)
        if (role === "assistant" && turn.toolCalls && turn.toolCalls.length > 0) {
            messages.push({
                role: "assistant",
                content: turn.text || null,
                tool_calls: turn.toolCalls.map(tc => ({
                    id: tc.id,
                    type: "function",
                    function: {
                        name: tc.name,
                        arguments: typeof tc.args === "string" ? tc.args : JSON.stringify(tc.args || tc.arguments || {})
                    }
                }))
            });
        }
        // 2. Ánh xạ Native Tool Response (Tool role)
        else if ((role === "tool" || role === "system") && turn.toolResult) {
            messages.push({
                role: "tool",
                tool_call_id: turn.toolResult.id || "",
                name: turn.toolResult.name || "unknown_tool",
                content: typeof turn.toolResult.text === 'string' ? turn.toolResult.text : JSON.stringify(turn.toolResult.text ?? "")
            });
        }
        // 3. Lượt văn bản hội thoại thông thường
        else {
            if (role === "system") {
                role = "user";
            }

            let textContent = turn.text || "";
            if (role === "user") {
                textContent = extractCleanPrompt(textContent);
            }

            if (turn.isThought && textContent) {
                textContent = `<think>${textContent}</think>`;
            }

            const contentParts = [];
            if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                for (const att of turn.attachments) {
                    if (att.type === 'image' && isMultimodal) {
                        if (att.data) {
                            contentParts.push({
                                type: "image_url",
                                image_url: { url: `data:${att.mimeType || "image/jpeg"};base64,${att.data}` }
                            });
                        } else {
                            contentParts.push({
                                type: "text",
                                text: `--- ATTACHED IMAGE: ${att.name || 'Unnamed Image'} ---`
                            });
                        }
                    } else if (att.type === 'video' && isMultimodal) {
                        if (Array.isArray(att.frames) && att.frames.length > 0) {
                            att.frames.forEach(frame => {
                                const frameData = typeof frame === 'string' ? frame : (frame.base64 || frame.data || '');
                                if (frameData) {
                                    contentParts.push({
                                        type: "image_url",
                                        image_url: { url: `data:image/jpeg;base64,${frameData}` }
                                    });
                                }
                            });
                        } else if (att.data) {
                            contentParts.push({
                                type: "image_url",
                                image_url: { url: `data:${att.mimeType || "image/jpeg"};base64,${att.data}` }
                            });
                        } else {
                            contentParts.push({
                                type: "text",
                                text: `--- ATTACHED VIDEO: ${att.name || 'Unnamed Video'} (${att.mimeType || 'video/mp4'}) ---`
                            });
                        }
                    } else if (att.type === 'text' && att.data) {
                        contentParts.push({
                            type: "text",
                            text: `--- ATTACHED FILE: ${att.name || 'Unnamed Code'} ---\n${att.data}\n--- END OF ATTACHED FILE ---`
                        });
                    }
                }
            }

            if (textContent) {
                contentParts.push({ type: "text", text: textContent });
            }

            let finalContent = contentParts;
            if (contentParts.length === 1 && contentParts[0].type === "text") {
                finalContent = contentParts[0].text;
            } else if (contentParts.length === 0) {
                finalContent = "";
            }

            messages.push({
                role: role,
                content: finalContent
            });
        }
    }

    return validateAndNormalizeOpenAIMessages(messages);
}

module.exports = {
    combineSequentialTurnsForOpenAI,
    validateAndNormalizeOpenAIMessages
};