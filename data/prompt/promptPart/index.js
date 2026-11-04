// @ts-check
const { getEmotionIndex, getSystemInstruction } = require('./systemInstruction.js');
const { 
    getProjectKnowledgeSync, 
    clearProjectKnowledgeCache, 
    getProjectKnowledgePrompt 
} = require('./projectKnowledge.js');
const { 
    getDailySummarizeAnalyzePrompt, 
    getOverallSummarizePrompt 
} = require('./summaryPrompts.js');
const { 
    getProactiveMessagePrompt, 
    getInitalMessagePrompt 
} = require('./proactivePrompts.js');
const { 
    getSwarmCoderPrompt, 
    getSwarmReviewerPrompt, 
    getSwarmConsolidatorPrompt 
} = require('./swarmPrompts.js');

module.exports = {
    getSystemInstruction,
    getEmotionIndex,
    getProjectKnowledgeSync,
    clearProjectKnowledgeCache,
    getProjectKnowledgePrompt,
    getDailySummarizeAnalyzePrompt,
    getOverallSummarizePrompt,
    getProactiveMessagePrompt,
    getInitalMessagePrompt,
    getSwarmCoderPrompt,
    getSwarmReviewerPrompt,
    getSwarmConsolidatorPrompt
};