const { extractCleanPrompt } = require('../core/orchestrator/promptCleaner.js');

/**
 * Ánh xạ danh sách turns thành định dạng promptTurns chuẩn cho LLM
 * Tiền xử lý bóc tách prompt sạch từ các lệnh /swarm, /agent kèm kiểm tra an toàn
 */
function mapTurnsToPromptFormat(turns) {
    if (!Array.isArray(turns)) return [];
    return turns
        .filter(t => t !== null && typeof t === 'object')
        .map(t => {
            if (t.role === 'model') {
                return {
                    role: 'model',
                    text: t.text || "",
                    toolCalls: t.toolCalls || null,
                    functionCalls: t.toolCalls || null
                };
            }
            if (t.role === 'system') {
                return {
                    role: 'system',
                    text: t.text || "",
                    toolResult: t.toolResult || null
                };
            }
            return {
                role: 'user',
                text: extractCleanPrompt(t.text || "")
            };
        });
}

/**
 * Lấy các turn phát sinh từ mốc startIndex và ánh xạ thành promptTurns
 */
function buildPromptTurnsFromSlice(turns, startIndex = 0, initialPromptText = null) {
    if (!Array.isArray(turns)) {
        return initialPromptText ? [{ role: "user", text: extractCleanPrompt(initialPromptText) }] : [];
    }
    const turnsSlice = turns.slice(startIndex);
    const mapped = mapTurnsToPromptFormat(turnsSlice);
    if (initialPromptText) {
        return [{ role: "user", text: extractCleanPrompt(initialPromptText) }, ...mapped];
    }
    return mapped;
}

module.exports = {
    mapTurnsToPromptFormat,
    buildPromptTurnsFromSlice
};