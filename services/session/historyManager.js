const fileManager = require('../../utils/core/fileMng.js');
const log = require('../../utils/core/logger.js');
const path = require('path');
const fs = require('fs-extra');
const { nanoid } = require('nanoid');

function sanitizeSessionTurns(turns) {
    let filtered = turns.filter(turn => !turn.metadata?.isSwarmInternal);

    const sanitized = [];
    for (let i = 0; i < filtered.length; i++) {
        const turn = filtered[i];
        if (turn.role === 'system' && turn.toolResult) {
            let hasMatchingCall = false;
            for (let j = i - 1; j >= 0; j--) {
                if (filtered[j].role === 'model' && filtered[j].toolCalls) {
                    const match = filtered[j].toolCalls.some(tc => tc.id === turn.toolResult.id || tc.name === turn.toolResult.name);
                    if (match) {
                        hasMatchingCall = true;
                        break;
                    }
                }
            }
            if (!hasMatchingCall) {
                log.warn(`[HistoryManager] Loại bỏ toolResult mồ côi (ID: ${turn.toolResult?.id}) khỏi lịch sử.`);
                continue;
            }
        }
        sanitized.push(turn);
    }

    return { result: sanitized, mutated: sanitized.length !== turns.length };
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

        const historyPath = path.join(__dirname, '../../data/history');
        await fs.ensureDir(historyPath);
        await fs.writeJson(path.join(historyPath, newFilename), newStructure, { spaces: 2 });

        const indexData = await fileManager.getHistoryIndex();
        if (!indexData.root) indexData.root = [];
        if (!indexData.titles) indexData.titles = {};
        
        indexData.root.unshift(newFilename);
        indexData.titles[newFilename] = newTitle;
        await fileManager.saveHistoryIndex(indexData);

        return { success: true, filename: newFilename };
    } catch (error) {
        log.alert(`Error branching session:`, error);
        return { success: false, error: error.message };
    }
}

async function deleteTurn(filename, turnIndex, currentSession = null) {
    log.info(`Deleting turn index ${turnIndex} inside session: ${filename}`);
    try {
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) return { success: false, error: "Turn not found." };

        let startIdx = turnIndex;
        let endIdx = turnIndex;

        if (targetTurn.role === 'model' && !targetTurn.isThought) {
            let idx = turnIndex - 1;
            while (idx >= 0 && sessionData.turns[idx].role === 'model' && sessionData.turns[idx].isThought) {
                startIdx = idx;
                idx--;
            }
        }

        const toolCallIds = new Set((targetTurn.toolCalls || []).map(tc => tc.id).filter(Boolean));
        
        let idx = turnIndex + 1;
        while (idx < sessionData.turns.length) {
            const nextTurn = sessionData.turns[idx];
            if (nextTurn.role === 'system' && nextTurn.toolResult) {
                if (toolCallIds.size === 0 || toolCallIds.has(nextTurn.toolResult.id) || toolCallIds.has(nextTurn.toolResult.name)) {
                    endIdx = idx;
                    idx++;
                    continue;
                }
            }
            break;
        }

        const deleteCount = endIdx - startIdx + 1;
        sessionData.turns.splice(startIdx, deleteCount);

        const { result: sanitizedTurns } = sanitizeSessionTurns(sessionData.turns);
        sessionData.turns = sanitizedTurns;

        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Ghi tệp thất bại.");

        if (currentSession && fileManager.currentSessionHistoryPath() && path.basename(fileManager.currentSessionHistoryPath()) === filename) {
            if (typeof currentSession.getTurns === 'function') {
                const sessionTurns = currentSession.getTurns();
                sessionTurns.splice(0, sessionTurns.length, ...sessionData.turns);
            } else if (Array.isArray(currentSession.turns)) {
                currentSession.turns = [...sessionData.turns];
            }
        }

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

async function createCodingSession(meta = {}) {
    try {
        const sessionId = nanoid(16);
        const today = fileManager.formatDate();
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2, '0')}-${now.getMinutes().toString().padStart(2, '0')}-${now.getSeconds().toString().padStart(2, '0')}`;
        const filename = `${today}_${timeStr}_coding_${sessionId}.json`;

        const title = meta.title || "New Coding Session";
        const sessionStructure = {
            title,
            isCodingSession: true,
            allowedDir: meta.allowedDir || "",
            note: meta.note || "",
            systemPrompt: meta.systemPrompt || "",
            turns: []
        };

        const historyPath = path.join(__dirname, '../../data/history');
        await fs.ensureDir(historyPath);
        await fs.writeJson(path.join(historyPath, filename), sessionStructure, { spaces: 2 });

        const indexData = await fileManager.getHistoryIndex();
        if (!indexData.codingRoot) indexData.codingRoot = [];
        if (!indexData.codingMetadata) indexData.codingMetadata = {};

        indexData.codingRoot.unshift(filename);
        indexData.codingMetadata[filename] = {
            title,
            allowedDir: meta.allowedDir || "",
            note: meta.note || "",
            systemPrompt: meta.systemPrompt || "",
            lastEdited: new Date().toISOString()
        };

        await fileManager.saveHistoryIndex(indexData);
        return { success: true, filename };
    } catch (error) {
        log.alert("Error creating coding session:", error);
        return { success: false, error: error.message };
    }
}

async function updateCodingMetadata({ filename, title, allowedDir, note, systemPrompt }) {
    try {
        const indexData = await fileManager.getHistoryIndex();
        if (!indexData.codingMetadata) indexData.codingMetadata = {};
        if (!indexData.codingMetadata[filename]) indexData.codingMetadata[filename] = {};

        const meta = indexData.codingMetadata[filename];
        if (title !== undefined) meta.title = title;
        if (allowedDir !== undefined) meta.allowedDir = allowedDir;
        if (note !== undefined) meta.note = note;
        if (systemPrompt !== undefined) meta.systemPrompt = systemPrompt;
        meta.lastEdited = new Date().toISOString();

        await fileManager.saveHistoryIndex(indexData);

        const sessionData = await fileManager.readHistorySession(filename);
        if (sessionData) {
            if (title !== undefined) sessionData.title = title;
            if (allowedDir !== undefined) sessionData.allowedDir = allowedDir;
            if (note !== undefined) sessionData.note = note;
            if (systemPrompt !== undefined) sessionData.systemPrompt = systemPrompt;
            await fileManager.writeHistorySession(filename, sessionData);
        }

        return { success: true };
    } catch (error) {
        log.alert("Error updating coding metadata:", error);
        return { success: false, error: error.message };
    }
}

module.exports = {
    sanitizeSessionTurns,
    branchSession,
    deleteTurn,
    editTurn,
    createCodingSession,
    updateCodingMetadata
};
