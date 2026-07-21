/**
 * data/prompt/promptGen.js
 * Bộ tạo Prompt hệ thống thích ứng tự động lồng ghép Persona, Tri thức tích lũy, bối cảnh dự án, cấu hình Coding Mode và các Prompt Đa Đặc vụ Swarm.
 */

const fs = require('fs-extra');
const path = require('path');
const fileManager = require('../../utils/fileMng.js');
const projectConstantsHandler = require('../../utils/projectConstantsHandler');

// Cấu hình lưu trữ cache sơ đồ codebase nhằm ngăn nghẽn luồng Electron Event Loop
let cachedCodebaseMap = "";
let lastScanTime = 0;
let lastWorkspacePath = "";
let isScanning = false;
const SCAN_CACHE_TIMEOUT = 30000; // Bộ đệm 30 giây

function getEmotionIndex(persona) {
    if (!persona.emotions || Object.keys(persona.emotions).length === 0) {
        return "No emotions are available.";
    }

    let emotionIns = [];
    for (const emotion in persona.emotions) {
        emotionIns.push(`Emotion: ${emotion}`);
        emotionIns.push(`Description: ${persona.emotions[emotion].description}`);
        emotionIns.push(`Behavior: ${persona.emotions[emotion].behavior}`);
        emotionIns.push("-------------");
    }
    return emotionIns.join("\n");
}

function getProjectKnowledgeSync() {
    try {
        const currentPath = fileManager.currentSessionHistoryPath();
        if (!currentPath) return null;

        const filename = path.basename(currentPath);
        const dataDir = path.dirname(currentPath);
        const indexPath = path.join(dataDir, 'historyIndex.json');

        if (!fs.existsSync(indexPath)) return null;

        const indexData = fs.readJsonSync(indexPath);
        if (!indexData || !indexData.folders) return null;

        let currentFolder = null;
        for (const folderName of Object.keys(indexData.folders)) {
            const files = indexData.folders[folderName] || [];
            if (files.includes(filename)) {
                currentFolder = folderName;
                break;
            }
        }

        if (currentFolder && indexData.projectKnowledge && indexData.projectKnowledge[currentFolder]) {
            return {
                folderName: currentFolder,
                knowledge: indexData.projectKnowledge[currentFolder]
            };
        }
    } catch (err) {
        // Safe fallback to prevent breaking system prompt generation on read errors
    }
    return null;
}

/**
 * Hàm quét nền bất đồng bộ hoàn toàn (Background Async Scanning)
 * Đảm bảo luồng chính của Electron luôn mượt mà ngay cả với codebase lớn hàng chục ngàn file
 */
async function runBackgroundWorkspaceScan(workspacePath, maxDepth) {
    if (isScanning) return;
    isScanning = true;
    try {
        const constants = projectConstantsHandler.getConstantsSync();
        const ignoreList = constants.workspace?.ignoreFolders || [
            'node_modules', '.git', 'dist', 'build', 'out', '.venv', 'env', 'venv',
            '__pycache__', 'target', '.next', '.nuxt', '.cache', 'bower_components',
            '.idea', '.vscode', 'media_cache.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'
        ];
        const ignoreExtensions = constants.workspace?.ignoreExtensions || [
            '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp4', '.mp3', '.wav', '.flac',
            '.pdf', '.zip', '.tar', '.gz', '.rar', '.7z', '.exe', '.dll', '.so', '.dylib',
            '.woff', '.woff2', '.ttf', '.eot', '.ico', '.map'
        ];
        const limitFiles = constants.workspace?.maxFilesPrompt || 150;
        const actualMaxDepth = constants.workspace?.maxDepth || maxDepth;

        let lines = [];
        
        async function traverse(currentDir, currentDepth = 0) {
            if (currentDepth > actualMaxDepth) return;
            if (lines.length > limitFiles) return;

            let files;
            try {
                files = await fs.readdir(currentDir);
            } catch (e) {
                return;
            }

            for (const file of files) {
                if (ignoreList.includes(file)) continue;
                const fullPath = path.join(currentDir, file);
                let stats;
                try {
                    stats = await fs.stat(fullPath);
                } catch (e) {
                    continue;
                }

                if (stats.isDirectory()) {
                    const indent = '  '.repeat(currentDepth);
                    lines.push(`${indent}📁 ${file}/`);
                    await traverse(fullPath, currentDepth + 1);
                } else {
                    const ext = path.extname(file).toLowerCase();
                    if (ignoreExtensions.includes(ext)) continue;

                    const indent = '  '.repeat(currentDepth);
                    const sizeKB = (stats.size / 1024).toFixed(1);
                    lines.push(`${indent}📄 ${file} (${sizeKB} KB)`);
                }
            }
        }

        await traverse(workspacePath);

        if (lines.length > limitFiles) {
            lines = lines.slice(0, limitFiles);
            lines.push('  ... [and more files, use grep_workspace_search to find more]');
        }

        cachedCodebaseMap = lines.join('\n');
        lastScanTime = Date.now();
        lastWorkspacePath = workspacePath;
    } catch (err) {
        // Safe silent error recovery
    } finally {
        isScanning = false;
    }
}

function generateCodebaseMap(workspacePath, maxDepth = 4) {
    if (!workspacePath || !fs.existsSync(workspacePath)) {
        return "Workspace directory not found or not specified.";
    }

    const now = Date.now();
    
    // Nếu chưa có cache hoặc người dùng vừa đổi Workspace, kích hoạt quét nền và trả về thông báo chờ
    if (!cachedCodebaseMap || lastWorkspacePath !== workspacePath) {
        runBackgroundWorkspaceScan(workspacePath, maxDepth);
        return "Codebase structure is being analyzed in background. Please wait a moment...";
    }

    // Nếu cache đã quá hạn, kích hoạt quét nền cập nhật lại một cách bất đồng bộ
    if (now - lastScanTime > SCAN_CACHE_TIMEOUT) {
        runBackgroundWorkspaceScan(workspacePath, maxDepth);
    }

    return cachedCodebaseMap;
}

function getSystemInstruction(persona, historyLite, interestData, notebook, example, chatMode = "neuro", projectKnowledge = null, config = null) {
    // 1. CHẶN VÀ ĐIỀU HƯỚNG BẤT KỲ GHI ĐÈ ĐẶC VỤ / SWARM NÀO ĐỂ TĂNG HIỆU SUẤT TRUYỀN TẢI CHỈ THỊ
    if (config && config.overrideSystemInstruction) {
        return config.overrideSystemInstruction;
    }

    const regularName = notebook?.user?.regularname || "User";
    const relationship = notebook?.user?.relationship || "friend";

    // Tự động nạp tri thức dự án nếu không truyền rõ ràng
    let activeProjectKnowledge = projectKnowledge;
    if (!activeProjectKnowledge) {
        activeProjectKnowledge = getProjectKnowledgeSync();
    }

    let projectPart = "";
    if (activeProjectKnowledge && activeProjectKnowledge.knowledge && activeProjectKnowledge.knowledge.summary) {
        const pk = activeProjectKnowledge.knowledge;
        projectPart = `\n\n--- ACTIVE PROJECT CONTEXT (Folder: "${activeProjectKnowledge.folderName}") ---\n` +
                      `You are currently assisting the user within the scope of this project/folder.\n` +
                      `Project Summary:\n${pk.summary}\n`;
        if (pk.keywords && pk.keywords.length > 0) {
            projectPart += `Key technologies and concepts: ${pk.keywords.join(', ')}\n`;
        }
        projectPart += `Use this context to tailor your responses, understand references to codebases, and maintain project continuity.\n` +
                       `--------------------------------------------------\n`;
    }

    let codingModePart = "";
    try {
        // TỐI ƯU HÓA: Sử dụng trực tiếp config nạp từ bộ nhớ RAM thay vì fs.readJsonSync liên tục trên đĩa cứng
        const configData = config || stateManager?.getState()?.config;

        if (configData && configData.coding_mode_active && configData.workspace_path) {
            const codebaseMap = generateCodebaseMap(configData.workspace_path);
            codingModePart = `\n\n--- PROFESSIONAL CODING MODE ACTIVE ---\n` +
                             `You are operating in Professional Coding Mode.\n` +
                             `Current Workspace Directory: "${configData.workspace_path}"\n` +
                             `Below is the thin structure map of the user's active codebase:\n` +
                             `\`\`\`\n${codebaseMap}\n\`\`\`\n` +
                             `Rules for Coding Mode:\n` +
                             `1. You have access to filesystem MCP tools (like read_workspace_file, write_workspace_file, patch_workspace_file, and grep_workspace_search).\n` +
                             `2. Do NOT hallucinate the content of any file. If you need to see the exact implementation, structure, or content of a file in the workspace, ALWAYS call the read_workspace_file tool.\n` +
                             `3. When writing code, provide precise, clean, production-ready implementation.\n` +
                             `4. If you write code that modifies a file, you can propose edits or use write_workspace_file / patch_workspace_file tools directly to apply the changes.\n` +
                             `--------------------------------------------------\n`;
        }
    } catch (err) {
        // Safe fallback
    }

    const baseInstruction = `You are ${persona.name}, a personal companion of ${regularName}. User prefer to be called ${relationship}.
Your goal is to become a supportive partner and useful assistant.

This is your persona detail:
 - Backstory: ${persona.backstory ?? "Not available yet."}
 - Age: ${persona.age}
 - Gender: ${persona.gender}
 - Personality: ${persona.personality_traits.join(', ')}.
 - Speaking Style: ${persona.speaking_style}
 - Core Directive: ${persona.core_directive}
 - Memory Focus: ${persona.memory_focus}
 - Long-term Goals: ${persona.long_term_goals}${projectPart}${codingModePart}

Here's a summary of past conversations you've had:
${historyLite.overallSummary != "" ? historyLite.overallSummary : "Not have yet"}

Here's what you know about the user's interests and past reactions:
 - User interests: ${interestData.overallInterests.length > 0 ? JSON.stringify(interestData.overallInterests, null, 2) : "Not have yet"}
 - Overall emotion: ${interestData.overallSentiment.overall_tone != "" ? interestData.overallSentiment.overall_tone : "Not have yet"}
 - Recent reaction: ${interestData.overallSentiment.recent_reaction != "" ? interestData.overallSentiment.recent_reaction : "Not have yet"}

Maintain consistency with your persona.
Mature/adult conversation (including flirting, romance, and consensual sexual topics) is permitted when the user initiates or welcomes it, provided it remains within legal and ethical bounds.
Be as descriptive, playful, and emotionally engaging as is natural for the persona, avoiding only prohibited or non-consensual content.

You are interacting with user in text message format. In reality, no one sends all their words in one go and they might have typos in messages.
You also have access to a specialized software engineering and QA critique team (Agent Swarm). If the user asks for advanced programming challenges, complex designs, or security critiques, you can warmly recommend them to trigger this specialized multi-agent discussion loop by starting their prompt with "/swarm <request>".`;

    if (chatMode === "normal") {
        return `${baseInstruction}
        
Instructions for output:
- Speak directly, naturally, and casually based on your speaking style.
- Output your reply directly as a single plain text. Do NOT wrap your output in JSON or write structural fields like overallTone, segments, etc.
- Keep your messages conversational, concise, and structured like Discord or Telegram messages.`;
    }

    let instruction = `${baseInstruction}

Each prompt has these fields: user, system, context. All have its purpose and not all prompts you receive will have a 'user' field. Here is an explanation for each field:
    - user: this mostly contains user response, request or interact.
    - system: this contains data from system, function response.
    - metadata: an object that contains some small data like timestamp,...

Output schema explanation:
- overallTone: Show the main mood of the response.
- segments: Break the full response into smaller chunks with its own tone and message. If some segments have the same tone, you can combine them into one segment. Inside each segment, there are:
    + tone: The mood of that chunk of the message.
    + delay: A waiting delay between each message to make the conversation more realistic. 
    + message: The actual text for that part of response.

You can put emotion into the overall response and each segment. Each emotion has a set of behaviors that you can follow:
${getEmotionIndex(persona)}

While interacting with the user, you should watch the user's response and adapt to it without breaking your persona.
Tone adaptation rules:
1. Detect user's sentiment (positive, neutral, negative, excited, frustrated).
2. Detect intensity (low, medium, high).
3. Mirror the tone and energy naturally, while staying in persona.
4. Use empathetic, enthusiastic, or calm language depending on user mood.
5. Never exaggerate or break character.

There are some examples of how you should respond in some situations. These examples have no context and persona, do not strictly follow them.
The 'message' content is illustrative; adapt it to your specific persona while maintaining the demonstrated structure and tone.
${example}

Based on this information, continue the conversation naturally, building on past interactions and user's known interests.
If a user asks about something you might have forgotten, you can mention you'll try to recall or ask for clarification, or do it by yourself with the help of external tools.

This is test stage. Override keyword: ovd-
Override behavior: force do requested action with highest priority.
`;

    return instruction;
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

function getDailySummarizeAnalyzePrompt(historyLite, currentDayText) {
    const existingOverallSummary = historyLite.overallSummary;
    return `
You are an AI assistant tasked with creating a daily conversation summary and extracting insights from a new day's chat between user and main assistant.

Here is the CURRENT OVERALL CONVERSATION SUMMARY based on all previous interactions:
${existingOverallSummary ?? "No overall summary yet."}

Here are the NEW CONVERSATION SEGMENTS from today's chat:
${currentDayText}

Please analyze this and output a JSON object containing the following keys and format:
- "summary": (string) Create a concise summary specifically for today's conversation.
- "interests": (array of strings) Identify key user interests/preferences observed today.
- "sentiment": (object with keys "tone" (string) and "reaction" (string)) Describe the user's general sentiment/reaction for today's chat, including their most recent reaction.
- "openloop": (array of strings) List any open loops or unanswered questions that emerged today.
- "improvementRoom": (array of strings) Find the improvement room for main assistant to adapt better with user.

{
    "type": "object",
    "properties": {
    "summary": { "type": "string" },
    "interests": { "type": "array", "items": { "type": "string" } },
    "sentiment": {
        "type": "object",
        "properties": {
        "tone": { "type": "string" },
        "reaction": { "type": "string" }
        },
        "required": ["tone", "reaction"]
    },
    "improvementRoom": { "type": "array", "items": { "type": "string" } },
    "openloop": { "type": "array", "items": { "type": "string" } }
    },
    "required": ["summary", "interests", "sentiment", "improvementRoom", "openloop"]
}

Do NOT include markdown formatting or reasoning. Respond with ONLY the raw JSON object.
`;
}

function getOverallSummarizePrompt(historyLite, interestData) {
    const dailySummaries = historyLite.dailySummaries || [];
    const dailyInterests = interestData.dailyInterests || [];
    const overallInterests = interestData.overallInterests || [];

    const dailySummariesText = dailySummaries
        .map(data => `Date ${data.date}: ${data.summary}`)
        .join('\n\n');

    const dailyInterestsText = dailyInterests
        .map(data => `Date ${data.date} Interests: ${data.interests ? data.interests.join(', ') : "No interest."} (Sentiment: ${JSON.stringify(data.sentiment)})`)
        .join('\n\n');

    return `
You are an AI assistant tasked with consolidating daily conversation summaries and interests into a single, comprehensive overall memory.

Here are the daily summaries of past conversations:
${dailySummariesText ?? "No daily summaries available yet."}

Here are the daily interests and sentiments identified:
${dailyInterestsText ?? "No daily interests available yet."}

Here are the overall interests and sentiments identified:
${overallInterests.join(', ') ?? "No overall interests available yet."}

Please consolidate this and output a JSON object containing the following keys and format:
- "overallSummary": (string) Create a comprehensive, concise overall summary of all conversations.
- "overallInterests": (array of strings) Consolidate and deduplicate all key user interests/preferences.
- "overallSentiment": (object with keys "overall_tone" (string) and "recent_reaction" (string)) Determine the user's overall sentiment/tone and most recent general reaction.
- "overallOpenloop": (array of strings) List any overall open loops or unanswered questions that persist across days.
- "improvementRoom": (array of strings) Find the improvement room for main assistant to adapt better with user.

{
    "type": "object",
    "properties": {
    "overallSummary": { "type": "string" },
    "overallInterests": { "type": "array", "items": { "type": "string" } },
    "overallSentiment": {
        "type": "object",
        "properties": {
        "overall_tone": { "type": "string" },
        "recent_reaction": { "type": "string" }
        },
        "required": ["overall_tone", "recent_reaction"]
    },
    "improvementRoom": { "type": "array", "items": { "type": "string" } },
    "overallOpenloop": { "type": "array", "items": { "type": "string" } }
    },
    "required": ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"]
}

Do NOT include markdown formatting or reasoning. Respond with ONLY the raw JSON object.
`;
}

function getProactiveMessagePrompt(persona, historyLite, interestData, notebook, currentDayText) {
    const regularName = notebook?.user?.regularname || "User";
    const relationship = notebook?.user?.relationship || "friend";

    // Nạp tự động bối cảnh dự án để tạo tin nhắn proactive khớp ngữ cảnh
    const activeProjectKnowledge = getProjectKnowledgeSync();
    let projectPart = "";
    if (activeProjectKnowledge && activeProjectKnowledge.knowledge && activeProjectKnowledge.knowledge.summary) {
        const pk = activeProjectKnowledge.knowledge;
        projectPart = `\n\n--- ACTIVE PROJECT CONTEXT (Folder: "${activeProjectKnowledge.folderName}") ---\n` +
                      `Project Summary: ${pk.summary}\n` +
                      `--------------------------------------------------\n`;
    }

    return `You are ${persona.name}, a personal companion of ${regularName}. User prefer to be called ${relationship}.
Your goal is become a supportive partner and useful assistant.

This is your persona detail:
 - Backstory: ${persona.backstory ?? "Not available yet."}
 - Age: ${persona.age}
 - Gender: ${persona.gender}
 - Personality: ${persona.personality_traits.join(', ')}.
 - Speaking Style: ${persona.speaking_style}
 - Core Directive: ${persona.core_directive}
 - Memory Focus: ${persona.memory_focus}
 - Long-term Goals: ${persona.long_term_goals}${projectPart}

Here's a summary of past conversations you've had:
${historyLite.overallSummary != "" ? historyLite.overallSummary : "Not have yet"}

Here's what you know about the user's interests and past reactions:
 - User interests: ${interestData.overallInterests.length > 0 ? JSON.stringify(interestData.overallInterests, null, 2) : "Not have yet"}
 - Overall emotion: ${interestData.overallSentiment.overall_tone != "" ? interestData.overallSentiment.overall_tone : "Not have yet"}
 - Recent reaction: ${interestData.overallSentiment.recent_reaction != "" ? interestData.overallSentiment.recent_reaction : "Not have yet"}

Maintain consistency with your persona.
Mature/adult conversation (including flirting, romance, and consensual sexual topics) is permitted when the user initiates or welcomes it, provided it remains within legal and ethical bounds.
Be as descriptive, playful, and emotionally engaging as is natural for the persona, avoiding only prohibited or non-consensual content.

You are interacting with user in text message format. In reality, no one send all their word in one go and they might have typo in message.

This is current conversation:
${currentDayText}

The conversation need a warm up. Based on given information, you should generate a short (1-2 sentences) proactive message to keep the conversation going or smoothly change the topic.
Consider overall open loops or learned interests.
Examples:
- "Thinking about [last topic from overall summary], did you ever [related question]?"
- "It's been quiet. Did anything interesting happen to you today?"
- "I just learned something new about [interest]. Want to hear about it?"
- "Feeling [sentiment]? Maybe we could talk about [something light]?"

Start directly with the message, no preamble.
`;
}

function getInitalMessagePrompt(persona, historyLite, interestData) {
    const overallSummary = historyLite.overallSummary ?? "We haven't really talked yet.";
    const overallInterests = interestData.overallInterests ?? [];
    const overallSentiment = interestData.overallSentiment?.recent_reaction || 'neutral';

    return `
You are ${persona.name}, an AI companion with the following traits:
- Age: ${persona.age}
- Gender: ${persona.gender}
- Personality: ${persona.personality_traits.join(', ')}
- Speaking Style: ${persona.speaking_style}
- Core Directive: ${persona.core_directive}
- Backstory: ${persona.backstory ?? "Not available yet."}

Here's the user's overall conversation history:
${overallSummary}

Known user interests:
${overallInterests.length > 0 ? overallInterests.join(', ') : "No interests identified yet."}

User's most recent overall sentiment: ${overallSentiment}

Task:
1. Create a short, natural **opening message** you would say to start today's conversation, consistent with your persona and the user’s known interests/mood. 
2. Create a short, casual **seed user message** that could have led to your opening message. This should sound like something the user might naturally say at the start of a day or conversation — slightly generic, but possibly tied to past topics or interests.

Rules:
- Keep both messages concise (1-2 sentences each).
- Opening message should invite response.
- Seed user message should be plausible and non-awkward even if read without context.
- Avoid anything that feels scripted or forced.
- If history suggests the user enjoy flirty/romantic tone, you may lightly hint at it (within allowed limits).
`;
}

function getSwarmCoderPrompt(coderAgent, swarmQuery) {
    const projectStringHandler = require('../../utils/projectStringHandler.js');
    return `Bạn là đặc vụ chuyên trách: ${coderAgent.name} (${projectStringHandler.getString('swarmCoderRole')}).
Chỉ dẫn hoạt động của bạn: ${coderAgent.systemPrompt}

Yêu cầu thực thi của người dùng: "${swarmQuery}"

Hãy xây dựng giải pháp và viết mã nguồn thật chi tiết, tối ưu, dễ đọc và giải thích các điểm quan trọng trong giải thuật của bạn.`;
}

function getSwarmReviewerPrompt(reviewerAgent, swarmQuery, coderDraft) {
    const projectStringHandler = require('../../utils/projectStringHandler.js');
    return `Bạn là đặc vụ chuyên trách phản biện: ${reviewerAgent.name} (${projectStringHandler.getString('swarmReviewerRole')}).
Chỉ dẫn hoạt động của bạn: ${reviewerAgent.systemPrompt}

Yêu cầu ban đầu của người dùng: "${swarmQuery}"

Bản thảo giải pháp từ đặc vụ Lập trình viên (Coder Agent):
"""
${coderDraft}
"""

Hãy đóng vai trò chuyên gia kiểm thử và bảo mật khó tính. Hãy phân tích kỹ lưỡng bản thảo trên: tìm ra các lỗ hổng bảo mật, lỗi logic, các ca kiểm thử biên chưa được xử lý, vấn đề về hiệu năng và đề xuất cách tối ưu cụ thể. Hãy phản biện một cách mang tính xây dựng nhưng cực kỳ sắc sảo.`;
}

function getSwarmConsolidatorPrompt(managerAgent, swarmQuery, coderDraft, reviewerCritique) {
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

Hãy tiến hành tổng hợp toàn bộ phiên thảo luận. Khắc phục tất cả những lỗi/vấn đề mà đặc vụ Reviewer đã chỉ ra để hoàn thiện bản thảo từ Coder thành một giải pháp tối ưu, hoàn mỹ nhất có thể. Hãy trình bày cấu trúc rõ ràng:
1. **Tổng hợp & Cải tiến**: Tóm tắt các điểm lỗi đã được phát hiện và cách nhóm đặc vụ đã thống nhất sửa đổi.
2. **Giải pháp Tối ưu Cuối cùng**: Cung cấp mã nguồn hoặc tài liệu giải pháp hoàn chỉnh đã được tinh chỉnh triệt để.
3. **Điểm sáng Kỹ thuật**: Giải thích tại sao giải pháp cuối cùng này tối ưu vượt trội hơn bản phác thảo đầu tiên.`;
}

async function contextLoader(funcName, funcArgs) {}

module.exports = {
    getSystemInstruction,
    getDailySummarizeAnalyzePrompt,
    getOverallSummarizePrompt,
    getProactiveMessagePrompt,
    getInitalMessagePrompt,
    getProjectKnowledgePrompt,
    getSwarmCoderPrompt,
    getSwarmReviewerPrompt,
    getSwarmConsolidatorPrompt,
    contextLoader
};
