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

module.exports = {
    getDailySummarizeAnalyzePrompt,
    getOverallSummarizePrompt
};