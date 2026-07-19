/**
 * services/swarmOrchestrator.js
 * Quản lý vòng lặp gọi LLM đa đặc vụ (Agent Swarm) cho các tác vụ lập trình/kiểm thử phức tạp.
 */

const path = require('path');
const log = require('../utils/logger.js');
const projectStringHandler = require('../utils/projectStringHandler.js');
const promptGen = require('../data/prompt/promptGen.js');
const agentManager = require('./agentManager.js');
const fileManager = require('../utils/fileMng.js');

async function executeSwarm({
    swarmQuery,
    sessionScope,
    api,
    chatMode,
    sendChatMessageToUI,
    estimateSessionTokens
}) {
    log.info(`[SwarmOrchestrator] Kích hoạt Agent Swarm cho yêu cầu: "${swarmQuery}"`);
    
    // Kiểm tra tính hoạt động của session để ngăn chặn ghost calls / rò rỉ khi người dùng chuyển tab nhanh
    const isSessionActive = () => {
        try {
            const currentPath = fileManager.currentSessionHistoryPath();
            if (!currentPath) return false;
            return path.basename(currentPath) === sessionScope.filename;
        } catch (e) {
            return false;
        }
    };

    if (!isSessionActive()) {
        log.warn("[SwarmOrchestrator] Swarm aborted before startup because session has changed.");
        return;
    }

    // Tải thông tin các Agent chuyên trách từ RAM State
    const coderAgent = await agentManager.getAgent('coder');
    const reviewerAgent = await agentManager.getAgent('reviewer');
    const managerAgent = await agentManager.getAgent('manager');

    // Tạo các Prompt động từ bộ tạo Prompt tập trung promptGen.js
    const coderPrompt = promptGen.getSwarmCoderPrompt(coderAgent, swarmQuery);
    const getReviewerPrompt = (query, coderDraft) => promptGen.getSwarmReviewerPrompt(reviewerAgent, query, coderDraft);
    const getConsolidatorPrompt = (query, coderDraft, reviewerCritique) => promptGen.getSwarmConsolidatorPrompt(managerAgent, query, coderDraft, reviewerCritique);

    const turns = sessionScope.getTurns();
    const historyTurns = turns.slice(0, turns.length - 1);

    let accumulatedThoughts = "";
    let coderResponse = "";
    let reviewerResponse = "";
    let consolidatorResponse = "";

    try {
        if (chatMode === "normal") {
            // Bước 1: Khởi động dòng suy nghĩ của Coder Agent
            if (!isSessionActive()) return;

            sendChatMessageToUI([{ tone: "neutral", message: "...", isChunk: true, isDone: false }], {}, sessionScope);

            const startingMessage = projectStringHandler.getString('swarm_status_starting', swarmQuery, coderAgent.name);
            sendChatMessageToUI([{
                tone: "thinking",
                message: startingMessage,
                isChunk: true,
                isDone: false,
                isThought: true
            }], {}, sessionScope);

            accumulatedThoughts += startingMessage;

            const coderPromptTurn = { role: "user", text: coderPrompt };
            await api.sendMessage([coderPromptTurn], historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return; // Early stream abort if user switches tab during execution
                coderResponse += chunk;
                accumulatedThoughts += chunk;
                sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
            });

            // Bước 2: Chuyển giao dữ liệu sang Reviewer Agent phản biện
            if (!isSessionActive()) {
                log.warn("[SwarmOrchestrator] Swarm aborted before Step 2 (Reviewer) because session changed.");
                return;
            }

            const reviewerMessage = projectStringHandler.getString('swarm_status_reviewer_step', reviewerAgent.name);
            sendChatMessageToUI([{
                tone: "thinking",
                message: reviewerMessage,
                isChunk: true,
                isDone: false,
                isThought: true
            }], {}, sessionScope);

            accumulatedThoughts += reviewerMessage;

            const reviewerPromptMsg = getReviewerPrompt(swarmQuery, coderResponse);
            await api.sendMessage([reviewerPromptMsg], historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return; // Early stream abort
                reviewerResponse += chunk;
                accumulatedThoughts += chunk;
                sendChatMessageToUI([{ tone: "thinking", message: chunk, isChunk: true, isDone: false, isThought: true }], {}, sessionScope);
            });

            // Bước 3: Alex tổng hợp phản hồi cuối cùng và stream trực tiếp ra giao diện chính
            if (!isSessionActive()) {
                log.warn("[SwarmOrchestrator] Swarm aborted before Step 3 (Consolidator) because session changed.");
                return;
            }

            const consolidatorMessage = projectStringHandler.getString('swarm_status_consolidator_step');
            sendChatMessageToUI([{
                tone: "thinking",
                message: consolidatorMessage,
                isChunk: true,
                isDone: false,
                isThought: true
            }], {}, sessionScope);

            accumulatedThoughts += consolidatorMessage;

            const consolidatorPromptMsg = getConsolidatorPrompt(swarmQuery, coderResponse, reviewerResponse);
            await api.sendMessage([consolidatorPromptMsg], historyTurns, (chunk, isThought) => {
                if (!isSessionActive()) return; // Early stream abort
                consolidatorResponse += chunk;
                sendChatMessageToUI([{ tone: "neutral", message: chunk, isChunk: true, isDone: false, isThought: false }], {}, sessionScope);
            });

            if (!isSessionActive()) return;
            sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], {}, sessionScope);

        } else {
            // Neuro Mode: Trích xuất song song và đóng gói cấu trúc JSON
            if (!isSessionActive()) return;
            sendChatMessageToUI([{ tone: "thinking", message: `🤖 [Agent Swarm] 👨‍💻 Step 1: ${coderAgent.name} drafting solution...`, isThought: true }], {}, sessionScope);
            const coderPromptTurn = { role: "user", text: coderPrompt };
            const coderResult = await api.sendMessage([coderPromptTurn], historyTurns);
            if (!isSessionActive()) return;
            if (coderResult && coderResult.segments) {
                coderResponse = coderResult.segments.map(s => s.message).join('\n');
            } else if (coderResult && coderResult.text) {
                coderResponse = coderResult.text;
            }

            if (!isSessionActive()) {
                log.warn("[SwarmOrchestrator] Swarm aborted before Step 2 (Reviewer) because session changed.");
                return;
            }
            sendChatMessageToUI([{ tone: "thinking", message: `🤖 [Agent Swarm] 🔍 Step 2: ${reviewerAgent.name} analyzing flaws...`, isThought: true }], {}, sessionScope);
            const reviewerPromptMsg = getReviewerPrompt(swarmQuery, coderResponse);
            const reviewerResult = await api.sendMessage([reviewerPromptMsg], historyTurns);
            if (!isSessionActive()) return;
            if (reviewerResult && reviewerResult.segments) {
                reviewerResponse = reviewerResult.segments.map(s => s.message).join('\n');
            } else if (reviewerResult && reviewerResult.text) {
                reviewerResponse = reviewerResult.text;
            }

            if (!isSessionActive()) {
                log.warn("[SwarmOrchestrator] Swarm aborted before Step 3 (Consolidator) because session changed.");
                return;
            }
            sendChatMessageToUI([{ tone: "thinking", message: `🤖 [Agent Swarm] 👑 Step 3: Alex consolidating changes...`, isThought: true }], {}, sessionScope);
            const consolidatorPromptMsg = getConsolidatorPrompt(swarmQuery, coderResponse, reviewerResponse);
            const consolidatorResult = await api.sendMessage([consolidatorPromptMsg], historyTurns);
            if (!isSessionActive()) return;
            
            if (consolidatorResult && consolidatorResult.segments) {
                consolidatorResponse = consolidatorResult.segments.filter(s => s.tone !== "thinking" && !s.isThought).map(s => s.message).join('\n');
            } else if (consolidatorResult && consolidatorResult.text) {
                consolidatorResponse = consolidatorResult.text;
            }

            accumulatedThoughts = projectStringHandler.getString('swarm_status_done_thoughts', swarmQuery, coderAgent.name, coderResponse, reviewerAgent.name, reviewerResponse);

            if (!isSessionActive()) return;
            sendChatMessageToUI([
                { tone: "thinking", message: accumulatedThoughts, isThought: true },
                { tone: "neutral", message: consolidatorResponse }
            ], {}, sessionScope);
        }

        // Kiểm tra phiên hoạt động lần cuối trước khi ghi tệp lịch sử vật lý
        if (!isSessionActive()) {
            log.warn("[SwarmOrchestrator] Swarm aborted before writing history because session changed.");
            return;
        }

        // Khắc phục lỗi lưu liên tiếp hai model turns làm vi phạm quy tắc luân phiên vai trò.
        // Gộp suy nghĩ thảo luận (accumulatedThoughts) và phản hồi tổng kết thành một model turn duy nhất chứa khối <think>.
        let finalTurnText = "";
        if (accumulatedThoughts.trim()) {
            finalTurnText += `<think>\n${accumulatedThoughts.trim()}\n</think>\n\n`;
        }
        finalTurnText += consolidatorResponse.trim();

        if (finalTurnText.trim()) {
            await sessionScope.addTurn("model", finalTurnText.trim(), false);
        }

        const totalTokens = estimateSessionTokens(sessionScope.getTurns());
        sendChatMessageToUI([{ tone: "neutral", message: "", isChunk: true, isDone: true }], { totalTokens }, sessionScope);

    } catch (error) {
        log.alert("[SwarmOrchestrator] Thất bại khi thực thi Agent Swarm loop", error);
        const errorMsg = projectStringHandler.getString('swarm_error', error.message);
        sendChatMessageToUI([{ tone: "serious", message: errorMsg }], {}, sessionScope);
        if (isSessionActive()) {
            await sessionScope.addTurn("model", errorMsg, false);
        }
    }
}

module.exports = {
    executeSwarm
};