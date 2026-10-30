const path = require('path');
const log = require('../logger.js');
const { readJsonSafely, writeJsonSafely } = require('./jsonSafe.js');

const DATA_PATH = path.join(__dirname, '../../../data');
const PROMPT_PATH = path.join(DATA_PATH, 'prompt');
const HISTORY_LITE_PATH = path.join(PROMPT_PATH, 'history_lite.json');
const INTEREST_PATH = path.join(PROMPT_PATH, 'interest.json');
const PERSONA_PATH = path.join(PROMPT_PATH, 'persona.json');
const NOTEBOOK_PATH = path.join(PROMPT_PATH, 'notebook.json');
const EXAMPLE_PATH = path.join(PROMPT_PATH, 'example.js');

function writeHistoryLite(data) {
    return writeJsonSafely(HISTORY_LITE_PATH, data);
}

function readHistoryLite() {
    return readJsonSafely(HISTORY_LITE_PATH, {
        overallSummary: "No past conversations yet.",
        overallLastUpdated: new Date(0).toISOString(),
        dailySummaries: []
    });
}

function writeInterestData(data) {
    return writeJsonSafely(INTEREST_PATH, data);
}

function readInterestData() {
    return readJsonSafely(INTEREST_PATH, {
        overallInterests: [],
        overallSentiment: { overall_tone: "neutral", recent_reaction: "neutral" },
        overallLastUpdated: new Date(0).toISOString(),
        dailyInterests: []
    });
}

function readPersona() {
    return readJsonSafely(PERSONA_PATH);
}

function readNotebook() {
    return readJsonSafely(NOTEBOOK_PATH);
}

function readExample() {
    try {
        return require(EXAMPLE_PATH);
    } catch (e) {
        log.alert('Error reading example structure', e);
        return null;
    }
}

module.exports = {
    PROMPT_PATH,
    HISTORY_LITE_PATH,
    INTEREST_PATH,
    PERSONA_PATH,
    NOTEBOOK_PATH,
    writeHistoryLite,
    readHistoryLite,
    writeInterestData,
    readInterestData,
    readPersona,
    readNotebook,
    readExample
};