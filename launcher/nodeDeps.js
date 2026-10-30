const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('../utils/config/pythonConfig');
const { log } = require('./log');

async function verifyNodeModules() {
    log("Verifying Node modules...");
    if (!fs.existsSync(path.join(ROOT_DIR, 'node_modules'))) return false;
    
    try {
        require.resolve('electron');
        require.resolve('fs-extra'); 
        return true;
    } catch (e) {
        log("Node modules missing or broken.");
        return false;
    }
}

async function ensureNodeModules() {
    if (!(await verifyNodeModules())) {
        log("Installing Node modules...");
        await new Promise((resolve, reject) => {
            const npm = spawn('npm', ['install'], { stdio: 'inherit', cwd: ROOT_DIR, shell: true });
            npm.on('close', code => code === 0 ? resolve() : reject(new Error('npm install failed')));
        });
    }
}

module.exports = { verifyNodeModules, ensureNodeModules };