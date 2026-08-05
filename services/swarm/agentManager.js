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
        throw err;
    }
}

async function getAgent(agentKey) {
    await ensureDefaultAgents();
    const agentPath = path.join(AGENTS_DIR, `${agentKey}.json`);
    if (await fs.pathExists(agentPath)) {
        try {
            const agentData = await fs.readJson(agentPath);
            if (!agentData || !agentData.name) {
                throw new Error(`Mẫu cấu hình đặc vụ '${agentKey}' thiếu thuộc tính bắt buộc 'name'.`);
            }
            return agentData;
        } catch (e) {
            log.alert(`[AgentManager] Không thể đọc hoặc parse JSON của đặc vụ '${agentKey}': ${e.message}`);
            throw e;
        }
    }
    throw new Error(`[AgentManager] Không tìm thấy tệp cấu hình của đặc vụ tại đường dẫn: ${agentPath}`);
}

function getAgentSync(agentKey) {
    const agentPath = path.join(AGENTS_DIR, `${agentKey}.json`);
    if (fs.existsSync(agentPath)) {
        try {
            const agentData = fs.readJsonSync(agentPath);
            if (!agentData || !agentData.name) {
                throw new Error(`Mẫu cấu hình đặc vụ Sync '${agentKey}' thiếu thuộc tính bắt buộc 'name'.`);
            }
            return agentData;
        } catch (e) {
            log.alert(`[AgentManager] Không thể đọc hoặc parse JSON đồng bộ của đặc vụ '${agentKey}': ${e.message}`);
            throw e;
        }
    }
    throw new Error(`[AgentManager] Không tìm thấy tệp cấu hình của đặc vụ (Sync) tại đường dẫn: ${agentPath}`);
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
        log.alert(`[AgentManager] Không thể nạp file skill của đặc vụ '${agentKey}': ${err.message}`);
        throw err;
    }
    return systemPrompt;
}

module.exports = {
    getAgent,
    getAgentSync,
    getAgentSystemPrompt,
    ensureDefaultAgents
};