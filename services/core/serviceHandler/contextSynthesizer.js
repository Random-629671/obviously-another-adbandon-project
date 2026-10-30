const log = require('../../../utils/core/logger.js');
const fileManager = require('../../../utils/core/fileMng.js');
const promptGen = require('../../../data/prompt/promptGen.js');
const { clearProjectKnowledgeCache } = require('../../../data/prompt/promptPart/projectKnowledge.js');
const path = require('path');
const fs = require('fs-extra');
const projectConstantsHandler = require('../../../utils/config/projectConstantsHandler.js');
const { getApi } = require('./stateFacade.js');

async function summarizeAndAnalyze() {
    await new Promise(resolve => setImmediate(resolve));
    log.info("Running incremental summarization and analysis (background low-priority task)...");

    const apiInstance = getApi();
    if (!apiInstance) {
        log.warn("[Synthesizer] API instance not initialized yet. Skipping summarization.");
        return;
    }

    const today = fileManager.formatDate();
    let historyLite = await fileManager.readHistoryLite();
    let interestData = await fileManager.readInterestData();
    const allHistory = await fileManager.readFullHistory(today);
    const constants = projectConstantsHandler.getConstantsSync();

    // 1. Phân tích & Tóm tắt Hội thoại Hàng ngày
    let dailySummaryDone = false;
    if (allHistory && allHistory.length > 0) {
        let dailySegmentsToSummarize = {};
        let overallHasNewSegments = false;

        for (const msg of allHistory) {
            const messageDate = fileManager.formatDate(msg.timestamp);

            const lastUpdatedForMsgDaySummary = historyLite.dailySummaries.find(summary => summary.date === messageDate)?.lastUpdated || new Date(0).toISOString();
            const lastUpdatedForMsgDayInterest = interestData.dailyInterests.find(interest => interest.date === messageDate)?.lastUpdated || new Date(0).toISOString();

            if (new Date(msg.timestamp).getTime() > new Date(lastUpdatedForMsgDaySummary).getTime() ||
                new Date(msg.timestamp).getTime() > new Date(lastUpdatedForMsgDayInterest).getTime()) {
                if (!dailySegmentsToSummarize[messageDate]) {
                    dailySegmentsToSummarize[messageDate] = [];
                }
                dailySegmentsToSummarize[messageDate].push(msg);
                overallHasNewSegments = true;
            }
        }

        log.info(`Total raw history messages today: ${allHistory.length}`);
        log.info(`Number of daily segments identified for new summarization: ${Object.keys(dailySegmentsToSummarize).length}`);
        log.info(`Overall new segments detected: ${overallHasNewSegments}`);

        if (overallHasNewSegments) {
            for (const date of Object.keys(dailySegmentsToSummarize).sort()) {
                const messagesForThisDay = dailySegmentsToSummarize[date];
                const currentDayText = messagesForThisDay.map(m => `${m.role}: ${m.text}`).join('\n');

                const dailyPrompt = promptGen.getDailySummarizeAnalyzePrompt(
                    historyLite,
                    currentDayText
                );

                let hIndex = historyLite.dailySummaries.findIndex(summary => summary.date === date);
                if (hIndex === -1) {
                    historyLite.dailySummaries.push({ date: date, summary: "", overloop: [], lastUpdated: "" });
                    hIndex = historyLite.dailySummaries.length - 1;
                }

                let iIndex = interestData.dailyInterests.findIndex(interest => interest.date === date);
                if (iIndex === -1) {
                    interestData.dailyInterests.push({
                        date: date,
                        interests: [],
                        sentiment: { tone: "", reaction: "" },
                        improvementRoom: [],
                        lastUpdated: ""
                    });
                    iIndex = interestData.dailyInterests.length - 1;
                }

                try {
                    const dailyAnalysis = await apiInstance.dailySummary(dailyPrompt);
                    
                    if (!dailyAnalysis || typeof dailyAnalysis !== 'object') {
                        throw new Error("Phản hồi phân tích hàng ngày trống hoặc không đúng định dạng JSON.");
                    }

                    historyLite.dailySummaries[hIndex].summary = dailyAnalysis.summary || "No summary generated.";
                    historyLite.dailySummaries[hIndex].lastUpdated = new Date().toISOString();
                    historyLite.dailySummaries[hIndex].overloop = dailyAnalysis.openloop || dailyAnalysis.overloop || [];

                    interestData.dailyInterests[iIndex].interests = dailyAnalysis.interests || [];
                    interestData.dailyInterests[iIndex].sentiment = dailyAnalysis.sentiment || { tone: "neutral", reaction: "neutral" };
                    interestData.dailyInterests[iIndex].improvementRoom = dailyAnalysis.improvementRoom || [];
                    interestData.dailyInterests[iIndex].lastUpdated = new Date().toISOString();
                    
                    log.info(`Daily summary for ${date} updated.`);
                } catch (error) {
                    log.alert(`Error summarizing daily history for ${date}`, error);
                }
            }

            log.info("Consolidating overall summary and interests...");
            const overallSummarizePrompt = promptGen.getOverallSummarizePrompt(
                historyLite,
                interestData
            );

            try {
                const overallAnalysis = await apiInstance.overallSummary(overallSummarizePrompt);
                
                if (!overallAnalysis || typeof overallAnalysis !== 'object') {
                    throw new Error("Phản hồi tóm tắt hợp nhất trống hoặc không đúng định dạng JSON.");
                }
                
                historyLite.overallSummary = overallAnalysis.overallSummary || "No overall summary generated.";
                historyLite.overallOpenloop = overallAnalysis.overallOpenloop || [];
                historyLite.overallLastUpdated = new Date().toISOString();

                interestData.overallInterests = overallAnalysis.overallInterests || [];
                interestData.overallSentiment = overallAnalysis.overallSentiment || { overall_tone: "neutral", recent_reaction: "neutral" };
                interestData.overallImprovementRoom = overallAnalysis.improvementRoom || [];
                interestData.overallLastUpdated = new Date().toISOString();

                log.info("Overall summary and interests consolidated.");
            } catch (error) {
                log.alert("Error consolidating overall summary and interests", error);
            }

            await fileManager.writeHistoryLite(historyLite);
            await fileManager.writeInterestData(interestData);
            dailySummaryDone = true;
        }
    }

    if (!dailySummaryDone) {
        log.info("Skipping daily summarization (no new segments or no history today).");
    }

    // 2. Tổng Hợp Tri Thức Dự Án Thích Ứng (Folder/Project Knowledge Synthesizer)
    try {
        log.info("Checking Folder/Project Knowledge updates...");
        const indexData = await fileManager.getHistoryIndex();
        if (!indexData.projectKnowledge) {
            indexData.projectKnowledge = {};
        }

        const HISTORY_SESSION_PATH = path.join(__dirname, '../../../data/historys');
        let indexChanged = false;

        for (const folderName of Object.keys(indexData.folders || {})) {
            const sessionFiles = indexData.folders[folderName] || [];
            if (sessionFiles.length === 0) continue;

            const folderKnowledge = indexData.projectKnowledge[folderName] || {
                summary: "",
                keywords: [],
                lastUpdated: new Date(0).toISOString()
            };

            let lastUpdatedTime = new Date(folderKnowledge.lastUpdated).getTime();
            let needsUpdate = false;
            let newestMtime = lastUpdatedTime;

            const sessionsDataToSummarize = [];

            for (const filename of sessionFiles) {
                const filePath = path.join(HISTORY_SESSION_PATH, filename);
                if (await fs.pathExists(filePath)) {
                    const stat = await fs.stat(filePath);
                    const mtimeMs = stat.mtime.getTime();
                    
                    if (mtimeMs > lastUpdatedTime) needsUpdate = true;
                    if (mtimeMs > newestMtime) newestMtime = mtimeMs;

                    try {
                        const sessionData = await fs.readJson(filePath);
                        const title = sessionData.title || constants.orchestrator?.fallbackSessionTitle || "Untitled Session";
                        
                        const rawTurns = sessionData.turns || [];
                        const filteredTurns = rawTurns
                            .filter(t => t && t.role !== 'system' && !t.isThought)
                            .slice(-15);

                        const turnsText = filteredTurns
                            .map(t => `${t.role}: ${t.text || ''}`)
                            .join('\n');

                        if (turnsText.trim()) {
                            sessionsDataToSummarize.push({ title, content: turnsText });
                        }
                    } catch (e) {
                        log.warn(`Failed to read session ${filename} for project knowledge synthesis:`, e.message);
                    }
                }
            }

            if (needsUpdate && sessionsDataToSummarize.length > 0) {
                log.info(`Generating consolidated Project Knowledge for folder: "${folderName}"`);
                const projectPrompt = promptGen.getProjectKnowledgePrompt(folderName, sessionsDataToSummarize);
                
                try {
                    const synthesizer = apiInstance.projectSummary 
                        ? apiInstance.projectSummary.bind(apiInstance) 
                        : (apiInstance.overallSummary ? apiInstance.overallSummary.bind(apiInstance) : apiInstance.dailySummary.bind(apiInstance));
                    
                    const projectAnalysis = await synthesizer(projectPrompt);

                    if (projectAnalysis && typeof projectAnalysis === 'object') {
                        indexData.projectKnowledge[folderName] = {
                            summary: projectAnalysis.summary || "No project summary generated.",
                            keywords: projectAnalysis.keywords || [],
                            lastUpdated: new Date(newestMtime).toISOString()
                        };
                        indexChanged = true;
                        log.info(`Successfully synthesized Project Knowledge for "${folderName}"`);
                    }
                } catch (err) {
                    log.alert(`Error synthesizing Project Knowledge for folder "${folderName}":`, err);
                }
            }
        }

        if (indexChanged) {
            await fileManager.saveHistoryIndex(indexData);
            clearProjectKnowledgeCache();
            log.info("Project Knowledge saved, historyIndex updated, and knowledge cache cleared.");
        }
    } catch (projectErr) {
        log.alert("Failed during Folder/Project Knowledge synthesis process:", projectErr);
    }

    log.info("Incremental summarization and analysis complete.");
}

module.exports = {
    summarizeAndAnalyze
};