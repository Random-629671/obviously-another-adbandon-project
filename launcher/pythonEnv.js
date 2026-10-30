const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { PYTHON_PATH, VENV_PATH, ROOT_DIR } = require('../utils/config/pythonConfig');
const { log } = require('./log');
const { runCmd } = require('./cmdRunner');

const IS_WIN = process.platform === 'win32';
const CONFIG_CACHE_FILE = path.join(VENV_PATH, 'installed_config.txt');

/**
 * Tự động tìm kiếm lệnh Python hệ thống hợp lệ đang hoạt động
 */
function findSystemPython() {
    const candidates = IS_WIN ? ['python', 'py -3', 'py', 'python3'] : ['python3', 'python'];
    for (const cmd of candidates) {
        try {
            const parts = cmd.split(' ');
            const bin = parts[0];
            const args = parts.slice(1).concat(['--version']);
            const res = spawnSync(bin, args, { stdio: 'pipe', encoding: 'utf8' });
            if (res.status === 0) {
                return cmd;
            }
        } catch (e) {}
    }
    return null;
}

/**
 * Lấy thông tin chi tiết về đường dẫn gốc và executable của Python hệ thống
 */
function getSystemPythonInfo(systemPyCmd) {
    try {
        const parts = systemPyCmd.split(' ');
        const bin = parts[0];
        const script = 'import sys, json; print(json.dumps({"base_prefix": sys.base_prefix, "executable": sys.executable}))';
        const args = parts.slice(1).concat(['-c', script]);
        const res = spawnSync(bin, args, { stdio: 'pipe', encoding: 'utf8' });
        if (res.status === 0 && res.stdout) {
            return JSON.parse(res.stdout.trim());
        }
    } catch (e) {}
    return null;
}

/**
 * Kiểm tra xem Python trong .venv có thực sự thực thi được không
 */
function isVenvValid() {
    if (!fs.existsSync(VENV_PATH) || !fs.existsSync(PYTHON_PATH)) {
        return false;
    }
    try {
        const res = spawnSync(PYTHON_PATH, ['--version'], { stdio: 'pipe', encoding: 'utf8' });
        return res.status === 0;
    } catch (e) {
        return false;
    }
}

/**
 * Tự động sửa tệp pyvenv.cfg để cứu lại .venv cũ khi Python gốc bị đổi đường dẫn
 */
function tryRepairVenv(systemPyInfo) {
    const cfgPath = path.join(VENV_PATH, 'pyvenv.cfg');
    if (!fs.existsSync(cfgPath) || !systemPyInfo || !systemPyInfo.base_prefix) {
        return false;
    }

    try {
        log("Đang cố gắng tự động sửa 'pyvenv.cfg' để giữ lại các thư viện đã cài đặt...");
        const content = fs.readFileSync(cfgPath, 'utf8');
        const lines = content.split(/\r?\n/);
        let homeFound = false;
        let execFound = false;

        const newLines = lines.map(line => {
            const trimmed = line.trim();
            if (trimmed.startsWith('home =') || trimmed.startsWith('home=')) {
                homeFound = true;
                return `home = ${systemPyInfo.base_prefix}`;
            }
            if (trimmed.startsWith('executable =') || trimmed.startsWith('executable=')) {
                execFound = true;
                return `executable = ${systemPyInfo.executable}`;
            }
            return line;
        });

        if (!homeFound) {
            newLines.unshift(`home = ${systemPyInfo.base_prefix}`);
        }
        if (!execFound && systemPyInfo.executable) {
            newLines.push(`executable = ${systemPyInfo.executable}`);
        }

        fs.writeFileSync(cfgPath, newLines.join('\r\n'), 'utf8');

        return isVenvValid();
    } catch (err) {
        log(`Không thể ghi đè pyvenv.cfg: ${err.message}`);
        return false;
    }
}

/**
 * Tạo mới môi trường ảo Python .venv
 */
async function createFreshVenv(systemPy) {
    if (fs.existsSync(VENV_PATH)) {
        fs.rmSync(VENV_PATH, { recursive: true, force: true });
    }
    log("Creating fresh Python Venv...");

    if (fs.existsSync(CONFIG_CACHE_FILE)) {
        try { fs.unlinkSync(CONFIG_CACHE_FILE); } catch (e) {}
    }

    const pyParts = systemPy.split(' ');
    const pyBin = pyParts[0];
    const pyArgs = pyParts.slice(1).concat(['-m', 'venv', '.venv']);
    await runCmd(pyBin, pyArgs, ROOT_DIR);
    log("Python Venv created successfully.");
}

/**
 * Đảm bảo .venv khả dụng và hoạt động được
 */
async function ensurePythonVenv() {
    const systemPy = findSystemPython();
    if (!systemPy) {
        throw new Error("Không tìm thấy Python hợp lệ trên hệ thống. Vui lòng cài đặt Python (3.10+) và tích chọn 'Add Python to PATH'.");
    }
    const systemPyInfo = getSystemPythonInfo(systemPy);

    let venvReady = isVenvValid();

    if (!venvReady && fs.existsSync(VENV_PATH)) {
        log("Phát hiện .venv bị lệch đường dẫn base Python. Đang tiến hành sửa chữa...");
        const repaired = tryRepairVenv(systemPyInfo);
        if (repaired) {
            log("Đã sửa chữa thành công pyvenv.cfg! Giữ nguyên toàn bộ thư viện đã cài đặt.");
            venvReady = true;
        } else {
            log("Sửa chữa .venv không thành công (khác phiên bản Python). Sẽ tạo mới .venv...");
        }
    }

    if (!venvReady) {
        await createFreshVenv(systemPy);
    }
}

module.exports = {
    findSystemPython,
    getSystemPythonInfo,
    isVenvValid,
    tryRepairVenv,
    createFreshVenv,
    ensurePythonVenv,
    CONFIG_CACHE_FILE
};