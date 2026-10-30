const projectStringHandler = require('../../../utils/config/projectStringHandler.js');

function getSwarmStepPrompt(agentConfig, swarmQueryCleaned, subAgentResponses = []) {
    let promptText = `Bạn là đặc vụ: ${agentConfig.name} (${agentConfig.role || 'Chuyên gia'}).\nNhiệm vụ của bạn: ${agentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
    if (subAgentResponses.length > 0) {
        promptText += `Kết quả phân tích từ các đặc vụ trước:\n`;
        subAgentResponses.forEach(res => {
            promptText += `- [Đặc vụ ${res.name}]:\n"""\n${res.text}\n"""\n\n`;
        });
    }
    promptText += `Hãy đưa ra phản hồi chuyên môn chi tiết của bạn để phục vụ bước tiếp theo.`;
    return promptText;
}

function getSwarmConsolidatorReportPrompt(mainAgentConfig, swarmQueryCleaned, subAgentResponses = []) {
    let finalPrompt = `Bạn là đặc vụ quản lý chính: ${mainAgentConfig.name}.\nNhiệm vụ của bạn: ${mainAgentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
    subAgentResponses.forEach(res => {
        finalPrompt += `Bản báo cáo từ đặc vụ ${res.name}:\n"""\n${res.text}\n"""\n\n`;
    });
    finalPrompt += `Hãy tổng hợp tất cả thông tin, sửa chữa các lỗi logic đã chỉ ra, hoàn thiện giải pháp sạch đẹp và thực thi các chỉnh sửa cần thiết (qua công cụ nếu có) để đưa ra phản hồi xuất sắc nhất cho người dùng.`;
    return finalPrompt;
}

function getSwarmCoderPrompt(coderAgent, swarmQuery) {
    const roleDesc = projectStringHandler.getString('swarmCoderRole');
    const instruction = projectStringHandler.getString('swarmCoderInstructions');

    return `Bạn là đặc vụ chuyên trách: ${coderAgent.name} (${roleDesc}).
Chỉ dẫn hoạt động của bạn: ${coderAgent.systemPrompt}

Yêu cầu thực thi của người dùng: "${swarmQuery}"

${instruction}`;
}

function getSwarmReviewerPrompt(reviewerAgent, swarmQuery, coderDraft) {
    const roleDesc = projectStringHandler.getString('swarmReviewerRole');
    const instruction = projectStringHandler.getString('swarmReviewerInstructions');

    return `Bạn là đặc vụ chuyên trách phản biện: ${reviewerAgent.name} (${roleDesc}).
Chỉ dẫn hoạt động của bạn: ${reviewerAgent.systemPrompt}

Yêu cầu ban đầu của người dùng: "${swarmQuery}"

Bản thảo giải pháp từ đặc vụ Lập trình viên (Coder Agent):
"""
${coderDraft}
"""

${instruction}`;
}

function getSwarmConsolidatorPrompt(managerAgent, swarmQuery, coderDraft, reviewerCritique) {
    const instruction = projectStringHandler.getString('swarmConsolidatorInstructions');

    return `Bạn là ${managerAgent.name}.
Chỉ dẫn hoạt động của bạn: ${managerAgent.systemPrompt}

Yêu cầu ban đầu của người dùng: "${swarmQuery}"

Bản phác thảo từ Coder Agent:
"""
${coderDraft}
"""

Ý kiến phản biện từ Reviewer Agent:
"""
${reviewerCritique}
"""

${instruction}`;
}

module.exports = {
    getSwarmStepPrompt,
    getSwarmConsolidatorReportPrompt,
    getSwarmCoderPrompt,
    getSwarmReviewerPrompt,
    getSwarmConsolidatorPrompt
};