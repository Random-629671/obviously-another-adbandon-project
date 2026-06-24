// File: utils/logger.js
const fs = require("fs");
const path = require("path");

const startDate = new Date();
const formattedDate = `${startDate.getFullYear()}-${(startDate.getMonth() + 1).toString().padStart(2, "0")}-${startDate.getDate().toString().padStart(2, "0")}`;
const formattedTime = `${startDate.getHours().toString().padStart(2, "0")}-${startDate.getMinutes().toString().padStart(2, "0")}-${startDate.getSeconds().toString().padStart(2, "0")}`;
const logDir = path.join(__dirname, '..', 'data', 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFileName = path.join(logDir, `logs_${formattedDate}_${formattedTime}.log`);

let sendLogToUI = null;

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
    const dataFormatted = formatData(data);
    const titlePart = (title !== null && title !== undefined) ? title : "Debug below";
    const logMessageLine = `[${new Date().toLocaleTimeString()}] DBUG | ${titlePart}`;
    const invalid = ["", null, undefined, "null", "undefined"];
    const logMsg = logMessageLine + (!invalid.includes(dataFormatted) ? "\nData: " + dataFormatted : "");

    fs.appendFile(logFileName, logMsg + "\n", (err) => {
        if (err) {
            console.error("Error writing debug log:", err);
        }
    });
}

function formatData(data) {
    switch (true) {
        case data instanceof Error:
            return `${data.stack}`;
        case data instanceof Map:
            return JSON.stringify(Array.from(data.entries()), null, 2);
        case typeof data === 'function':
            return `[Function: ${data.name || 'anonymous'}]`;
        case typeof data === 'string':
            return data;
        default:
            try {
                return JSON.stringify(data, null, 2);
            } catch (e) {
                return `[Unserializable Object: ${e.message}]`;
            }
    }
}

function logging(title, data, color, type) {
    const dataFormatted = formatData(data);
    const titlePart = (title !== null && title !== undefined) ? title : "Data below";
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

    // Dọn dẹp log cũ
    try {
        fs.readdir(path.join(__dirname, "..", "data", "logs"), (err, files) => {
            if (err) return;
            const logFiles = files
                .filter((file) => file.endsWith(".log"))
                .map((file) => {
                    const fullPath = path.join(__dirname, "..", "data", "logs", file);
                    try {
                        const stats = fs.statSync(fullPath);
                        return { name: file, time: stats.mtime.getTime() };
                    } catch (err) {
                        return null;
                    }
                })
                .filter(Boolean)
                .sort((a, b) => a.time - b.time);

            if (logFiles.length > 10) {
                logFiles
                    .slice(0, logFiles.length - 10)
                    .forEach((file) =>
                        fs.unlink(path.join(__dirname, "..", "data", "logs", file.name), () => { })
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
    debug, // Xuất bản hàm mới
    initLogger: (uiSender) => { sendLogToUI = uiSender; },
    getLogFilePath: () => logFileName
};