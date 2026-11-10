const fileManager = require('../../utils/core/fileMng.js');
const log = require('../../utils/core/logger.js');
const path = require('path');
const { nanoid } = require('nanoid');

function sanitizeSessionTurns(turns) {
    const sanitized = [];
    for (let i = 0; i < turns.length; i++) {
        const turn = turns[i];
        if (turn.role === 'system' && turn.toolResult) {
            let hasMatchingCall = false;
            for (let j = i - 1; j >= 0; j--) {
                if (turns[j].role === 'model' && turns[j].toolCalls) {
                    const match = turns[j].toolCalls.some(tc => tc.id === turn.toolResult.id || tc.name === turn.toolResult.name);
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

async function reconcileHistoryIndex() {
    try {
        const indexData = await fileManager.getHistoryIndex();
        if (!indexData) return null;

        let mutated = false;

        let existingFilesSet = null;
        if (typeof fileManager.getHistorySessions === 'function') {
            try {
                const sessionFiles = await fileManager.getHistorySessions();
                if (Array.isArray(sessionFiles)) {
                    existingFilesSet = new Set(sessionFiles.map(f => path.basename(f)));
                }
            } catch (e) {
                log.warn("[HistoryManager] Không thể lấy danh sách sessions từ getHistorySessions:", e);
            }
        }

        const checkFileExists = async (fname) => {
            if (existingFilesSet) {
                return existingFilesSet.has(path.basename(fname));
            }
            try {
                const data = await fileManager.readHistorySession(fname);
                return Boolean(data);
            } catch {
                return false;
            }
        };

        // 1. Đối soát codingRoot
        if (Array.isArray(indexData.codingRoot)) {
            const validCodingRoot = [];
            for (const file of indexData.codingRoot) {
                const exists = await checkFileExists(file);
                if (exists) {
                    validCodingRoot.push(file);
                } else {
                    log.warn(`[HistoryManager] Loại bỏ coding session ma khỏi index: ${file}`);
                    mutated = true;
                    if (indexData.codingMetadata && indexData.codingMetadata[file]) {
                        delete indexData.codingMetadata[file];
                    }
                }
            }
            indexData.codingRoot = validCodingRoot;
        }

        // 2. Dọn codingMetadata mồ côi
        if (indexData.codingMetadata) {
            for (const file of Object.keys(indexData.codingMetadata)) {
                if (Array.isArray(indexData.codingRoot) && !indexData.codingRoot.includes(file)) {
                    delete indexData.codingMetadata[file];
                    mutated = true;
                }
            }
        }

        // 3. Đối soát root (chat session thường)
        if (Array.isArray(indexData.root)) {
            const validRoot = [];
            for (const file of indexData.root) {
                const exists = await checkFileExists(file);
                if (exists) {
                    validRoot.push(file);
                } else {
                    log.warn(`[HistoryManager] Loại bỏ chat session ma khỏi index: ${file}`);
                    mutated = true;
                    if (indexData.titles && indexData.titles[file]) {
                        delete indexData.titles[file];
                    }
                }
            }
            indexData.root = validRoot;
        }

        // 4. Đối soát mảng sessions (nếu có)
        if (Array.isArray(indexData.sessions)) {
            const validSessions = [];
            for (const item of indexData.sessions) {
                const fname = typeof item === 'string' ? item : item?.filename;
                if (!fname) continue;
                const exists = await checkFileExists(fname);
                if (exists) {
                    validSessions.push(item);
                } else {
                    log.warn(`[HistoryManager] Loại bỏ mục ma trong sessions index: ${fname}`);
                    mutated = true;
                }
            }
            indexData.sessions = validSessions;
        }

        if (mutated) {
            await fileManager.saveHistoryIndex(indexData);
            log.info("[HistoryManager] Đã làm sạch và lưu lại historyIndex thành công.");
        }

        return indexData;
    } catch (error) {
        log.alert("[HistoryManager] Lỗi khi đối soát historyIndex:", error);
        return fileManager.getHistoryIndex();
    }
}

async function branchSession(filename, turnIndex) {
    log.info(`Branching session: ${filename} up to turn index ${turnIndex}`);
    try {
        const originalData = await fileManager.readHistorySession(filename);
        if (!originalData || !originalData.turns) return { success: false, error: "Session data not found." };

        if (turnIndex < 0 || !originalData.turns[turnIndex]) {
            log.warn(`[HistoryManager] Turn index ${turnIndex} out of bounds for branch in session: ${filename}`);
            return { success: false, error: `Turn index ${turnIndex} does not exist.` };
        }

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

        const writeRes = await fileManager.writeHistorySession(newFilename, newStructure);
        if (!writeRes.success) throw new Error(writeRes.error || "Ghi tệp phân nhánh thất bại.");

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
        if (currentSession && typeof currentSession.flushImmediately === 'function') {
            await currentSession.flushImmediately();
        }

        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        const targetTurn = sessionData.turns[turnIndex];
        if (!targetTurn) {
            log.warn(`[HistoryManager] Turn index ${turnIndex} not found for deletion in session: ${filename}`);
            return { success: false, error: `Turn index ${turnIndex} not found.` };
        }

        let startIdx = turnIndex;
        let endIdx = turnIndex;

        if (targetTurn.role === 'user') {
            while (endIdx < sessionData.turns.length - 1 && sessionData.turns[endIdx + 1].role !== 'user') {
                endIdx++;
            }
        } else {
            while (startIdx > 0 && sessionData.turns[startIdx - 1].role !== 'user') {
                startIdx--;
            }
            while (endIdx < sessionData.turns.length - 1 && sessionData.turns[endIdx + 1].role !== 'user') {
                endIdx++;
            }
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
        if (currentSession && typeof currentSession.flushImmediately === 'function') {
            await currentSession.flushImmediately();
        }

        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData || !sessionData.turns) return { success: false, error: "Session data not found." };

        if (!sessionData.turns[turnIndex]) {
            log.warn(`[HistoryManager] Turn index ${turnIndex} does not exist in session: ${filename} (total turns: ${sessionData.turns.length})`);
            return { success: false, error: `Turn index ${turnIndex} does not exist in session.` };
        }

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

async function updateSessionSystemInstruction(filename, systemInstruction, currentSession = null) {
    log.info(`Updating system instruction for session: ${filename}`);
    try {
        if (currentSession && typeof currentSession.flushImmediately === 'function') {
            await currentSession.flushImmediately();
        }

        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData) return { success: false, error: "Session data not found." };

        sessionData.systemInstruction = systemInstruction || "";
        const res = await fileManager.writeHistorySession(filename, sessionData);
        if (!res.success) throw new Error(res.error || "Lưu system instruction thất bại.");

        if (currentSession && typeof currentSession.setSystemInstruction === 'function') {
            currentSession.systemInstruction = systemInstruction || "";
        }

        return { success: true, systemInstruction: sessionData.systemInstruction };
    } catch (error) {
        log.alert(`Error updating session system instruction:`, error);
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
            systemInstruction: meta.systemPrompt || "",
            turns: []
        };

        const writeRes = await fileManager.writeHistorySession(filename, sessionStructure);
        if (!writeRes.success) throw new Error(writeRes.error || "Ghi tệp Coding session thất bại.");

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
        if (!filename) {
            return { success: false, error: "Tên tệp không hợp lệ." };
        }

        // Kiểm tra tồn tại vật lý trước khi cập nhật
        const sessionData = await fileManager.readHistorySession(filename);
        if (!sessionData) {
            log.warn(`[HistoryManager] Bỏ qua updateCodingMetadata vì tệp không tồn tại: ${filename}`);
            return { success: false, error: `Phiên '${filename}' không tồn tại trên đĩa.` };
        }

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

        if (title !== undefined) sessionData.title = title;
        if (allowedDir !== undefined) sessionData.allowedDir = allowedDir;
        if (note !== undefined) sessionData.note = note;
        if (systemPrompt !== undefined) {
            sessionData.systemPrompt = systemPrompt;
            sessionData.systemInstruction = systemPrompt;
        }
        await fileManager.writeHistorySession(filename, sessionData);

        return { success: true };
    } catch (error) {
        log.alert("Error updating coding metadata:", error);
        return { success: false, error: error.message };
    }
}

module.exports = {
    sanitizeSessionTurns,
    reconcileHistoryIndex,
    branchSession,
    deleteTurn,
    editTurn,
    updateSessionSystemInstruction,
    createCodingSession,
    updateCodingMetadata
};