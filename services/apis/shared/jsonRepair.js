const log = require('../../../utils/core/logger.js');

function repairJSONString(jsonStr) {
    let repaired = "";
    let openBraces = 0;
    let openBrackets = 0;
    let inString = false;
    let escapeNext = false;

    for (let i = 0; i < jsonStr.length; i++) {
        const char = jsonStr[i];

        if (escapeNext) {
            repaired += char;
            escapeNext = false;
            continue;
        }

        if (char === '\\') {
            repaired += char;
            escapeNext = true;
            continue;
        }

        if (char === '"') {
            inString = !inString;
            repaired += char;
            continue;
        }

        if (inString) {
            if (char === '\n') {
                repaired += '\\n';
            } else if (char === '\r') {
                repaired += '\\r';
            } else {
                repaired += char;
            }
        } else {
            if (char === '{') openBraces++;
            else if (char === '}') openBraces--;
            else if (char === '[') openBrackets++;
            else if (char === ']') openBrackets--;
            repaired += char;
        }
    }

    if (escapeNext) {
        repaired = repaired.slice(0, -1);
        escapeNext = false;
    }

    if (inString) {
        repaired += '"';
    }

    while (openBrackets > 0) {
        repaired += ']';
        openBrackets--;
    }
    while (openBraces > 0) {
        repaired += '}';
        openBraces--;
    }

    repaired = repaired.replace(/,\s*([\]}])/g, '$1');
    return repaired;
}

function findBalancedJSONObject(str) {
    const braceIndices = [];
    for (let i = 0; i < str.length; i++) {
        if (str[i] === '{') {
            braceIndices.push(i);
        }
    }

    let bestBlock = null;

    for (const startIndex of braceIndices) {
        let braceCount = 0;
        let inString = false;
        let escapeNext = false;
        let foundBalanced = false;
        let blockContent = null;

        for (let i = startIndex; i < str.length; i++) {
            const char = str[i];
            if (escapeNext) {
                escapeNext = false;
                continue;
            }
            if (char === '\\') {
                escapeNext = true;
                continue;
            }
            if (char === '"') {
                inString = !inString;
                continue;
            }
            if (!inString) {
                if (char === '{') {
                    braceCount++;
                } else if (char === '}') {
                    braceCount--;
                    if (braceCount === 0) {
                        blockContent = str.slice(startIndex, i + 1);
                        foundBalanced = true;
                        break;
                    }
                }
            }
        }

        if (foundBalanced && blockContent) {
            if (blockContent.includes('"overallTone"') || blockContent.includes('"segments"')) {
                return blockContent;
            }
            if (!bestBlock || blockContent.length > bestBlock.length) {
                bestBlock = blockContent;
            }
        }
    }

    if (bestBlock) return bestBlock;

    const firstBrace = str.indexOf('{');
    if (firstBrace !== -1) {
        return str.slice(firstBrace);
    }

    return null;
}

function cleanAndParseJSON(rawText, fallbackObj = null) {
    if (!rawText) return fallbackObj;
    let cleaned = rawText.trim();

    const jsonBlock = findBalancedJSONObject(cleaned);
    if (jsonBlock) {
        cleaned = jsonBlock;
    } else {
        if (cleaned.startsWith("```json")) {
            cleaned = cleaned.slice(7);
        } else if (cleaned.startsWith("```")) {
            cleaned = cleaned.slice(3);
        }
        if (cleaned.endsWith("```")) {
            cleaned = cleaned.slice(0, -3);
        }
        cleaned = cleaned.trim();
    }

    cleaned = repairJSONString(cleaned);

    try {
        return JSON.parse(cleaned);
    } catch (e) {
        log.warn("[jsonRepair] Phân tích JSON thất bại sau khi sửa đổi, trả về cấu trúc fallback. Lỗi:", e.message);
        if (fallbackObj !== null) {
            return fallbackObj;
        }
        return {
            overallTone: "neutral",
            segments: [{ tone: "neutral", message: rawText }]
        };
    }
}

module.exports = {
    repairJSONString,
    findBalancedJSONObject,
    cleanAndParseJSON
};