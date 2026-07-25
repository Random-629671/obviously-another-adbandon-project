function estimateTokenCount(text) {
    if (!text) return 0;
    const hasVietnamese = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệđìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i.test(text);
    const isJSON = text.trim().startsWith('{') || text.trim().startsWith('[');
    
    let charsPerToken = 4.0; // Tiếng Anh chuẩn (English default)
    if (hasVietnamese) {
        charsPerToken = 1.8; // Tiếng Việt có dấu trung bình 1.8 ký tự/token do cơ chế rã tách âm tiết phức tạp
    } else if (isJSON) {
        charsPerToken = 2.8; // JSON cú pháp trung bình 2.8 ký tự/token cho ngoặc, nháy kép
    }
    
    return Math.ceil(text.length / charsPerToken);
}

function estimateSessionTokens(turns) {
    let totalTokens = 0;
    for (const turn of turns) {
        if (turn.text) {
            totalTokens += estimateTokenCount(turn.text);
        }
        const attachments = turn.attachments || (turn.attachment ? [turn.attachment] : []);
        for (const att of attachments) {
            if (att.type === 'text') {
                const textContent = att.text || att.data || '';
                totalTokens += estimateTokenCount(textContent);
            } else if (att.type === 'image') {
                totalTokens += 258;
            }
        }
    }
    return totalTokens;
}

module.exports = {
    estimateTokenCount,
    estimateSessionTokens
};