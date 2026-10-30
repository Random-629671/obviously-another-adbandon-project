const { spawn } = require('child_process');
const path = require('path');
const { ROOT_DIR } = require('../utils/config/pythonConfig');
const { log } = require('./log');

function runCmd(cmd, args, cwd = ROOT_DIR, env = process.env) {
    return new Promise((resolve, reject) => {
        log(`Running: ${path.basename(cmd)} ${args.join(' ')}`);
        
        const proc = spawn(cmd, args, { 
            stdio: 'inherit', 
            cwd, 
            env, 
            shell: false 
        });

        proc.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`Command exited with code ${code}`));
        });
        
        proc.on('error', err => reject(err));
    });
}

module.exports = { runCmd };