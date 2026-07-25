const fs = require("fs");
const path = require("path");

const startDate = new Date();
const formattedDate = `${startDate.getFullYear()}-${(startDate.getMonth() + 1).toString().padStart(2, "0")}-${startDate.getDate().toString().padStart(2, "0")}`;
const formattedTime = `${startDate.getHours().toString().padStart(2, "0")}-${startDate.getMinutes().toString().padStart(2, "0")}-${startDate.getSeconds().toString().padStart(2, "0")}`;
const logDir = path.join(__dirname, '..', '..', 'data', 'logs');
fs.mkdirSync(logDir, { recursive: true });

const logFileName = path.join(logDir, `logs_${formattedDate}_${formattedTime}.log`);
const heavyLogFileName = path.join(logDir, 'logs_heavy.log');

let sendLogToUI = null;

function writeHeavyLog(title, fullContent) {
    try {
        const timeStr = new Date().toLocaleTimeString();
        const entry = `\n=================== [${timeStr}] HEAVY PAYLOAD: ${title} ===================\n${fullContent}\n`;
        fs.appendFile(heavyLogFileName, entry, (err) => {
            if (err) console.error("Error writing heavy log:", err);
        });
    } catch (e) {
        console.error("Error in writeHeavyLog:", e);
    }
}

function sanitizeLogData(val, titleContext = "Payload", visited = new Set()) {
    if (val === null || val === undefined) return val;
    if (val instanceof Error) return val; 
    
    const threshold = 300;
    const maxStringLength = 400;

    if (typeof val === 'string') {
        if (val.length > threshold) {
            writeHeavyLog(titleContext, val);
            if (val.startsWith('data:') || /^[A-Za-z0-9+/=]+$/.test(val.substring(0, 100))) {
                return `[Base64 Data Truncated, Length: ${val.length} -> logged to logs_heavy.log]`;
            }
            return val.substring(0, maxStringLength) + `... [Text Truncated, Total Length: ${val.length} -> see logs_heavy.log]`;
        }
        return val;
    }
    
    if (typeof val === 'object') {
        if (visited.has(val)) {
            return '[Circular Reference Blocked]';
        }
        visited.add(val);

        if (Array.isArray(val)) {
            const maxElements = 10;
            if (val.length > maxElements) {
                const cleanedArr = val.slice(0, maxElements).map(item => sanitizeLogData(item, titleContext, visited));
                cleanedArr.push(`... [and ${val.length - maxElements} more elements truncated]`);
                visited.delete(val);
                return cleanedArr;
            }
            const cleanedArr = val.map(item => sanitizeLogData(item, titleContext, visited));
            visited.delete(val);
            return cleanedArr;
        }
        
        const copy = {};
        for (const key in val) {
            if (Object.prototype.hasOwnProperty.call(val, key)) {
                const itemVal = val[key];
                if ((key === 'data' || key === 'text' || key === 'content' || key === 'systemInstruction' || key === 'prompt' || key === 'attachments') && typeof itemVal === 'string' && itemVal.length > threshold) {
                    writeHeavyLog(`${titleContext} -> field: ${key}`, itemVal);
                    if (itemVal.startsWith('data:') || /^[A-Za-z0-9+/=]+$/.test(itemVal.substring(0, 100))) {
                        copy[key] = `[Base64 Data Truncated, Length: ${itemVal.length} -> see logs_heavy.log]`;
                    } else {
                        copy[key] = itemVal.substring(0, maxStringLength) + `... [Text Truncated, Length: ${itemVal.length} -> see logs_heavy.log]`;
                    }
                } else {
                    copy[key] = sanitizeLogData(itemVal, `${titleContext}.${key}`, visited);
                }
            }
        }
        visited.delete(val);
        return copy;
    }
    
    return val;
}

function formatData(data, titleContext) {
    const cleanData = sanitizeLogData(data, titleContext);
    switch (true) {
        case cleanData instanceof Error:
            return `${cleanData.stack}`;
        case cleanData instanceof Map:
            return JSON.stringify(Array.from(cleanData.entries()), null, 2);
        case typeof cleanData === 'function':
            return `[Function: ${cleanData.name || 'anonymous'}]`;
        case typeof cleanData === 'string':
            return cleanData;
        default:
            try {
                return JSON.stringify(cleanData, null, 2);
            } catch (e) {
                return `[Unserializable Object: ${e.message}]`;
            }
    }
}

function info(title, data) {
    logging(title, data, 1, "INFO");
}

function warn(title, data) {
    logging(title, data, 1, "WARN");
}

function alert(title, data) {
    logging(title, data, 1, "ALRT");
}

function debug(title, data) {
    const cleanTitle = typeof title === 'string' ? title : "Debug";
    const invalid = ["", null, undefined, "null", "undefined"];
    
    if (invalid.includes(data)) {
        const logMsg = `[${new Date().toLocaleTimeString()}] DBUG | ${cleanTitle}`;
        fs.appendFile(logFileName, logMsg + "\n", (err) => {
            if (err) console.error("Error writing debug log:", err);
        });
        return;
    }

    let fullDataStr = "";
    if (typeof data === 'string') {
        fullDataStr = data;
    } else {
        try {
            fullDataStr = JSON.stringify(data, null, 2);
        } catch (e) {
            fullDataStr = String(data);
        }
    }

    const HEAVY_THRESHOLD = 500;
    if (fullDataStr.length > HEAVY_THRESHOLD) {
        writeHeavyLog(cleanTitle, fullDataStr);
        const logMsg = `[${new Date().toLocaleTimeString()}] DBUG | ${cleanTitle}\nData: [Heavy Payload (${fullDataStr.length} chars) -> see logs_heavy.log]`;
        fs.appendFile(logFileName, logMsg + "\n", (err) => {
            if (err) console.error("Error writing debug log:", err);
        });
    } else {
        const dataFormatted = formatData(data, cleanTitle);
        const logMsg = `[${new Date().toLocaleTimeString()}] DBUG | ${cleanTitle}\nData: ${dataFormatted}`;
        fs.appendFile(logFileName, logMsg + "\n", (err) => {
            if (err) console.error("Error writing debug log:", err);
        });
    }
}

function logging(title, data, color, type) {
    const cleanTitle = typeof title === 'string' ? title : "Data";
    const dataFormatted = formatData(data, cleanTitle);
    const logMessageLine = `[${new Date().toLocaleTimeString()}] ${type} | ${cleanTitle}`;
    const invalid = ["", null, undefined, "null", "undefined"];
    const logMsg = logMessageLine + (!invalid.includes(dataFormatted) ? "\nData: " + dataFormatted : "");

    fs.appendFile(logFileName, logMsg + "\n", (err) => {
        if (err) console.log("Error writing log:", err);
    });

    console.log(logMsg);

    if (sendLogToUI) sendLogToUI(logMsg + "\n");
}

function cleanOldLogs() {
    const maxLogs = 10;

    try {
        fs.readdir(logDir, (err, files) => {
            if (err) return;
            const logFiles = files
                .filter((file) => file.endsWith(".log") && file !== "logs_heavy.log")
                .map((file) => {
                    const fullPath = path.join(logDir, file);
                    try {
                        const stats = fs.statSync(fullPath);
                        return { name: file, time: stats.mtime.getTime() };
                    } catch (err) {
                        return null;
                    }
                })
                .filter(Boolean)
                .sort((a, b) => a.time - b.time);

            if (logFiles.length > maxLogs) {
                logFiles
                    .slice(0, logFiles.length - maxLogs)
                    .forEach((file) =>
                        fs.unlink(path.join(logDir, file.name), () => { })
                    );
            }
        });
    } catch (e) {
        console.error("Error managing log folder:", e);
    }
}

function resetHeavyLogFile() {
    try {
        fs.writeFileSync(heavyLogFileName, `=== Heavy Payloads Log Reset at ${new Date().toISOString()} ===\n`);
    } catch (e) {
        console.error("Error resetting logs_heavy.log:", e);
    }
}

module.exports = {
    info,
    warn,
    alert,
    debug,
    initLogger: (uiSender) => { 
        sendLogToUI = uiSender; 
        cleanOldLogs();
        resetHeavyLogFile();
    },
    getLogFilePath: () => logFileName
};
