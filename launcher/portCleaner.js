const { exec } = require('child_process');

const IS_WIN = process.platform === 'win32';

/**
 * Giải phóng cổng bất đồng bộ hoàn toàn (Non-blocking Port Clearance)
 */
function clearPort(portInput) {
    const port = parseInt(portInput);
    if (!port || isNaN(port) || port <= 0) return Promise.resolve();

    return new Promise((resolve) => {
        if (IS_WIN) {
            exec(`netstat -ano | findstr :${port}`, (err, stdout) => {
                if (err || !stdout) return resolve();
                const lines = stdout.split('\n');
                const killPromises = [];
                for (const line of lines) {
                    const parts = line.trim().split(/\s+/);
                    if (parts.length >= 5) {
                        const pid = parts[parts.length - 1];
                        if (parseInt(pid) > 0) {
                            killPromises.push(new Promise((res) => {
                                exec(`taskkill /F /PID ${pid}`, () => res());
                            }));
                        }
                    }
                }
                Promise.all(killPromises).then(() => resolve());
            });
        } else {
            exec(`lsof -t -i:${port}`, (err, stdout) => {
                if (err || !stdout) return resolve();
                const pids = stdout.trim();
                if (pids) {
                    exec(`kill -9 ${pids.replace(/\n/g, ' ')}`, () => resolve());
                } else {
                    resolve();
                }
            });
        }
    });
}

module.exports = { clearPort };