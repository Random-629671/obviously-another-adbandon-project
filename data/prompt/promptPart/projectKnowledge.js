const fs = require('fs-extra');
const path = require('path');
const fileManager = require('../../../utils/core/fileMng.js');
const log = require('../../../utils/core/logger.js');

let cachedProjectKnowledge = null;
let lastSessionPath = null;

/**
 * Đọc tri thức dự án đồng bộ kèm cache tránh đọc đĩa liên tục
 */
function getProjectKnowledgeSync() {
    try {
        const currentPath = fileManager.currentSessionHistoryPath();
        if (!currentPath) {
            cachedProjectKnowledge = null;
            lastSessionPath = null;
            return null;
        }

        if (currentPath === lastSessionPath && cachedProjectKnowledge !== undefined) {
            return cachedProjectKnowledge;
        }

        const filename = path.basename(currentPath);
        const dataDir = path.dirname(currentPath);
        const indexPath = path.join(dataDir, 'historyIndex.json');

        if (!fs.existsSync(indexPath)) {
            lastSessionPath = currentPath;
            cachedProjectKnowledge = null;
            return null;
        }

        const indexData = fs.readJsonSync(indexPath);
        if (!indexData || !indexData.folders) {
            lastSessionPath = currentPath;
            cachedProjectKnowledge = null;
            return null;
        }

        let currentFolder = null;
        for (const folderName of Object.keys(indexData.folders)) {
            const files = indexData.folders[folderName] || [];
            if (files.includes(filename)) {
                currentFolder = folderName;
                break;
            }
        }

        if (currentFolder && indexData.projectKnowledge && indexData.projectKnowledge[currentFolder]) {
            cachedProjectKnowledge = {
                folderName: currentFolder,
                knowledge: indexData.projectKnowledge[currentFolder]
            };
        } else {
            cachedProjectKnowledge = null;
        }

        lastSessionPath = currentPath;
        return cachedProjectKnowledge;
    } catch (err) {
        log.warn("[projectKnowledge] Lỗi đọc tri thức dự án đồng bộ:", err);
    }
    return null;
}

function clearProjectKnowledgeCache() {
    cachedProjectKnowledge = null;
    lastSessionPath = null;
}

function getProjectKnowledgePrompt(folderName, sessionsData) {
    const sessionsText = sessionsData.map(s => `Session Title: ${s.title}\nContent:\n${s.content}`).join('\n\n---\n\n');
    return `
You are an AI assistant tasked with creating a comprehensive "Project Knowledge" summary for a specific folder/project named "${folderName}".
This folder contains multiple chat sessions. Below are the titles and chat logs of these sessions.

SESSIONS IN FOLDER "${folderName}":
${sessionsText}

Please analyze the context, goals, technical decisions, and current progress of the project described in these chats. Output a JSON object containing the following keys and format:
- "summary": (string) Create a concise but comprehensive summary of the project, including its purpose, main technologies, status, and what has been accomplished.
- "keywords": (array of strings) Identify key technical keywords, frameworks, or project-specific terms (e.g., ["Electron", "MCP Proxy", "Live2D", "Lip-sync"]).

{
    "type": "object",
    "properties": {
        "summary": { "type": "string" },
        "keywords": { "type": "array", "items": { "type": "string" } }
    },
    "required": ["summary", "keywords"]
}

Do NOT include markdown formatting or reasoning. Respond with ONLY the raw JSON object.
`;
}

module.exports = {
    getProjectKnowledgeSync,
    clearProjectKnowledgeCache,
    getProjectKnowledgePrompt
};