/**
 * utils/projectStringHandler.js
 * Quản lý nạp chuỗi ký tự dự án đa ngôn ngữ và truy xuất tập trung.
 */

const fs = require('fs-extra');
const path = require('path');
const log = require('./logger');

const STRINGS_PATH = path.join(__dirname, '../data/projectString.json');

let cachedStrings = null;
let currentLang = 'en';

async function ensureStringsFile() {
    try {
        if (!await fs.pathExists(STRINGS_PATH)) {
            log.alert("Failed to read projectString.json.");
            cachedStrings = null;
        }
    } catch (error) {
        log.alert("Error ensuring projectString.json", error);
    }
}

async function loadStrings() {
    await ensureStringsFile();
    try {
        cachedStrings = await fs.readJson(STRINGS_PATH);
    } catch (error) {
        log.alert("Failed to read projectString.json.", error);
        cachedStrings = null;
    }
    
    try {
        const CONFIG_PATH = path.join(__dirname, '../config.json');
        if (await fs.pathExists(CONFIG_PATH)) {
            const config = await fs.readJson(CONFIG_PATH);
            if (config.lang) {
                currentLang = config.lang;
            }
        }
    } catch (e) {
        log.warn("Failed to read language from config.json, using default 'en'.");
    }
    
    return cachedStrings;
}

function getStringsSync() {
    if (cachedStrings) return { strings: cachedStrings, lang: currentLang };
    try {
        if (fs.existsSync(STRINGS_PATH)) {
            cachedStrings = fs.readJsonSync(STRINGS_PATH);
        } else {
            cachedStrings = null;
        }
        const CONFIG_PATH = path.join(__dirname, '../config.json');
        if (fs.existsSync(CONFIG_PATH)) {
            const config = fs.readJsonSync(CONFIG_PATH);
            if (config.lang) {
                currentLang = config.lang;
            }
        }
    } catch (e) {
        cachedStrings = null;
    }
    return { strings: cachedStrings, lang: currentLang };
}

function getString(key, ...args) {
    const { strings, lang } = getStringsSync();
    if (!strings) {
        return key; // Phòng vệ rỗng: Trả về khóa văn bản trực tiếp
    }
    const langStrings = strings[lang] || strings['en'] || {};
    let val = langStrings[key] || (strings['en'] ? strings['en'][key] : "") || key;
    if (args.length > 0 && typeof val === 'string') {
        for (let i = 0; i < args.length; i++) {
            val = val.replace(new RegExp(`\\{${i}\\}`, 'g'), args[i]);
        }
    }
    return val;
}

module.exports = {
    loadStrings,
    getStringsSync,
    getString
};
