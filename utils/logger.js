/**
 * utils/logger.js
 * Module ghi nhật ký thông minh và dọn dẹp dung lượng tệp log
 *
 * [CONSTANT EXTERNALIZATION H] Dynamic loading from projectConstants.json
 */

const fs = require("fs");
const path = require("path");

const startDate = new Date();
const formattedDate = `${startDate.getFullYear()}-${(startDate.getMonth() + 1).toString().padStart(2, "0")}-${startDate.getDate().toString().padStart(2, "0")}`;
const formattedTime = `${startDate.getHours().toString().padStart(2, "0")}-${startDate.getMinutes().toString().padStart(2, "0")}-${startDate.getSeconds().toString().padStart(2, "0")}`;
const logDir = path.join(__dirname, '..', 'data', 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFileName = path.join(logDir, `logs_${formattedDate}_${formattedTime}.log`);

let sendLogToUI = null;

function sanitizeLogData(val, visited = new Set()) {
    if (val === null || val === undefined) return val;
    if (val instanceof Error) return val; 
    
    const threshold = 500;
    const maxStringLength = 1000; // Giới hạn chiều dài ký tự tối đa của chuỗi nội dung khi log

    if (typeof val === 'string') {
        if (val.length > threshold && !val.includes(' ')) {
            if (val.startsWith('data:') || /^[A-Za-z0-9+/=]+$/.test(val.substring(0, 100))) {
                return `[Base64 Data Truncated, Length: ${val.length}]`;
            }
        }
        if (val.length > maxStringLength) {
            return val.substring(0, maxStringLength) + `... [Truncated, original length: ${val.length}]`;
        }
        return val;
    }
    
    if (typeof val === 'object') {
        if (visited.has(val)) {
            return '[Circular Reference Blocked]';
        }
        visited.add(val);

        if (Array.isArray(val)) {
            const maxElements = 15; // Giới hạn số lượng phần tử tối đa ghi nhận trong mảng
            if (val.length > maxElements) {
                const cleanedArr = val.slice(0, maxElements).map(item => sanitizeLogData(item, visited));
                cleanedArr.push(`... [and ${val.length - maxElements} more elements truncated]`);
                visited.delete(val);
                return cleanedArr;
            }
            const cleanedArr = val.map(item => sanitizeLogData(item, visited));
            visited.delete(val);
            return cleanedArr;
        }
        
        const copy = {};
        for (const key in val) {
            if (Object.prototype.hasOwnProperty.call(val, key)) {
                // Rút gọn các thuộc tính chứa payload text/base64 dung lượng lớn trong object
                if ((key === 'data' || key === 'text' || key === 'content' || key === 'systemInstruction') && typeof val[key] === 'string' && val[key].length > threshold) {
                    if (val[key].length > threshold && !val[key].includes(' ')) {
                        copy[key] = `[Base64 Data Truncated, Length: ${val[key].length}]`;
                    } else {
                        copy[key] = val[key].substring(0, maxStringLength) + `... [Text Truncated, Length: ${val[key].length}]`;
                    }
                } else {
                    copy[key] = sanitizeLogData(val[key], visited);
                }
            }
        }
        visited.delete(val);
        return copy;
    }
    
    return val;
}

function formatData(data) {
    const cleanData = sanitizeLogData(data);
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
    const cleanTitle = typeof title === 'string' ? sanitizeLogData(title) : title;
    const dataFormatted = formatData(data);
    const titlePart = (cleanTitle !== null && cleanTitle !== undefined) ? cleanTitle : "Debug below";
    const logMessageLine = `[${new Date().toLocaleTimeString()}] DBUG | ${titlePart}`;
    const invalid = ["", null, undefined, "null", "undefined"];
    const logMsg = logMessageLine + (!invalid.includes(dataFormatted) ? "\nData: " + dataFormatted : "");

    fs.appendFile(logFileName, logMsg + "\n", (err) => {
        if (err) {
            console.error("Error writing debug log:", err);
        }
    });
}

function logging(title, data, color, type) {
    const cleanTitle = typeof title === 'string' ? sanitizeLogData(title) : title;
    const dataFormatted = formatData(data);
    const titlePart = (cleanTitle !== null && cleanTitle !== undefined) ? cleanTitle : "Data below";
    const logMessageLine = `[${new Date().toLocaleTimeString()}] ${type} | ${titlePart}`;
    const invalid = ["", null, undefined, "null", "undefined"];
    const logMsg = logMessageLine + (!invalid.includes(dataFormatted) ? "\nData: " + dataFormatted : "");

    fs.appendFile(logFileName, logMsg + "\n", (err) => {
        if (err) {
            console.log("Error writing log:", err);
        }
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
                .filter((file) => file.endsWith(".log"))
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

module.exports = {
    info,
    warn,
    alert,
    debug,
    initLogger: (uiSender) => { 
        sendLogToUI = uiSender; 
        cleanOldLogs();
    },
    getLogFilePath: () => logFileName
};
