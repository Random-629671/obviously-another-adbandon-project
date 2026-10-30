const { exec } = require('child_process');

function killProcessTree(proc) {
    if (!proc || proc.pid === undefined) return;
    const pid = proc.pid;
    if (process.platform === 'win32') {
        exec(`taskkill /F /T /PID ${pid}`, (err) => {
            if (err) {
                try { proc.kill(); } catch (e) {}
            }
        });
    } else {
        try { proc.kill('SIGTERM'); } catch (e) {}
    }
}

module.exports = { killProcessTree };