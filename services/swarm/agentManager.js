const fs = require('fs-extra');
const path = require('path');
const log = require('../../utils/core/logger.js');

const AGENTS_DIR = path.join(__dirname, '../../data/prompt/agents');
const SKILLS_DIR = path.join(AGENTS_DIR, 'skills');

const SKILL_CANDIDATES = {
    coder: ['codingSkills.md', 'coder.md', 'coderSkills.md'],
    reviewer: ['reviewSkills.md', 'reviewer.md', 'reviewerSkills.md'],
    manager: ['coordinationSkills.md', 'manager.md', 'managerSkills.md']
};

/**
 * Đảm bảo các thư mục đặc vụ, cấu hình mặc định và tài liệu kỹ năng luôn sẵn sàng
 */
async function ensureDefaultAgents() {
    try {
        await fs.ensureDir(AGENTS_DIR);
        await fs.ensureDir(SKILLS_DIR);

        const defaultAgents = {
            manager: {
                name: "Manager Agent",
                role: "Điều phối viên & Trưởng nhóm kỹ thuật",
                systemPrompt: "Bạn là trưởng nhóm điều phối và tổng hợp kỹ thuật. Nhiệm vụ của bạn là phân rã yêu cầu, điều phối các đặc vụ chuyên môn và đúc kết toàn bộ kết quả thành câu trả lời hoàn thiện, chuẩn xác và tối ưu nhất cho người dùng.",
                allowedMcpServers: ["*"]
            },
            reviewer: {
                name: "Reviewer Agent",
                role: "Chuyên gia Đánh giá Mã nguồn & Đảm bảo Chất lượng",
                systemPrompt: "Bạn là chuyên gia đánh giá mã nguồn và kiểm thử phần mềm. Nhiệm vụ của bạn là rà soát các giải pháp kỹ thuật, tìm kiếm lỗ hổng bảo mật, lỗi logic, đánh giá độ phức tạp và đề xuất các phương án cải tiến cụ thể.",
                allowedMcpServers: ["*"]
            }
        };

        for (const [key, data] of Object.entries(defaultAgents)) {
            const filePath = path.join(AGENTS_DIR, `${key}.json`);
            if (!(await fs.pathExists(filePath))) {
                await fs.writeJson(filePath, data, { spaces: 2 });
                log.info(`[AgentManager] Đã tự động khởi tạo tệp cấu hình mặc định: ${key}.json`);
            }
        }

        const defaultSkills = {
            'codingSkills.md': '# BỘ KỸ NĂNG LẬP TRÌNH (CODING SKILLS)\n\n- Tuân thủ quy chuẩn định danh nghiêm ngặt: camelCase cho JS, K&R style.\n- Thiết kế kiến trúc phân tầng, micro-modules (< 250 dòng code).\n- Kiểm soát triệt để các trường hợp biên (null, undefined, mảng rỗng).\n- Tối ưu hóa hiệu năng, chống rò rỉ bộ nhớ và không nuốt ngoại lệ.',
            'reviewSkills.md': '# BỘ KỸ NĂNG ĐÁNH GIÁ (REVIEW SKILLS)\n\n- Rà soát an toàn hệ thống, phòng chống Path Traversal và ReDoS.\n- Đảm bảo tính toàn vẹn của chuỗi turns hội thoại và gọi công cụ (tool_calls).\n- Kiểm tra tính tương thích của API và tính toàn vẹn dữ liệu đĩa.\n- Đề xuất giải pháp sửa tận gốc rễ, cấm monkey-patching hoặc regex chắp vá.',
            'coordinationSkills.md': '# BỘ KỸ NĂNG ĐIỀU PHỐI (COORDINATION SKILLS)\n\n- Phân tích bối cảnh bài toán và xác định bán kính tác động (Impact Radius).\n- Phân công đúng vai trò cho Coder và Reviewer theo kịch bản luồng.\n- Tổng hợp các luận điểm kỹ thuật thành tài liệu mạch lạc, súc tích.\n- Đảm bảo nghiệm thu đạt chuẩn các tiêu chí kỹ thuật đã đề ra.'
        };

        for (const [fileName, content] of Object.entries(defaultSkills)) {
            const filePath = path.join(SKILLS_DIR, fileName);
            if (!(await fs.pathExists(filePath))) {
                await fs.writeFile(filePath, content, 'utf8');
                log.info(`[AgentManager] Đã tự động tạo tài liệu kỹ năng mặc định: ${fileName}`);
            }
        }
    } catch (err) {
        log.alert(`[AgentManager] Lỗi khởi tạo tài nguyên đặc vụ: ${err.message}`);
    }
}

/**
 * Đọc cấu hình JSON của đặc vụ bất đồng bộ
 */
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

/**
 * Đọc cấu hình JSON của đặc vụ đồng bộ
 */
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

/**
 * Nạp prompt hệ thống kèm tài liệu kỹ năng Markdown an toàn (Fail-Safe)
 */
async function getAgentSystemPrompt(agentKey) {
    const agent = await getAgent(agentKey);
    let systemPrompt = agent ? agent.systemPrompt || "" : "";

    const candidateFiles = SKILL_CANDIDATES[agentKey] || [
        `${agentKey}.md`,
        `${agentKey}Skills.md`
    ];

    let loadedSkill = "";
    for (const fileName of candidateFiles) {
        const skillPath = path.join(SKILLS_DIR, fileName);
        try {
            if (await fs.pathExists(skillPath)) {
                loadedSkill = await fs.readFile(skillPath, 'utf8');
                log.info(`[AgentManager] Đã nạp thành công bộ kỹ năng từ '${fileName}' cho đặc vụ '${agentKey}'.`);
                break;
            }
        } catch (readErr) {
            log.warn(`[AgentManager] Không thể đọc tệp kỹ năng '${fileName}' của đặc vụ '${agentKey}': ${readErr.message}`);
        }
    }

    if (loadedSkill) {
        systemPrompt += `\n\n--- AGENT SKILLS & KNOWLEDGE ---\n${loadedSkill}`;
    } else {
        log.warn(`[AgentManager] Không tìm thấy tài liệu kỹ năng cho đặc vụ '${agentKey}', sử dụng chỉ thị mặc định.`);
    }

    return systemPrompt;
}

module.exports = {
    getAgent,
    getAgentSync,
    getAgentSystemPrompt,
    ensureDefaultAgents
};