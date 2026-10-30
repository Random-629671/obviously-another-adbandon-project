const { extractCleanPrompt } = require('../../../services/core/orchestrator/promptCleaner.js');

function combineSequentialTurnsForGemini(turns, isMultimodal) {
    const merged = [];
    let currentGroup = null;

    for (const turn of turns) {
        if (turn.metadata?.isSwarmInternal) {
            continue;
        }

        let role = turn.role === "model" ? "model" : turn.role;
        
        if (turn.toolResult) {
            role = "function"; 
        } else if (role === "system") {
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

        const parts = [];

        if (turn.role === "model" && turn.toolCalls && turn.toolCalls.length > 0) {
            if (textContent) {
                parts.push({ text: textContent });
            }
            turn.toolCalls.forEach(tc => {
                parts.push({
                    functionCall: {
                        name: tc.name,
                        args: tc.args || {}
                    }
                });
            });
        }
        else if ((role === "function" || role === "tool") && turn.toolResult) {
            let resObj = {};
            try {
                resObj = JSON.parse(turn.toolResult.text);
                if (typeof resObj !== "object" || resObj === null) {
                    resObj = { result: turn.toolResult.text };
                }
            } catch (e) {
                resObj = { result: turn.toolResult.text };
            }
            parts.push({
                functionResponse: {
                    name: turn.toolResult.name,
                    response: resObj
                }
            });
        } else {
            const turnAttachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
            if (turnAttachments && turnAttachments.length > 0) {
                for (const att of turnAttachments) {
                    if (att.type === 'image') {
                        if (isMultimodal && att.data) {
                            parts.push({
                                inlineData: {
                                    mimeType: att.mimeType || "image/jpeg",
                                    data: att.data
                                }
                            });
                        } else {
                            parts.push({
                                text: `--- ATTACHED IMAGE: ${att.name || 'Unnamed Image'} ---`
                            });
                        }
                    } else if (att.type === 'video') {
                        if (isMultimodal) {
                            if (att.frames && att.frames.length > 0) {
                                att.frames.forEach(frame => {
                                    parts.push({
                                        inlineData: {
                                            mimeType: frame.mimeType || "image/jpeg",
                                            data: frame.base64
                                        }
                                    });
                                });
                            } else if (att.data) {
                                parts.push({
                                    inlineData: {
                                        mimeType: att.mimeType || "video/mp4",
                                        data: att.data
                                    }
                                });
                            } else {
                                parts.push({
                                    text: `--- ATTACHED VIDEO: ${att.name || 'Unnamed Video'} ---`
                                });
                            }
                        } else {
                            parts.push({
                                text: `--- ATTACHED VIDEO: ${att.name || 'Unnamed Video'} ---`
                            });
                        }
                    } else if (att.type === 'text' && att.data) {
                        parts.push({
                            text: `--- ATTACHED FILE: ${att.name || 'Unnamed Code'} ---\n${att.data}\n--- END OF ATTACHED FILE ---`
                        });
                    }
                }
            }
            if (textContent) {
                parts.push({ text: textContent });
            }
        }

        if (!currentGroup || currentGroup.role !== role) {
            if (currentGroup) merged.push(currentGroup);
            currentGroup = { role, parts };
        } else {
            currentGroup.parts.push(...parts);
        }
    }
    if (currentGroup) merged.push(currentGroup);
    return merged;
}

module.exports = {
    combineSequentialTurnsForGemini
};