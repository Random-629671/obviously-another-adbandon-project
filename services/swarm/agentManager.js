const fs = require('fs-extra');
const path = require('path');
const log = require('../../utils/core/logger.js');

const AGENTS_DIR = path.join(__dirname, '../../data/prompt/agents');
const SKILLS_DIR = path.join(AGENTS_DIR, 'skills');

async function ensureDefaultAgents() {
    try {
        await fs.ensureDir(AGENTS_DIR);
        await fs.ensureDir(SKILLS_DIR);
    } catch (err) {
        log.alert(`[AgentManager] Lỗi khởi tạo thư mục đặc vụ: ${err.message}`);
    }
}

async function getAgent(agentKey) {
    await ensureDefaultAgents();
    const agentPath = path.join(AGENTS_DIR, `${agentKey}.json`);
    if (await fs.pathExists(agentPath)) {
        try {
            return await fs.readJson(agentPath);
        } catch (e) {
            log.warn(`[AgentManager] Không thể đọc cấu hình của '${agentKey}': ${e.message}`);
        }
    }
    return DEFAULT_AGENTS[agentKey];
}

function getAgentSync(agentKey) {
    const agentPath = path.join(AGENTS_DIR, `${agentKey}.json`);
    if (fs.existsSync(agentPath)) {
        try {
            return fs.readJsonSync(agentPath);
        } catch (e) {}
    }
    return null;
}

async function getAgentSystemPrompt(agentKey) {
    const agent = await getAgent(agentKey);
    let systemPrompt = agent ? agent.systemPrompt || "" : "";
    
    try {
        const skillPath = path.join(SKILLS_DIR, `${agentKey}.md`);
        if (await fs.pathExists(skillPath)) {
            const skillContent = await fs.readFile(skillPath, 'utf8');
            systemPrompt += `\n\n--- AGENT SKILLS & KNOWLEDGE ---\n${skillContent}`;
            log.info(`[AgentManager] Đã nạp thành công bộ kỹ năng (skill) từ file Markdown cho đặc vụ '${agentKey}'.`);
        }
    } catch (err) {
        log.warn(`[AgentManager] Không thể nạp file skill của đặc vụ '${agentKey}': ${err.message}`);
    }
    return systemPrompt;
}

module.exports = {
    getAgent,
    getAgentSync,
    getAgentSystemPrompt,
    ensureDefaultAgents
};