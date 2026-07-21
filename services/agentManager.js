/**
 * services/agentManager.js
 * Quản lý cấu hình Persona và nạp động Đa Đặc vụ (Agent Swarm)
 */

const fs = require('fs-extra');
const path = require('path');
const log = require('../utils/logger.js');

const AGENTS_DIR = path.join(__dirname, '../data/prompt/agents');
const SKILLS_DIR = path.join(AGENTS_DIR, 'skills');

const DEFAULT_AGENTS = {
    coder: {
        name: "Alex Coder",
        role: "Chuyên gia Phát triển Phần mềm",
        systemPrompt: "Bạn là một kiến trúc sư phần mềm và lập trình viên xuất sắc. Nhiệm vụ của bạn là đưa ra giải pháp kỹ thuật tối ưu, viết mã nguồn sạch (clean code), chuẩn mực, xử lý tốt các trường hợp biên và có tài liệu chú thích rõ ràng."
    },
    reviewer: {
        name: "Alex Reviewer",
        role: "Chuyên gia Đánh giá Mã nguồn & QA",
        systemPrompt: "Bạn là một kiểm thử viên và chuyên gia đánh giá bảo mật phần mềm khắt khe. Nhiệm vụ của bạn là soi lỗi, phân tích bảo mật, tìm kiếm lỗ hổng hiệu năng, các trường hợp biên chưa được xử lý của bản thiết kế/mã nguồn được cung cấp, sau đó đưa ra phản biện và đề xuất sửa đổi cụ thể. Hãy phản biện một cách mang tính xây dựng nhưng cực kỳ sắc sảo."
    },
    manager: {
        name: "Alex Manager",
        role: "Quản lí chính",
        systemPrompt: "Bạn là người đồng hành chính của người dùng. Nhiệm vụ của bạn là tổng hợp toàn bộ phiên thảo luận của nhóm đặc vụ Swarm để đưa ra giải pháp hoàn thiện nhất cho họ."
    }
};

async function ensureDefaultAgents() {
    try {
        await fs.ensureDir(AGENTS_DIR);
        await fs.ensureDir(SKILLS_DIR);
        for (const [key, defaultAgent] of Object.entries(DEFAULT_AGENTS)) {
            const agentPath = path.join(AGENTS_DIR, `${key}.json`);
            if (!(await fs.pathExists(agentPath))) {
                await fs.writeJson(agentPath, defaultAgent, { spaces: 2 });
                log.info(`[AgentManager] Đã tạo tệp cấu hình mặc định cho đặc vụ: '${key}'`);
            }
        }
    } catch (err) {
        log.warn(`[AgentManager] Lỗi khởi tạo thư mục đặc vụ mặc định: ${err.message}`);
    }
}

async function getAgent(agentKey) {
    await ensureDefaultAgents();
    const agentPath = path.join(AGENTS_DIR, `${agentKey}.json`);
    if (await fs.pathExists(agentPath)) {
        try {
            return await fs.readJson(agentPath);
        } catch (e) {
            log.warn(`[AgentManager] Không thể đọc cấu hình của '${agentKey}', chuyển sang nạp cấu hình mặc định: ${e.message}`);
        }
    }
    return DEFAULT_AGENTS[agentKey];
}

async function getAgentSystemPrompt(agentKey) {
    const agent = await getAgent(agentKey);
    let systemPrompt = agent.systemPrompt || "";
    
    // Thử nạp skill từ file markdown độc lập (nếu tồn tại trong data/prompt/agents/skills/<agentKey>.md)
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
    getAgentSystemPrompt,
    ensureDefaultAgents
};
