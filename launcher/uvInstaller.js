const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ROOT_DIR } = require('../utils/config/pythonConfig');
const { log } = require('./log');

const IS_WIN = process.platform === 'win32';

/**
 * Kiểm tra và tự động cài đặt uv / uvx nếu chưa có trên hệ thống
 */
async function verifyUvInstalled() {
    log("Checking uv / uvx installation...");

    const localBin = path.join(os.homedir(), '.local', 'bin');
    const cargoBin = path.join(os.homedir(), '.cargo', 'bin');

    if (fs.existsSync(localBin) && !process.env.PATH.includes(localBin)) {
        process.env.PATH = `${localBin}${path.delimiter}${process.env.PATH}`;
    }
    if (fs.existsSync(cargoBin) && !process.env.PATH.includes(cargoBin)) {
        process.env.PATH = `${cargoBin}${path.delimiter}${process.env.PATH}`;
    }

    const isUvAvailable = () => {
        try {
            const res = spawnSync(IS_WIN ? 'uv.exe' : 'uv', ['--version'], { 
                stdio: 'pipe', 
                encoding: 'utf8',
                shell: IS_WIN 
            });
            return res.status === 0;
        } catch (e) {
            return false;
        }
    };

    if (isUvAvailable()) {
        log("uv / uvx is installed and ready.");
        return;
    }

    log("uv / uvx is missing. Installing Astral uv automatically...");
    try {
        if (IS_WIN) {
            const psCmd = 'irm https://astral.sh/uv/install.ps1 | iex';
            await new Promise((resolve, reject) => {
                const ps = spawn('powershell', ['-ExecutionPolicy', 'ByPass', '-c', psCmd], {
                    stdio: 'inherit',
                    cwd: ROOT_DIR
                });
                ps.on('close', code => code === 0 ? resolve() : reject(new Error(`PowerShell uv install failed with code ${code}`)));
                ps.on('error', err => reject(err));
            });
        } else {
            await new Promise((resolve, reject) => {
                const sh = spawn('sh', ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh'], {
                    stdio: 'inherit',
                    cwd: ROOT_DIR
                });
                sh.on('close', code => code === 0 ? resolve() : reject(new Error(`uv install failed with code ${code}`)));
                sh.on('error', err => reject(err));
            });
        }

        if (fs.existsSync(localBin) && !process.env.PATH.includes(localBin)) {
            process.env.PATH = `${localBin}${path.delimiter}${process.env.PATH}`;
        }
        if (fs.existsSync(cargoBin) && !process.env.PATH.includes(cargoBin)) {
            process.env.PATH = `${cargoBin}${path.delimiter}${process.env.PATH}`;
        }

        log("uv / uvx installed successfully.");
    } catch (err) {
        log(`Failed to auto-install uv: ${err.message}. MCP servers using uvx might fail.`);
    }
}

module.exports = { verifyUvInstalled };