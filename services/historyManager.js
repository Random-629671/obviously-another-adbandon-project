/**
 * services/historyManager.js
 * Quản lý và xử lý thay đổi lịch sử phiên trò chuyện
 */

const fileManager = require('../utils/fileMng.js');
const log = require('../utils/logger.js');
const path = require('path');
const fs = require('fs-extra');
const { nanoid } = require('nanoid');

function sanitizeSessionTurns(turns) {
    // 1. Loại bỏ các lượt chat Swarm nội bộ trong RAM/file
    let filtered = turns.filter(turn => !turn.metadata?.isSwarmInternal);

    // 2. Không tự ý chèn các lượt giả [Removed] gây ô nhiễm dữ liệu lưu trữ vật lý.
    // Tầng Provider API (gemini.js & baseProvider.js) chịu trách nhiệm gộp turns liên tiếp an toàn.
    return { result: filtered, mutated: false };
}

async function branchSession(filename, turnIndex) {
    log.info(`Branching session: ${filename} up to turn index ${turnIndex}`);
    try {
        const originalData = await fileManager.readHistorySession(filename);
        if (!originalData || !originalData.turns) return { success: false, error: "Session data not found." };

        let branchedTurns = originalData.turns.slice(0, turnIndex + 1);

        const { result: sanitizedTurns } = sanitizeSessionTurns(branchedTurns);

        const newSessionId = nanoid(16);
        const today = fileManager.formatDate();
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2, '0')}-${now.getMinutes().toString().padStart(2, '0')}-${now.getSeconds().toString().padStart(2, '0')}`;
        const newFilename = `${today}_${timeStr}_${newSessionId}.json`;

        const originalTitle = originalData.title || "New Conversation";
        const newTitle = `Branch of ${originalTitle}`;

        const newStructure = {
            title: newTitle,
            modelParam: originalData.modelParam || {},
            systemInstruction: originalData.systemInstruction || "",
            turns: sanitizedTurns
        };

        const historyPath = path.join(__dirname, '../data/history');
        await fs.ensureDir(historyPath);
        await fs.writeJson(path.join(historyPath, newFilename), newStructure, { spaces: 2 });

        const indexData = await fileManager.getHistoryIndex();
        indexData.root.unshift(newFilename);
        indexData.titles[newFilename] = newTitle;
        await fileManager.saveHistoryIndex(indexData);

        return { success: true, filename: newFilename };
    } catch (error) {
        log.alert(`Error branching session:`, error);
        return { success: false, error: error.message };
    }
}

async function deleteTurn(filename, turnIndex) {
    log.info(`Deleting turn index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) return { success: false, error: "Turn not found." };

        if (targetTurn.role === 'model' && !targetTurn.isThought) {
            let deleteCount = 1;
            let idx = turnIndex - 1;
            while (idx >= 0 && sessionData.turns[idx].role === 'model' && sessionData.turns[idx].isThought) {
                deleteCount++;
                idx--;
            }
            sessionData.turns.splice(idx + 1, deleteCount);
        } else {
            sessionData.turns.splice(turnIndex, 1);
        }

        const { result: sanitizedTurns } = sanitizeSessionTurns(sessionData.turns);
        sessionData.turns = sanitizedTurns;

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Ghi tệp thất bại.");

        return { success: true };
    } catch (error) {
        log.alert(`Error deleting turn:`, error);
        return { success: false, error: error.message };
    }
}

async function editTurn(filename, turnIndex, newText, currentSession = null) {
    log.info(`Editing turn index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        sessionData.turns[turnIndex].text = newText;

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Lưu chỉnh sửa thất bại.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            let currentTurns = null;
            if (typeof currentSession.getTurns === 'function') {
                currentTurns = currentSession.getTurns();
            } else if (Array.isArray(currentSession.turns)) {
                currentTurns = currentSession.turns;
            }

            if (currentTurns && currentTurns[turnIndex]) {
                currentTurns[turnIndex].text = newText;
            }
        }

        return { success: true };
    } catch (error) {
        log.alert(`Error editing turn:`, error);
        return { success: false, error: error.message };
    }
}

module.exports = {
    sanitizeSessionTurns,
    branchSession,
    deleteTurn,
    editTurn
};
