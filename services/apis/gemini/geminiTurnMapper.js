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
                        args: tc.args || tc.arguments || {}
                    }
                });
            });
        }
        else if ((role === "function" || role === "tool") && turn.toolResult) {
            let resObj = {};
            try {
                resObj = typeof turn.toolResult.text === 'string' ? JSON.parse(turn.toolResult.text) : turn.toolResult.text;
                if (typeof resObj !== "object" || resObj === null) {
                    resObj = { result: String(turn.toolResult.text) };
                }
            } catch (e) {
                resObj = { result: String(turn.toolResult.text) };
            }
            parts.push({
                functionResponse: {
                    name: turn.toolResult.name,
                    response: resObj
                }
            });
        } else {
            if (Array.isArray(turn.attachments) && turn.attachments.length > 0) {
                for (const att of turn.attachments) {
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
                            if (Array.isArray(att.frames) && att.frames.length > 0) {
                                att.frames.forEach(frame => {
                                    const frameData = typeof frame === 'string' ? frame : (frame.base64 || frame.data || '');
                                    if (frameData) {
                                        parts.push({
                                            inlineData: {
                                                mimeType: "image/jpeg",
                                                data: frameData
                                            }
                                        });
                                    }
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
