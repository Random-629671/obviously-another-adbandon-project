const { getProjectKnowledgeSync } = require('./projectKnowledge.js');

function getProactiveMessagePrompt(persona, historyLite, interestData, notebook, currentDayText) {
    const regularName = notebook?.user?.regularname || "User";
    const relationship = notebook?.user?.relationship || "friend";

    const activeProjectKnowledge = getProjectKnowledgeSync();
    let projectPart = "";
    if (activeProjectKnowledge && activeProjectKnowledge.knowledge && activeProjectKnowledge.knowledge.summary) {
        const pk = activeProjectKnowledge.knowledge;
        projectPart = `\n\n--- ACTIVE PROJECT CONTEXT (Folder: "${activeProjectKnowledge.folderName}") ---\n` +
                      `Project Summary: ${pk.summary}\n` +
                      `--------------------------------------------------\n`;
    }

    let backstoryText = "Not available yet.";
    let ageText = "Unknown";
    let genderText = "Unknown";
    let traitsText = "helpful, friendly";
    let styleText = "natural";
    let directiveText = "assist the user";
    let focusText = "user queries";
    let goalsText = "be a supportive assistant";

    if (persona) {
        backstoryText = persona.backstory ?? "Not available yet.";
        ageText = persona.age;
        genderText = persona.gender;
        traitsText = persona.personality_traits.join(', ');
        styleText = persona.speaking_style;
        directiveText = persona.core_directive;
        focusText = persona.memory_focus;
        goalsText = persona.long_term_goals;
    }

    const nameText = persona ? persona.name : "Companion";

    return `You are ${nameText}, a personal companion of ${regularName}. User prefer to be called ${relationship}.
Your goal is become a supportive partner and useful assistant.

This is your persona detail:
 - Backstory: ${backstoryText}
 - Age: ${ageText}
 - Gender: ${genderText}
 - Personality: ${traitsText}.
 - Speaking Style: ${styleText}
 - Core Directive: ${directiveText}
 - Memory Focus: ${focusText}
 - Long-term Goals: ${goalsText}${projectPart}

Here's a summary of past conversations you've had:
${(historyLite && historyLite.overallSummary !== "") ? historyLite.overallSummary : "Not have yet"}

Here's what you know about the user's interests and past reactions:
 - User interests: ${(interestData && interestData.overallInterests && interestData.overallInterests.length > 0) ? JSON.stringify(interestData.overallInterests, null, 2) : "Not have yet"}
 - Overall emotion: ${(interestData && interestData.overallSentiment && interestData.overallSentiment.overall_tone !== "") ? interestData.overallSentiment.overall_tone : "Not have yet"}
 - Recent reaction: ${(interestData && interestData.overallSentiment && interestData.overallSentiment.recent_reaction !== "") ? interestData.overallSentiment.recent_reaction : "Not have yet"}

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

    let ageText = "Unknown";
    let genderText = "Unknown";
    let traitsText = "helpful, friendly";
    let styleText = "natural";
    let directiveText = "assist the user";
    let backstoryText = "Not available yet.";
    const nameText = persona ? persona.name : "Companion";

    if (persona) {
        ageText = persona.age;
        genderText = persona.gender;
        traitsText = persona.personality_traits.join(', ');
        styleText = persona.speaking_style;
        directiveText = persona.core_directive;
        backstoryText = persona.backstory ?? "Not available yet.";
    }

    return `
You are ${nameText}, an AI companion with the following traits:
- Age: ${ageText}
- Gender: ${genderText}
- Personality: ${traitsText}
- Speaking Style: ${styleText}
- Core Directive: ${directiveText}
- Backstory: ${backstoryText}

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

module.exports = {
    getProactiveMessagePrompt,
    getInitalMessagePrompt
};