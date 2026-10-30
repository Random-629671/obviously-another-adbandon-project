/**
 * Trích xuất nội dung prompt thuần túy loại bỏ tiền tố lệnh (/swarm, /agent)
 * Dùng cho tầng formatters trước khi gửi đến API, giữ nguyên dữ liệu gốc trên đĩa
 */
function extractCleanPrompt(text) {
    if (typeof text !== 'string') return text || '';
    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();

    if (lower.startsWith('/swarm')) {
        const afterCmd = trimmed.slice(6).trim();
        return afterCmd;
    }

    if (lower.startsWith('/agent')) {
        const afterCmd = trimmed.slice(6).trim();
        const spaceIdx = afterCmd.indexOf(' ');
        if (spaceIdx === -1) {
            return "";
        }
        return afterCmd.slice(spaceIdx).trim();
    }

    return text;
}

module.exports = {
    extractCleanPrompt
};