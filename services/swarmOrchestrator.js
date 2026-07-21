/**
 * services/swarmOrchestrator.js
 * Quản lý vòng lặp gọi LLM đa đặc vụ (Agent Swarm) dựa trên tệp cấu hình động flow.json.
 * Hỗ trợ hai chế độ Structured Swarm và Unstructured Swarm.
 */

const path = require('path');
const fs = require('fs-extra');
const log = require('../utils/logger.js');
const projectStringHandler = require('../utils/projectStringHandler.js');
const promptGen = require('../data/prompt/promptGen.js');
const agentManager = require('./agentManager.js');
const fileManager = require('../utils/fileMng.js');
const rateLimiter = require('../utils/rateLimiter.js');
const globalState = require('../utils/globalState.js');

async function executeSwarm({
    swarmQuery,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    estimateSessionTokens
}) {
    const runId = `swarm_${Date.now()}`;
    globalState.setStreaming(runId, true);
    
    log.info(`[SwarmOrchestrator] Kích hoạt Agent Swarm cho yêu cầu: "${swarmQuery}" (runId: ${runId})`);
    
    const isSessionActive = () => {
        try {
            const currentPath = fileManager.currentSessionHistoryPath();
            if (!currentPath) return false;
            return path.basename(currentPath) === sessionScope.filename && globalState.isStreaming(runId);
        } catch (e) {
            return false;
        }
    };

    if (!isSessionActive()) {
        log.warn("[SwarmOrchestrator] Swarm aborted because session changed or stream stopped.");
        return;
    }

    // 1. Tải cấu hình luồng từ data/prompt/flow.json
    const flowPath = path.join(__dirname, '../data/prompt/flow.json');
    let flowsData = { flows: {} };
    try {
        if (await fs.pathExists(flowPath)) {
            flowsData = await fs.readJson(flowPath);
        } else {
            // Khởi tạo flow.json mặc định nếu chưa tồn tại
            const defaultFlows = {
                flows: {
                    default: {
                        type: "structured",
                        main_agent: "manager",
                        steps: [
                            { agent: "coder", action: "draft" },
                            { agent: "reviewer", action: "critique" }
                        ]
                    },
                    unstructured: {
                        type: "unstructured",
                        agents: ["coder", "reviewer"],
                        consensus_keyword: "CONSENSUS_REACHED"
                    }
                }
            };
            await fs.ensureDir(path.dirname(flowPath));
            await fs.writeJson(flowPath, defaultFlows, { spaces: 2 });
            flowsData = defaultFlows;
            log.info("[SwarmOrchestrator] Đã tạo tệp cấu hình flows mặc định: flow.json");
        }
    } catch (e) {
        log.warn("[SwarmOrchestrator] Không thể đọc flow.json, sử dụng cấu hình mặc định", e);
    }

    // Phân tích flow từ lệnh gọi: cú pháp `/swarm <flow_name> <yêu cầu>`
    let flowName = "default";
    let swarmQueryCleaned = swarmQuery;

    const firstWord = swarmQuery.split(' ')[0];
    if (flowsData.flows && flowsData.flows[firstWord]) {
        flowName = firstWord;
        swarmQueryCleaned = swarmQuery.slice(firstWord.length).trim();
    }

    const flowConfig = flowsData.flows[flowName] || flowsData.flows["default"];
    log.info(`[SwarmOrchestrator] Thực thi luồng: "${flowName}" (loại: ${flowConfig.type})`);

    const stateManager = require('./stateManager.js');
    const state = stateManager.getState();
    const originalSystemPrompt = state.config.overrideSystemInstruction;

    const turns = sessionScope.getTurns();
    const historyTurns = turns.slice(0, turns.length - 1);

    try {
        if (flowConfig.type === "structured") {
            // Mode Structured: Main Agent và Sub Agents bàn luận theo trình tự tuyến tính
            const steps = flowConfig.steps || [];
            let subAgentResponses = [];

            // Bước trung gian: Chạy qua các sub-agents
            for (let i = 0; i < steps.length; i++) {
                if (!isSessionActive()) return;

                const step = steps[i];
                const agentConfig = await agentManager.getAgent(step.agent);
                const agentPrompt = await agentManager.getAgentSystemPrompt(step.agent);

                // Tạo prompt dựa trên lịch sử thảo luận của các đặc vụ trước
                let promptText = `Bạn là đặc vụ: ${agentConfig.name} (${agentConfig.role}).\nNhiệm vụ của bạn: ${agentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
                if (subAgentResponses.length > 0) {
                    promptText += `Kết quả phân tích từ các đặc vụ trước:\n`;
                    subAgentResponses.forEach(res => {
                        promptText += `- [Đặc vụ ${res.name}]:\n"""\n${res.text}\n"""\n\n`;
                    });
                }
                promptText += `Hãy đưa ra phản hồi chuyên môn chi tiết của bạn để phục vụ bước tiếp theo.`;

                // Cập nhật trạng thái hiển thị UI
                sendChatMessageToUI([{
                    tone: "thinking",
                    message: `🤖 [Swarm Step ${i + 1}/${steps.length}] Đặc vụ ${agentConfig.name} đang xử lý...`,
                    isThought: true
                }], {}, sessionScope);

                // Thực thi gọi LLM an toàn qua RateLimiter
                state.config.overrideSystemInstruction = agentPrompt;
                let subResponse = "";
                const promptTurn = { role: "user", text: promptText };

                await rateLimiter.schedule(() => api.sendMessage([promptTurn], historyTurns, (chunk, isThought) => {
                    if (!isSessionActive()) return;
                    subResponse += chunk;
                    sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
                }));

                subAgentResponses.push({
                    name: agentConfig.name,
                    agentKey: step.agent,
                    text: subResponse
                });

                // Lưu vết lại vào file lịch sử với metadata đặc biệt (isSwarmInternal) để hiển thị UI nhưng lọc bỏ khỏi history LLM sau này
                await sessionScope.addTurn("model", `[Báo cáo từ ${agentConfig.name}]:\n${subResponse}`, true, [], null, null, {
                    isSwarmInternal: true,
                    agentName: agentConfig.name
                });
            }

            // Bước cuối cùng: Main Agent tổng hợp phản hồi và stream ra chat bubble chính
            if (!isSessionActive()) return;

            const mainAgentKey = flowConfig.main_agent || "manager";
            const mainAgentConfig = await agentManager.getAgent(mainAgentKey);
            const mainAgentPrompt = await agentManager.getAgentSystemPrompt(mainAgentKey);

            let finalPrompt = `Bạn là đặc vụ quản lý chính: ${mainAgentConfig.name}.\nNhiệm vụ của bạn: ${mainAgentConfig.systemPrompt}\n\nYêu cầu ban đầu của người dùng: "${swarmQueryCleaned}"\n\n`;
            subAgentResponses.forEach(res => {
                finalPrompt += `Bản báo cáo từ đặc vụ ${res.name}:\n"""\n${res.text}\n"""\n\n`;
            });
            finalPrompt += `Hãy tổng hợp tất cả thông tin, sửa chữa các lỗi logic đã chỉ ra, hoàn thiện giải pháp sạch đẹp và đưa ra phản hồi xuất sắc nhất cho người dùng.`;

            sendChatMessageToUI([{
                tone: "thinking",
                message: `🤖 [Swarm Consolidate] ${mainAgentConfig.name} đang hoàn thiện giải pháp...`,
                isThought: true
            }], {}, sessionScope);

            state.config.overrideSystemInstruction = mainAgentPrompt;
            let consolidatorResponse = "";
            const finalPromptTurn = { role: "user", text: finalPrompt };

            await rateLimiter.schedule(() => api.sendMessage([finalPromptTurn], historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return;
                consolidatorResponse += chunk;
                sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
            }));

            if (!isSessionActive()) return;
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);

            // Gộp tất cả báo cáo trung gian vào đầu khối <think> của model turn chính thức để lưu trữ
            let finalTurnText = "";
            let accumulatedThoughts = subAgentResponses.map(s => `=== BÁO CÁO TỪ ${s.name} ===\n${s.text}`).join('\n\n');
            if (accumulatedThoughts.trim()) {
                finalTurnText += `<think>\n${accumulatedThoughts.trim()}\n</think>\n\n`;
            }
            finalTurnText += consolidatorResponse.trim();

            await sessionScope.addTurn("model", finalTurnText, false);

        } else if (flowConfig.type === "unstructured") {
            // Mode Unstructured: Các agent độc lập thảo luận xoay vòng trong RAM cho đến khi đạt đồng thuận (Consensus)
            const agents = flowConfig.agents || [];
            let discussionHistory = [
                { role: "user", text: swarmQueryCleaned, agentName: "User", agentKey: "user" }
            ];

            let round = 0;
            const maxRounds = 4;
            let consensusReached = false;
            const consensusKeyword = flowConfig.consensus_keyword || "CONSENSUS_REACHED";

            while (!consensusReached && round < maxRounds) {
                log.info(`[SwarmOrchestrator] Bắt đầu thảo luận tự do vòng ${round + 1}`);
                for (const agentKey of agents) {
                    if (consensusReached || !isSessionActive()) break;

                    const agentConfig = await agentManager.getAgent(agentKey);
                    const agentPrompt = await agentManager.getAgentSystemPrompt(agentKey);

                    // Xây dựng bối cảnh cho agent này đảm bảo quy tắc xoay vòng (Role Alternation):
                    // Với Agent X, tất cả tin nhắn của các Agent khác được gán là "user", tin nhắn của chính nó là "model"
                    let promptTurns = [];
                    discussionHistory.forEach(turn => {
                        if (turn.agentKey === agentKey) {
                            promptTurns.push({ role: "model", text: turn.text });
                        } else {
                            promptTurns.push({ role: "user", text: `[${turn.agentName}]: ${turn.text}` });
                        }
                    });

                    // Đảm bảo turn cuối là "user" để LLM tiếp tục trả lời
                    if (promptTurns.length > 0 && promptTurns[promptTurns.length - 1].role === "model") {
                        promptTurns.push({ role: "user", text: "Hãy tiếp tục đưa ra nhận định của bạn." });
                    }

                    state.config.overrideSystemInstruction = agentPrompt + 
                        `\n\nBạn đang thảo luận tự do với các đặc vụ khác. Khi cả nhóm đã thống nhất và đạt được giải pháp kỹ thuật cuối cùng tối ưu, hãy viết chữ '${consensusKeyword}' ở cuối tin nhắn của bạn để báo hiệu kết thúc cuộc thảo luận.`;

                    sendChatMessageToUI([{
                        tone: "thinking",
                        message: `💬 [Discussion Vòng ${round + 1}] Đặc vụ ${agentConfig.name} đang phân tích...`,
                        isThought: true
                    }], {}, sessionScope);

                    let agentResponse = "";
                    await rateLimiter.schedule(() => api.sendMessage(promptTurns, [], (chunk, isThought) => {
                        if (!isSessionActive()) return;
                        agentResponse += chunk;
                        sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
                    }));

                    // Đưa vào lịch sử thảo luận xoay vòng
                    discussionHistory.push({
                        role: "model",
                        text: agentResponse,
                        agentName: agentConfig.name,
                        agentKey: agentKey
                    });

                    // Lưu lịch sử vật lý để hiển thị UI
                    await sessionScope.addTurn("model", `[Đặc vụ ${agentConfig.name} thảo luận]:\n${agentResponse}`, true, [], null, null, {
                        isSwarmInternal: true,
                        agentName: agentConfig.name
                    });

                    if (agentResponse.includes(consensusKeyword)) {
                        log.info(`[SwarmOrchestrator] Cuộc thảo luận đạt được sự đồng thuận từ đặc vụ ${agentConfig.name}!`);
                        consensusReached = true;
                    }
                }
                round++;
            }

            // Gom toàn bộ phản hồi của cuộc thảo luận làm một user turn duy nhất gửi cho companion model
            if (!isSessionActive()) return;

            let consolidatedReport = `--- BÁO CÁO THẢO LUẬN NHÓM ĐẶC VỤ ---\n\n`;
            discussionHistory.slice(1).forEach(turn => {
                const cleanText = turn.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
                consolidatedReport += `[${turn.agentName}]:\n${cleanText}\n\n`;
            });
            consolidatedReport += `------------------------------------\nHãy dựa trên báo cáo thảo luận của nhóm đặc vụ trên để đưa ra câu trả lời hoàn thiện cuối cùng cho người dùng.`;

            // Khôi phục bối cảnh persona chính của Companion để trả lời người dùng
            state.config.overrideSystemInstruction = originalSystemPrompt;

            sendChatMessageToUI([{
                tone: "thinking",
                message: `🤖 [Swarm Consolidate] Alex đang tổng kết cuộc thảo luận nhóm đặc vụ...`,
                isThought: true
            }], {}, sessionScope);

            let finalResponse = "";
            const userConsolidatedTurn = { role: "user", text: consolidatedReport };

            await rateLimiter.schedule(() => api.sendMessage([userConsolidatedTurn], historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return;
                finalResponse += chunk;
                sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
            }));

            if (!isSessionActive()) return;
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);

            // Lưu model turn chính thức vào session
            let finalTurnText = `<think>\n${consolidatedReport}\n</think>\n\n` + finalResponse;
            await sessionScope.addTurn("model", finalTurnText, false);
        }

        const totalTokens = estimateSessionTokens(sessionScope.getTurns());
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], { totalTokens }, sessionScope);

    } catch (error) {
        log.alert("[SwarmOrchestrator] Thất bại khi thực thi Agent Swarm loop", error);
        const errorMsg = projectStringHandler.getString('swarmError', error.message);
        sendChatMessageToUI([{ tone: "serious", message: errorMsg }], {}, sessionScope);
        if (isSessionActive()) {
            await sessionScope.addTurn("model", errorMsg, false);
        }
    } finally {
        state.config.overrideSystemInstruction = originalSystemPrompt;
        globalState.clearStreaming(runId);
    }
}

module.exports = {
    executeSwarm
};
