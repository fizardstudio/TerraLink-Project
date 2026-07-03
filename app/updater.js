const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');
const state = require('./state');
const { log } = require('./logger');

function getLocalTerralinkVersion() {
    const logDir = path.join(app.getPath('userData'), 'logs');
    const logFile = path.join(logDir, 'resolve-debug.log');
    try {
        if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    } catch(e){}

    if (process.env.TERRALINK_ACTIVE_VERSION) {
        try {
            fs.appendFileSync(logFile, `[VERSION-DEBUG] getLocalTerralinkVersion returning active env: ${process.env.TERRALINK_ACTIVE_VERSION}\n`);
        } catch(e){}
        return process.env.TERRALINK_ACTIVE_VERSION;
    }
    try {
        const pkgPath = path.join(__dirname, '../package.json');
        const pkgContent = fs.readFileSync(pkgPath, 'utf-8');
        const pkg = JSON.parse(pkgContent);
        try {
            fs.appendFileSync(logFile, `[VERSION-DEBUG] getLocalTerralinkVersion pkgPath: ${pkgPath}, resolved __dirname: ${__dirname}, read version: ${pkg.version}\n`);
        } catch(e){}
        return pkg.version || '1.0.0';
    } catch (e) {
        try {
            fs.appendFileSync(logFile, `[VERSION-DEBUG] getLocalTerralinkVersion failed: ${e.message}\n`);
        } catch(e){}
        return '1.0.0';
    }
}

function isNewerVersion(remote, local) {
    const rParts = remote.split('.').map(Number);
    const lParts = local.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        if (rParts[i] > lParts[i]) return true;
        if (rParts[i] < lParts[i]) return false;
    }
    return false;
}

function downloadFileHelper(url, destPath, onProgress) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(destPath);
        
        const getUrl = (targetUrl) => {
            const req = https.get(targetUrl, { rejectUnauthorized: false }, (res) => {
                if (res.statusCode === 301 || res.statusCode === 302) {
                    getUrl(res.headers.location);
                    return;
                }
                if (res.statusCode !== 200) {
                    file.close();
                    reject(new Error(`Server returned HTTP ${res.statusCode}`));
                    return;
                }
                
                const totalSize = parseInt(res.headers['content-length'], 10) || 0;
                let downloadedSize = 0;
                
                res.on('data', (chunk) => {
                    downloadedSize += chunk.length;
                    if (onProgress) onProgress(downloadedSize, totalSize);
                });
                
                res.pipe(file);
                
                file.on('finish', () => {
                    file.close();
                    resolve();
                });
            });
            
            req.on('error', (err) => {
                file.close();
                try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
                reject(err);
            });
            
            req.end();
        };
        
        getUrl(url);
    });
}

function getFileSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (data) => hash.update(data));
        stream.on('end', () => resolve(hash.digest('hex')));
        stream.on('error', (err) => reject(err));
    });
}

function extractZipHelper(zipPath, destPath) {
    return new Promise((resolve, reject) => {
        const { exec } = require('child_process');
        fs.mkdirSync(destPath, { recursive: true });
        
        const normalizedZip = zipPath.replace(/\\/g, '/');
        const normalizedDest = destPath.replace(/\\/g, '/');
        
        const cmd = `powershell -NoProfile -Command "Expand-Archive -Path '${normalizedZip}' -DestinationPath '${normalizedDest}' -Force"`;
        exec(cmd, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(stderr || err.message));
            } else {
                resolve();
            }
        });
    });
}

async function executeHotUpdate(updateInfo) {
    const version = updateInfo.version;
    const downloadUrl = updateInfo.hot_update_url;
    const expectedChecksum = updateInfo.checksum || '';
    
    const userDataPath = app.getPath('userData');
    const tempDir = path.join(userDataPath, 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    
    const zipPath = path.join(tempDir, `update-${version}.zip`);
    const updatesDir = path.join(userDataPath, 'updates');
    const destDir = path.join(updatesDir, version);
    
    const sendProgress = (stateName, data = {}) => {
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.webContents.send('update-progress', { state: stateName, ...data });
        }
    };
    
    try {
        log(`[UPDATE-FLOW] Starting download from: ${downloadUrl}`);
        
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.setBrowserView(null);
        }
        
        sendProgress('downloading', { percent: 0, downloaded: 0, total: 0 });
        
        await downloadFileHelper(downloadUrl, zipPath, (downloaded, total) => {
            sendProgress('downloading', {
                percent: total > 0 ? (downloaded / total) : 0,
                downloaded,
                total
            });
        });
        
        log('[UPDATE-FLOW] Download complete. Verifying checksum...');
        sendProgress('verifying');
        
        if (expectedChecksum) {
            const actualChecksum = await getFileSha256(zipPath);
            if (actualChecksum !== expectedChecksum.toLowerCase()) {
                throw new Error(`Checksum mismatch! Expected: ${expectedChecksum}, got: ${actualChecksum}`);
            }
        }
        
        log('[UPDATE-FLOW] Checksum verified. Extracting to:', destDir);
        sendProgress('extracting');
        
        await extractZipHelper(zipPath, destDir);
        
        const activeManifest = path.join(updatesDir, 'active_version.json');
        fs.writeFileSync(activeManifest, JSON.stringify({ version }, null, 2));
        
        log('[UPDATE-FLOW] Hot-update complete!');
        sendProgress('completed');
        
        try {
            fs.unlinkSync(zipPath);
        } catch(e){}
        
                const choice = dialog.showMessageBoxSync(state.mainWindow, {
            type: 'info',
            buttons: ['Restart Sekarang', 'Nanti'],
            defaultId: 0,
            title: 'Pembaruan Berhasil',
            message: `Terralink versi ${version} berhasil diunduh.`,
            detail: 'Aplikasi perlu direstart untuk menerapkan pembaruan.'
        });
        
        if (choice === 0) {
            app.relaunch();
            app.exit(0);
        } else {
            const { getWindowState } = require('./window-manager');
            const mainState = getWindowState(state.mainWindow);
            if (state.mainWindow && !state.mainWindow.isDestroyed() && mainState && mainState.activeTabId && mainState.tabs[mainState.activeTabId]) {
                state.mainWindow.setBrowserView(mainState.tabs[mainState.activeTabId].view);
            }
        }
    } catch (err) {
        log(`[UPDATE-FLOW] Error during hot-update: ${err.message}`);
        sendProgress('error', { message: err.message });
        
        const { getWindowState } = require('./window-manager');
        const mainState = getWindowState(state.mainWindow);
        if (state.mainWindow && !state.mainWindow.isDestroyed() && mainState && mainState.activeTabId && mainState.tabs[mainState.activeTabId]) {
            state.mainWindow.setBrowserView(mainState.tabs[mainState.activeTabId].view);
        }
        
        try {
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
        } catch(e){}
    }
}

function checkTerralinkUpdates() {
    const currentVersion = getLocalTerralinkVersion();
    log(`[UPDATE-CHECK] Local Terralink version: ${currentVersion}`);
    
    const updateUrl = 'https://raw.githubusercontent.com/fizardstudio/terralink-updates/main/update.json';
    
    const req = https.get(updateUrl, { timeout: 5000, rejectUnauthorized: false }, (res) => {
        if (res.statusCode !== 200) {
            log(`[UPDATE-CHECK] No update manifest found on GitHub (HTTP ${res.statusCode})`);
            return;
        }
        
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', async () => {
            try {
                const updateInfo = JSON.parse(body);
                if (updateInfo && updateInfo.version && isNewerVersion(updateInfo.version, currentVersion)) {
                    log(`[UPDATE-CHECK] New version available: ${updateInfo.version}`);
                    if (updateInfo.hot_update_url) {
                        await executeHotUpdate(updateInfo);
                    }
                } else {
                    log('[UPDATE-CHECK] Terralink is up to date.');
                }
            } catch (err) {
                log(`[UPDATE-CHECK] Failed to parse update JSON: ${err.message}`);
            }
        });
    });
    
    req.on('error', (err) => {
        log(`[UPDATE-CHECK] Error checking updates: ${err.message}`);
    });
}

module.exports = {
    getLocalTerralinkVersion,
    isNewerVersion,
    downloadFileHelper,
    getFileSha256,
    extractZipHelper,
    executeHotUpdate,
    checkTerralinkUpdates
};
