const defaultDailySummarySchema = {
    type: "object",
    properties: {
        summary: { type: "string" },
        interests: { type: "array", items: { type: "string" } },
        sentiment: {
            type: "object",
            properties: {
                tone: { type: "string" },
                reaction: { type: "string" }
            },
            required: ["tone", "reaction"],
            additionalProperties: false
        },
        improvementRoom: { type: "array", items: { type: "string" } },
        openloop: { type: "array", items: { type: "string" } }
    },
    required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"],
    additionalProperties: false
};

const defaultOverallSummarySchema = {
    type: "object",
    properties: {
        overallSummary: { type: "string" },
        overallInterests: { type: "array", items: { type: "string" } },
        overallSentiment: {
            type: "object",
            properties: {
                overall_tone: { type: "string" },
                recent_reaction: { type: "string" }
            },
            required: ["overall_tone", "recent_reaction"],
            additionalProperties: false
        },
        improvementRoom: { type: "array", items: { type: "string" } },
        overallOpenloop: { type: "array", items: { type: "string" } }
    },
    required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"],
    additionalProperties: false
};

const neuroResponseSchema = {
    type: "object",
    properties: {
        overallTone: { type: "string" },
        segments: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    tone: { type: "string" },
                    delay: { type: "number" },
                    message: { type: "string" }
                },
                required: ["tone", "delay", "message"],
                additionalProperties: false
            }
        }
    },
    required: ["overallTone", "segments"],
    additionalProperties: false
};

const dailySummaryFallback = {
    summary: "Error generating daily summary.",
    interests: [],
    sentiment: { tone: "neutral", reaction: "neutral" },
    openloop: [],
    improvementRoom: []
};

const overallSummaryFallback = {
    overallSummary: "Error generating overall summary.",
    overallOpenloop: [],
    overallInterests: [],
    overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
    improvementRoom: []
};

module.exports = {
    defaultDailySummarySchema,
    defaultOverallSummarySchema,
    neuroResponseSchema,
    dailySummaryFallback,
    overallSummaryFallback
};