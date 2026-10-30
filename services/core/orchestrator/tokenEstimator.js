function estimateTokenCount(text) {
    if (!text) return 0;
    const str = typeof text === 'string' ? text : JSON.stringify(text);
    const hasVietnamese = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệđìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i.test(str);
    const isJSON = str.trim().startsWith('{') || str.trim().startsWith('[');
    
    let charsPerToken = 4.0; // Tiếng Anh chuẩn (English default)
    if (hasVietnamese) {
        charsPerToken = 1.8; // Tiếng Việt có dấu trung bình 1.8 ký tự/token do cơ chế rã tách âm tiết phức tạp
    } else if (isJSON) {
        charsPerToken = 2.8; // JSON cú pháp trung bình 2.8 ký tự/token cho ngoặc, nháy kép
    }
    
    return Math.ceil(str.length / charsPerToken);
}

function estimateSessionTokens(turns) {
    if (!Array.isArray(turns)) return 0;
    let totalTokens = 0;
    for (const turn of turns) {
        if (!turn) continue;
        if (turn.text) {
            totalTokens += estimateTokenCount(turn.text);
        }
        if (turn.toolCalls && Array.isArray(turn.toolCalls)) {
            for (const tc of turn.toolCalls) {
                if (tc.args) totalTokens += estimateTokenCount(JSON.stringify(tc.args));
                if (tc.name) totalTokens += estimateTokenCount(tc.name);
            }
        }
        if (turn.toolResult && turn.toolResult.text) {
            totalTokens += estimateTokenCount(turn.toolResult.text);
        }
        const attachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        for (const att of attachments) {
            if (!att) continue;
            if (att.type === 'text') {
                const textContent = att.text || att.data || '';
                totalTokens += estimateTokenCount(textContent);
            } else if (att.type === 'image') {
                totalTokens += 258;
            } else if (att.type === 'video') {
                if (att.frames && Array.isArray(att.frames) && att.frames.length > 0) {
                    totalTokens += (att.frames.length * 258);
                } else {
                    totalTokens += 2580; // Ước tính tương đương video ~10 frames chuẩn
                }
            }
        }
    }
    return totalTokens;
}

module.exports = {
    estimateTokenCount,
    estimateSessionTokens
};
