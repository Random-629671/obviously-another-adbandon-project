const { extractCleanPrompt } = require('../../../services/core/orchestrator/promptCleaner.js');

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
                        arguments: typeof tc.args === "string" ? tc.args : JSON.stringify(tc.args || {})
                    }
                }))
            });
        }
        // 2. Ánh xạ Native Tool Response (Tool role)
        else if (turn.role === "system" && turn.toolResult) {
            messages.push({
                role: "tool",
                tool_call_id: turn.toolResult.id,
                name: turn.toolResult.name,
                content: typeof turn.toolResult.text === 'string' ? turn.toolResult.text : JSON.stringify(turn.toolResult.text)
            });
        }
        // 3. Lượt văn bản hội thoại thông thường
        else {
            if (role === "system") {
                role = "user";
            }

            let textContent = turn.text || "";
            if (role === "user") {
                // Tiền xử lý bóc tách prompt sạch khỏi các lệnh thô /agent, /swarm
                textContent = extractCleanPrompt(textContent);
            }

            if (turn.isThought && textContent) {
                textContent = `<think>${textContent}</think>`;
            }

            const contentParts = [];
            const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
            if (turnAttachments && turnAttachments.length > 0) {
                for (const att of turnAttachments) {
                    if (att.type === 'image' && isMultimodal) {
                        const imageUrl = att.cloudUrl || (att.data ? `data:${att.mimeType || "image/jpeg"};base64,${att.data}` : null);
                        if (imageUrl) {
                            contentParts.push({
                                type: "image_url",
                                image_url: { url: imageUrl }
                            });
                        }
                    } else if (att.type === 'video' && isMultimodal) {
                        if (att.cloudUrl) {
                            contentParts.push({
                                type: "video_url",
                                video_url: { url: att.cloudUrl }
                            });
                        } else {
                            contentParts.push({
                                type: "text",
                                text: `--- ATTACHED VIDEO: ${att.name || 'Unnamed Video'} (${att.mimeType || 'video/mp4'}) [Cloud Upload Unavailable - Inline base64 video is not supported by the API Provider] ---`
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
    return messages;
}

module.exports = {
    combineSequentialTurnsForOpenAI
};