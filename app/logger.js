const fs = require('fs');
const path = require('path');

let logFile = null;

function initLogger(userDataDir) {
    const logsDir = path.join(userDataDir, 'logs');
    if (!fs.existsSync(logsDir)) {
        fs.mkdirSync(logsDir, { recursive: true });
    }
    logFile = path.join(logsDir, 'main.log');
}

const log = (...a) => {
    const msg = `[${new Date().toISOString()}] ${a.join(' ')}\n`;
    console.log(...a);
    if (logFile) {
        try {
            fs.appendFileSync(logFile, msg);
        } catch (e) {}
    }
};

module.exports = {
    initLogger,
    log
};
