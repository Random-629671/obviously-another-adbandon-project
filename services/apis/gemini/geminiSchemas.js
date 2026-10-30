const geminiDailySummarySchema = {
    type: 'OBJECT',
    properties: {
        summary: { type: 'STRING' },
        interests: { type: 'ARRAY', items: { type: 'STRING' } },
        sentiment: {
            type: 'OBJECT',
            properties: {
                tone: { type: 'STRING' },
                reaction: { type: 'STRING' }
            },
            required: ["tone", "reaction"]
        },
        improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
        openloop: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ["summary", "interests", "sentiment", "improvementRoom", "openloop"]
};

const geminiOverallSummarySchema = {
    type: 'OBJECT',
    properties: {
        overallSummary: { type: 'STRING' },
        overallInterests: { type: 'ARRAY', items: { type: 'STRING' } },
        overallSentiment: {
            type: 'OBJECT',
            properties: {
                overall_tone: { type: 'STRING' },
                recent_reaction: { type: 'STRING' }
            },
            required: ["overall_tone", "recent_reaction"]
        },
        improvementRoom: { type: 'ARRAY', items: { type: 'STRING' } },
        overallOpenloop: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ["overallSummary", "overallInterests", "overallSentiment", "improvementRoom", "overallOpenloop"]
};

const geminiNeuroResponseSchema = {
    type: 'OBJECT',
    properties: {
        overallTone: { type: 'STRING' },
        segments: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    tone: { type: 'STRING' },
                    delay: { type: 'NUMBER' },
                    message: { type: 'STRING' }
                },
                required: ["tone", "delay", "message"]
            }
        }
    },
    required: ["overallTone", "segments"]
};

function mapJsonSchemaToGemini(schema) {
    if (!schema) return null;
    const copy = JSON.parse(JSON.stringify(schema));
    
    const convert = (node) => {
        if (node.type) {
            node.type = node.type.toUpperCase();
        }
        if (node.properties) {
            for (const prop of Object.values(node.properties)) {
                convert(prop);
            }
        }
        if (node.items) {
            convert(node.items);
        }
    };
    convert(copy);
    return copy;
}

function mapToolsToGemini(toolList) {
    if (!toolList || toolList.length === 0) return [];
    return toolList.map(tool => {
        const decl = { 
            name: tool.name, 
            description: tool.description 
        };
        if (tool.inputSchema) {
            decl.parameters = mapJsonSchemaToGemini(tool.inputSchema);
        }
        return decl;
    });
}

module.exports = {
    geminiDailySummarySchema,
    geminiOverallSummarySchema,
    geminiNeuroResponseSchema,
    mapJsonSchemaToGemini,
    mapToolsToGemini
};