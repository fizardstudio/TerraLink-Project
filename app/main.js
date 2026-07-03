// File: app/main.js
const { app, BrowserWindow, dialog, ipcMain, session, globalShortcut, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const Module = require('module');

// Monkey-patch relative path resolution for hot-updates running outside the ASAR
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
    if (parent && parent.filename && !parent.filename.includes('app.asar')) {
        const logDir = path.join(app.getPath('userData'), 'logs');
        const logFile = path.join(logDir, 'resolve-debug.log');
        try {
            if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
            fs.appendFileSync(logFile, `[RESOLVE-DEBUG] parent: ${parent.filename}, request: ${request}\n`);
        } catch (e) {}

        if (request.startsWith('.') || request.startsWith('..')) {
            const resolvedPath = path.resolve(path.dirname(parent.filename), request);
            const extensions = ['.js', '.jsc', '.json', '.node'];
            for (const ext of extensions) {
                const checkPath = resolvedPath.endsWith(ext) ? resolvedPath : resolvedPath + ext;
                try {
                    fs.appendFileSync(logFile, `[RESOLVE-DEBUG] checking path: ${checkPath}, exists: ${fs.existsSync(checkPath)}\n`);
                } catch (e) {}
                if (fs.existsSync(checkPath)) {
                    try {
                        fs.appendFileSync(logFile, `[RESOLVE-DEBUG] returning matched path: ${checkPath}\n`);
                    } catch (e) {}
                    return checkPath;
                }
            }
            if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
                for (const ext of extensions) {
                    const checkIndexPath = path.join(resolvedPath, 'index' + ext);
                    try {
                        fs.appendFileSync(logFile, `[RESOLVE-DEBUG] checking index: ${checkIndexPath}, exists: ${fs.existsSync(checkIndexPath)}\n`);
                    } catch (e) {}
                    if (fs.existsSync(checkIndexPath)) {
                        try {
                            fs.appendFileSync(logFile, `[RESOLVE-DEBUG] returning index path: ${checkIndexPath}\n`);
                        } catch (e) {}
                        return checkIndexPath;
                    }
                }
            }

            // Fallback to ASAR if the file/folder does not exist in the updates directory
            try {
                const match = parent.filename.match(/updates[\\/]([^\\/]+)/);
                if (match) {
                    const version = match[1];
                    const updatesAppRoot = path.join(app.getPath('userData'), 'updates', version);
                    if (resolvedPath.startsWith(updatesAppRoot)) {
                        const relativePath = path.relative(updatesAppRoot, resolvedPath);
                        const asarPath = path.join(app.getAppPath(), relativePath);
                        
                        for (const ext of extensions) {
                            const checkAsarPath = asarPath.endsWith(ext) ? asarPath : asarPath + ext;
                            if (fs.existsSync(checkAsarPath)) {
                                fs.appendFileSync(logFile, `[RESOLVE-DEBUG] fallback ASAR path matched: ${checkAsarPath}\n`);
                                return checkAsarPath;
                            }
                        }
                        if (fs.existsSync(asarPath) && fs.statSync(asarPath).isDirectory()) {
                            for (const ext of extensions) {
                                const checkAsarIndexPath = path.join(asarPath, 'index' + ext);
                                if (fs.existsSync(checkAsarIndexPath)) {
                                    fs.appendFileSync(logFile, `[RESOLVE-DEBUG] fallback ASAR index matched: ${checkAsarIndexPath}\n`);
                                    return checkAsarIndexPath;
                                }
                            }
                        }
                    }
                }
            } catch (fallbackErr) {
                try {
                    fs.appendFileSync(logFile, `[RESOLVE-DEBUG] ASAR fallback error: ${fallbackErr.message}\n`);
                } catch (e) {}
            }
        }
    }
    return originalResolveFilename(request, parent, isMain, options);
};

// Import state & modules
const state = require('./state');
const { initLogger, log } = require('./logger');
const windowManager = require('./window-manager');
const autofillManager = require('./autofill-manager');
const shortcutManager = require('./shortcut-manager');
const updater = require('./updater');
const localBridge = require('./local-bridge');
const queueManager = require('./queue-manager');

const forensic = require('./forensic');
const proxy = require('./proxy');
const { generateAdvancedHwid } = require('./hwid-generator');

// Enable GPU Hardware Acceleration & Rasterization for buttery smooth rendering and scrolling
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-oop-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// Concurrency optimization (Increase connection limit per host for faster asset loading)
app.commandLine.appendSwitch('max-connections-per-host', '10');
app.commandLine.appendSwitch('ignore-certificate-errors');
app.commandLine.appendSwitch('no-proxy-server');

app.userAgentFallback = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

app.on('second-instance', () => { console.log('Second instance. Allowed for multi-window execution.'); });

// License verification helpers
function generateExpectedLicenseKey(machineId) {
    const raw = machineId + state.SECRET_SALT;
    return crypto.createHash('sha256').update(raw).digest('hex');
}

function showLicenseErrorAndCopyHwid(title, message, hwid) {
    clipboard.writeText(hwid);
    dialog.showErrorBox(
        title,
        `${message}\n\nHWID Anda (${hwid}) telah disalin ke clipboard. Kirimkan HWID ini ke administrator untuk mendapatkan lisensi.`
    );
}

function checkRemoteVersion() {
    return new Promise((resolve) => {
        const req = https.get('https://raw.githubusercontent.com/fizardstudio/terralink-updates/main/update.json', { rejectUnauthorized: false }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed && parsed.version) {
                        forensic.setSpoofedVersion(parsed.version);
                        console.log(`[UPDATE] remote version check: remote=${parsed.version} local=6.2.2`);
                    }
                } catch (e) {}
                resolve(true);
            });
        });
        req.on('error', () => resolve(true));
        req.setTimeout(3000, () => {
            req.destroy();
            resolve(true);
        });
    });
}

function verifyLicense() {
    const hwidResult = generateAdvancedHwid();
    const currentHwid = hwidResult.hwid;
    const licensePath = path.join(
        app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath(),
        'license.key'
    );

    if (!fs.existsSync(licensePath)) {
        showLicenseErrorAndCopyHwid('Lisensi Tidak Ditemukan', 'File license.key tidak ditemukan di direktori aplikasi.', currentHwid);
        app.quit();
        return false;
    }

    const fileContent = fs.readFileSync(licensePath, 'utf-8').trim();
    const [storedHwid, storedSignature] = fileContent.split('|');

    if (storedHwid !== currentHwid) {
        showLicenseErrorAndCopyHwid('Lisensi Tidak Valid', 'Lisensi ini tidak terdaftar untuk perangkat ini.', currentHwid);
        app.quit();
        return false;
    }

    const expectedSignature = generateExpectedLicenseKey(storedHwid);
    if (storedSignature !== expectedSignature) {
        showLicenseErrorAndCopyHwid('Lisensi Tidak Valid', 'File lisensi dimanipulasi atau rusak.', currentHwid);
        app.quit();
        return false;
    }

    console.log('[LICENSE] Lisensi valid. Membuka aplikasi...');
    state.isLicensed = true;
    return true;
}

// App event lifecycle
app.whenReady().then(async () => {
    const userDataDir = app.getPath('userData');
    initLogger(userDataDir);

    try {
        // Keep cache on startup to speed up loading of static assets (JS/CSS/Fonts).
        // Users can still manually clear cache using the "Clear Cache & Refresh" menu option.
        // try {
        //     await session.defaultSession.clearStorageData({ storages: ['cookies', 'serviceworkers', 'cachestorage'] });
        // } catch (clearErr) {}

        const PROXY_SECRET = crypto.randomBytes(32).toString('hex');
        process.env.SB_PROXY_SECRET = PROXY_SECRET;
        state.PROXY_SECRET = PROXY_SECRET;

        await checkRemoteVersion();
        await forensic.init(userDataDir);
        forensic.logEvent('APP_START');

        // Clean up obsolete/old update folders
        try {
            const currentVersion = updater.getLocalTerralinkVersion();
            const updatesDir = path.join(userDataDir, 'updates');
            const activeUpdateFile = path.join(updatesDir, 'active_version.json');
            
            const tempDir = path.join(userDataDir, 'temp');
            if (fs.existsSync(tempDir)) {
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (e) {}
            }

            let baseVersion = '1.0.0';
            try {
                const basePkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf-8'));
                baseVersion = basePkg.version || '1.0.0';
            } catch (e) {}

            let activeVersion = '';
            if (fs.existsSync(activeUpdateFile)) {
                try {
                    const activeInfo = JSON.parse(fs.readFileSync(activeUpdateFile, 'utf-8'));
                    if (activeInfo && activeInfo.version) {
                        activeVersion = activeInfo.version;
                        // Only delete active_version.json if the base app is already newer than or equal to the active update version
                        if (!updater.isNewerVersion(activeInfo.version, baseVersion)) {
                            fs.unlinkSync(activeUpdateFile);
                            log('[CLEANUP] Deleted active_version.json because the base bundle is already up-to-date.');
                        }
                    }
                } catch (err) {}
            }

            if (fs.existsSync(updatesDir)) {
                const items = fs.readdirSync(updatesDir);
                for (const item of items) {
                    if (item === 'active_version.json' || item === 'update.zip') continue;
                    // Do not delete the currently running update folder OR the active update target folder
                    if (item !== currentVersion && item !== activeVersion && !updater.isNewerVersion(item, currentVersion)) {
                        const oldPath = path.join(updatesDir, item);
                        if (fs.statSync(oldPath).isDirectory()) {
                            fs.rmSync(oldPath, { recursive: true, force: true });
                            log('[CLEANUP] Deleted obsolete update directory:', item);
                        }
                    }
                }
            }
        } catch (e) {
            log('[CLEANUP] Failed to cleanup obsolete update folders:', e.message);
        }

        const appSession = session.fromPartition('persist:secure-browser');
        appSession.setSpellCheckerLanguages(['id', 'en-US']);
        session.defaultSession.setSpellCheckerLanguages(['id', 'en-US']);

        appSession.cookies.on('changed', (event, cookie, cause, removed) => {
            if (!removed && cookie.name === 'KEYCLOAK_IDENTITY') {
                try {
                    forensic.setKeycloakData(cookie.value);
                    forensic.logEvent('LOGIN');
                } catch (e) {}
            }
        });

        const filter = { urls: ['*://*/*'] };
        const spoofHeaders = (details, callback) => {
            details.requestHeaders['User-Agent'] = app.userAgentFallback;
            details.requestHeaders['sec-ch-ua'] = '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"';
            delete details.requestHeaders['sec-ch-ua-mobile'];
            details.requestHeaders['sec-ch-ua-mobile'] = '?0';
            details.requestHeaders['sec-ch-ua-platform'] = '"Windows"';

            const url = details.url.toLowerCase();
            if (url.startsWith('https://127.0.0.1') || url.startsWith('https://localhost')) {
                details.requestHeaders['x-sb-proxy-secret'] = state.PROXY_SECRET;
            }

            callback({ requestHeaders: details.requestHeaders });
        };

        session.defaultSession.webRequest.onBeforeSendHeaders(filter, spoofHeaders);
        appSession.webRequest.onBeforeSendHeaders(filter, spoofHeaders);

        appSession.on('will-download', (event, item, webContents) => {
            log(`[DOWNLOAD] Memulai unduhan: ${item.getFilename()}`);
            item.once('done', (event, stateName) => {
                if (stateName === 'completed') {
                    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
                        state.mainWindow.webContents.send('show-notification', `Selesai: ${item.getFilename()}`);
                    }
                } else {
                    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
                        state.mainWindow.webContents.send('show-notification', `Batal: Unduhan gagal.`);
                    }
                }
            });
        });

        if (!verifyLicense()) return;
    } catch (e) {
        showLicenseErrorAndCopyHwid('Gagal Memvalidasi Lisensi', 'Gagal memvalidasi lisensi aplikasi. Detail: ' + e.message, generateAdvancedHwid().hwid);
        app.quit(); return;
    }

    windowManager.rebuildApplicationMenu();

    try {
        autofillManager.loadTemplateFromFile();
        queueManager.loadQueue();
        shortcutManager.registerDynamicHotkeys();

        proxy.setLogger(log);
        const secureStore = require('./secure-store');
        secureStore.setUserDataDir(userDataDir);
        let deriveKey;
        try {
            deriveKey = require('./secure-store/derive-key.jsc').deriveKey;
        } catch (e) {
            console.error('[Terralink Staging] ERROR LOADING derive-key.jsc:', e.message, e.stack);
            deriveKey = require('./secure-store/derive-key').deriveKey;
        }
        await proxy.initMtls();
        await secureStore.bootstrapIfNeeded(() => deriveKey(userDataDir));

        const certDir = path.join(userDataDir, 'certs');
        if (!fs.existsSync(path.join(certDir, 'local-cert.pem'))) {
            const selfsigned = require('selfsigned');
            const pems = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { days: 3650 });
            fs.mkdirSync(certDir, { recursive: true });
            fs.writeFileSync(path.join(certDir, 'local-cert.pem'), pems.cert);
            fs.writeFileSync(path.join(certDir, 'local-key.pem'), pems.private);
        }
        const { port } = await proxy.startProxy({ certDir });
        global.proxyPort = port;
        
        try {
            localBridge.startBridgeServer(8888);
            localBridge.on('connection-changed', (info) => {
                windowManager.broadcastToAllWindows('bridge:connection-changed', info);
                if (state.pairingWindow && !state.pairingWindow.isDestroyed()) {
                    state.pairingWindow.webContents.send('bridge:connection-changed', info);
                }
            });
            localBridge.on('data-received', (data) => {
                const payload = data.payload || {};
                
                // Detect document type
                let documentType = payload.documentType || payload.profile || 'dokumen_hak';
                if (!payload.documentType && !payload.profile) {
                    if ('nik' in payload || 'nama' in payload || 'NomorIdentitas' in payload || 'Nama' in payload) {
                        documentType = 'tambah_pemilik';
                    } else if ('di302' in payload || 'NomorDI302' in payload || 'keadaanTanah' in payload) {
                        documentType = 'dokumen_pengukuran';
                    }
                }
                
                // Add to queue
                const record = queueManager.addRecord(documentType, payload);
                
                // Broadcast updates to all windows
                windowManager.broadcastToAllWindows('queue:updated', queueManager.getQueue());
                if (state.pairingWindow && !state.pairingWindow.isDestroyed()) {
                    state.pairingWindow.webContents.send('queue:updated', queueManager.getQueue());
                }
            });
        } catch (bridgeErr) {
            console.error('[BRIDGE] Failed to start local bridge:', bridgeErr.message);
        }

        app.on('web-contents-created', (event, contents) => {
            contents.on('console-message', (e, level, message, line, sourceId) => {
                console.log(`[RENDERER-CONSOLE-${level}] ${message} (at ${sourceId}:${line})`);
            });
        });

        windowManager.createWindow();
    } catch (e) {
        dialog.showErrorBox('Terralink Gagal Dimulai', 'Detail Error: ' + e.message); app.quit();
    }
});

app.on('window-all-closed', () => { app.quit(); });
app.on('will-quit', () => {
    for (const winState of state.windowStates.values()) {
        for (const tabId of Object.keys(winState.tabs)) {
            try {
                const view = winState.tabs[tabId].view;
                if (view && !view.webContents.isDestroyed()) {
                    view.webContents.destroy();
                }
            } catch (e) {}
        }
    }

    try { proxy.stopProxy(); } catch (e) {}
    try { localBridge.stopBridgeServer(); } catch (e) {}
    try { forensic.logEvent('APP_CLOSE'); } catch (e) {}
    globalShortcut.unregisterAll();
    app.exit(0);
});

app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
    if (url.startsWith('https://127.0.0.1') || url.startsWith('https://localhost')) {
        event.preventDefault(); callback(true);
    } else { callback(false); }
});

// IPC Handler Layer
ipcMain.handle('bridge:get-pairing-info', () => {
    return localBridge.getPairingInfo();
});

ipcMain.handle('bridge:get-status', () => {
    return localBridge.getBridgeStatus();
});

ipcMain.on('bridge:disconnect-clients', () => {
    localBridge.disconnectClients();
});

ipcMain.on('bridge:regenerate-token', () => {
    localBridge.stopBridgeServer();
    localBridge.startBridgeServer(8888);
    const pairingInfo = localBridge.getPairingInfo();
    windowManager.broadcastToAllWindows('bridge:pairing-info-updated', pairingInfo);
    if (state.pairingWindow && !state.pairingWindow.isDestroyed()) {
        state.pairingWindow.webContents.send('bridge:pairing-info-updated', pairingInfo);
    }
});
ipcMain.on('bridge:open-pairing-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    windowManager.openPairingWindow(win);
});

ipcMain.on('bridge:close-pairing-window', () => {
    if (state.pairingWindow && !state.pairingWindow.isDestroyed()) {
        state.pairingWindow.close();
    }
});

// Scanned Queue IPC Handling
ipcMain.handle('queue:get', () => {
    return queueManager.getQueue();
});

ipcMain.on('queue:delete', (event, id) => {
    queueManager.deleteRecord(id);
    windowManager.broadcastToAllWindows('queue:updated', queueManager.getQueue());
    if (state.pairingWindow && !state.pairingWindow.isDestroyed()) {
        state.pairingWindow.webContents.send('queue:updated', queueManager.getQueue());
    }
});

ipcMain.handle('queue:integrate', async (event, id) => {
    const win = state.mainWindow; // Target main window
    if (win) {
        return await queueManager.integrateRecord(id, win);
    }
    return false;
});
ipcMain.handle('get-tab-zoom', (event) => {
    for (const winState of state.windowStates.values()) {
        for (const tabId in winState.tabs) {
            if (winState.tabs[tabId].view && winState.tabs[tabId].view.webContents === event.sender) {
                return winState.tabs[tabId].zoomFactor || 1.0;
            }
        }
    }
    return 1.0;
});

ipcMain.on('zoom-in', (event) => {
    const win = windowManager.getWindowFromWebContents(event.sender);
    if (!win) return;
    const winState = windowManager.getWindowState(win);
    const activeTabId = winState.activeTabId;
    if (activeTabId && winState.tabs[activeTabId]) {
        const tab = winState.tabs[activeTabId];
        const currentFactor = tab.zoomFactor || 1.0;
        const nextFactor = windowManager.getNextZoomFactor(currentFactor, 1);
        tab.zoomFactor = nextFactor;
        if (tab.view && !tab.view.webContents.isDestroyed()) {
            tab.view.webContents.send('set-tab-zoom', nextFactor);
            win.webContents.send('zoom-changed', nextFactor);
        }
    }
});

ipcMain.on('zoom-out', (event) => {
    const win = windowManager.getWindowFromWebContents(event.sender);
    if (!win) return;
    const winState = windowManager.getWindowState(win);
    const activeTabId = winState.activeTabId;
    if (activeTabId && winState.tabs[activeTabId]) {
        const tab = winState.tabs[activeTabId];
        const currentFactor = tab.zoomFactor || 1.0;
        const nextFactor = windowManager.getNextZoomFactor(currentFactor, -1);
        tab.zoomFactor = nextFactor;
        if (tab.view && !tab.view.webContents.isDestroyed()) {
            tab.view.webContents.send('set-tab-zoom', nextFactor);
            win.webContents.send('zoom-changed', nextFactor);
        }
    }
});

ipcMain.on('zoom-reset', (event) => {
    const win = windowManager.getWindowFromWebContents(event.sender);
    if (!win) return;
    const winState = windowManager.getWindowState(win);
    const activeTabId = winState.activeTabId;
    if (activeTabId && winState.tabs[activeTabId]) {
        const tab = winState.tabs[activeTabId];
        tab.zoomFactor = 1.0;
        if (tab.view && !tab.view.webContents.isDestroyed()) {
            tab.view.webContents.send('set-tab-zoom', 1.0);
            win.webContents.send('zoom-changed', 1.0);
        }
    }
});

ipcMain.handle('get-template-data', () => JSON.stringify(state.autoFillTemplate, null, 2));
ipcMain.on('save-template-data', (event, updatedTemplate) => {
    try {
        let parsed = JSON.parse(updatedTemplate);
        for (const name in parsed.profiles) {
            parsed.profiles[name] = autofillManager.synchronizeProfileCheckboxData(
                autofillManager.migrateProfileToAdvancedMode(parsed.profiles[name])
            );
        }
        state.autoFillTemplate = parsed;
        fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
        shortcutManager.registerDynamicHotkeys();
        windowManager.rebuildApplicationMenu();
        if (state.editorWindow) state.editorWindow.close();
    } catch (e) {}
});

ipcMain.on('change-active-profile', (event, name) => {
    if (state.autoFillTemplate.profiles[name]) {
        state.autoFillTemplate._activeProfile = name;
        fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
        windowManager.broadcastToAllWindows('active-profile-changed', name);
        windowManager.broadcastToAllWindows('show-notification', `Profil Aktif: ${name}`);
    }
});

ipcMain.handle('get-ip-info', async () => {
    return new Promise((resolve) => {
        const interfaces = os.networkInterfaces();
        let localIps = [];
        for (const name of Object.keys(interfaces)) {
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    localIps.push({ name, address: iface.address });
                }
            }
        }
        https.get('https://api.ipify.org', { rejectUnauthorized: false }, (res) => {
            let publicIp = '';
            res.on('data', chunk => publicIp += chunk);
            res.on('end', () => resolve({ ok: true, local: localIps, public: publicIp }));
        }).on('error', () => {
            resolve({ ok: true, local: localIps, public: 'Offline' });
        });
    });
});

ipcMain.handle('open-app', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
        const winState = windowManager.getWindowState(win);
        if (Object.keys(winState.tabs).length === 0) windowManager.createNewTab(win);
    }
});

ipcMain.on('create-new-tab', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) windowManager.createNewTab(win);
});

ipcMain.on('switch-to-tab', (event, tabId) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) windowManager.switchToTab(win, tabId);
});

ipcMain.on('close-tab', (event, tabId) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) windowManager.closeTab(win, tabId);
});

ipcMain.on('refresh-active-tab', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const v = windowManager.getActiveView(win);
    if (v) v.webContents.reload();
});

ipcMain.on('go-back', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const v = windowManager.getActiveView(win);
    if (v && v.webContents.canGoBack()) v.webContents.goBack();
});

ipcMain.on('go-forward', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const v = windowManager.getActiveView(win);
    if (v && v.webContents.canGoForward()) v.webContents.goForward();
});

ipcMain.handle('get-navigate-state', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const v = windowManager.getActiveView(win);
    return v ? { canGoBack: v.webContents.canGoBack(), canGoForward: v.webContents.canGoForward(), hasView: true } : { hasView: false };
});

ipcMain.on('open-external', (e, url) => shell.openExternal(url));

ipcMain.handle('license-gen:get-hwid', () => generateAdvancedHwid().hwid);
ipcMain.handle('license-gen:generate', (event, targetHwid) => {
    const signature = generateExpectedLicenseKey(targetHwid);
    return `${targetHwid}|${signature}`;
});
ipcMain.handle('license-gen:save', async (event, content) => {
    try {
        const destPath = path.join(app.getAppPath(), 'license.key');
        fs.writeFileSync(destPath, content, 'utf-8');
        return { success: true, path: destPath };
    } catch (err) {
        return { success: false, error: err.message };
    }
});
ipcMain.on('license-gen:copy', (event, text) => clipboard.writeText(text));

ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.minimize();
});

ipcMain.on('window-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
    }
});

ipcMain.on('window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
});

ipcMain.on('trigger-menu-action', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    const winState = windowManager.getWindowState(win);
    const view = windowManager.getActiveView(win);
    
    switch (action) {
        case 'quit-app':
            app.quit();
            break;
        case 'new-tab':
            windowManager.createNewTab(win);
            break;
        case 'new-window':
            windowManager.createNewWindow();
            break;
        case 'close-tab':
            if (winState.activeTabId) windowManager.closeTab(win, winState.activeTabId);
            break;
        case 'next-tab': {
            const tabIds = Object.keys(winState.tabs);
            if (tabIds.length > 1) {
                windowManager.switchToTab(win, tabIds[(tabIds.indexOf(winState.activeTabId) + 1) % tabIds.length]);
            }
            break;
        }
        case 'prev-tab': {
            const tabIds = Object.keys(winState.tabs);
            if (tabIds.length > 1) {
                windowManager.switchToTab(win, tabIds[(tabIds.indexOf(winState.activeTabId) - 1 + tabIds.length) % tabIds.length]);
            }
            break;
        }
        case 'undo': if (view && !view.webContents.isDestroyed()) view.webContents.undo(); break;
        case 'redo': if (view && !view.webContents.isDestroyed()) view.webContents.redo(); break;
        case 'cut': if (view && !view.webContents.isDestroyed()) view.webContents.cut(); break;
        case 'copy': if (view && !view.webContents.isDestroyed()) view.webContents.copy(); break;
        case 'paste': if (view && !view.webContents.isDestroyed()) view.webContents.paste(); break;
        case 'select-all': if (view && !view.webContents.isDestroyed()) view.webContents.selectAll(); break;
        case 'reload': if (view && !view.webContents.isDestroyed()) view.webContents.reload(); break;
        case 'force-reload': if (view && !view.webContents.isDestroyed()) view.webContents.reloadIgnoringCache(); break;
        case 'zoom-in':
            if (winState.activeTabId && winState.tabs[winState.activeTabId]) {
                const tab = winState.tabs[winState.activeTabId];
                const currentFactor = tab.zoomFactor || 1.0;
                const nextFactor = windowManager.getNextZoomFactor(currentFactor, 1);
                tab.zoomFactor = nextFactor;
                if (tab.view && !tab.view.webContents.isDestroyed()) {
                    tab.view.webContents.send('set-tab-zoom', nextFactor);
                    win.webContents.send('zoom-changed', nextFactor);
                }
            }
            break;
        case 'zoom-out':
            if (winState.activeTabId && winState.tabs[winState.activeTabId]) {
                const tab = winState.tabs[winState.activeTabId];
                const currentFactor = tab.zoomFactor || 1.0;
                const nextFactor = windowManager.getNextZoomFactor(currentFactor, -1);
                tab.zoomFactor = nextFactor;
                if (tab.view && !tab.view.webContents.isDestroyed()) {
                    tab.view.webContents.send('set-tab-zoom', nextFactor);
                    win.webContents.send('zoom-changed', nextFactor);
                }
            }
            break;
        case 'zoom-reset':
            if (winState.activeTabId && winState.tabs[winState.activeTabId]) {
                const tab = winState.tabs[winState.activeTabId];
                tab.zoomFactor = 1.0;
                if (tab.view && !tab.view.webContents.isDestroyed()) {
                    tab.view.webContents.send('set-tab-zoom', 1.0);
                    win.webContents.send('zoom-changed', 1.0);
                }
            }
            break;
        case 'devtools-tab':
            if (view && !view.webContents.isDestroyed() && winState.activeTabId) {
                const activeTabId = winState.activeTabId;
                if (view.webContents.isDevToolsOpened()) {
                    view.webContents.closeDevTools();
                    if (winState.devToolsWindows[activeTabId] && !winState.devToolsWindows[activeTabId].isDestroyed()) {
                        winState.devToolsWindows[activeTabId].close();
                    }
                    delete winState.devToolsWindows[activeTabId];
                } else {
                    const dtWin = new BrowserWindow({ width: 900, height: 600, title: 'Developer Tools - Terralink Web' });
                    view.webContents.setDevToolsWebContents(dtWin.webContents);
                    view.webContents.openDevTools({ mode: 'detach' });
                    winState.devToolsWindows[activeTabId] = dtWin;
                    dtWin.on('closed', () => {
                        if (!view.webContents.isDestroyed()) view.webContents.closeDevTools();
                        delete winState.devToolsWindows[activeTabId];
                    });
                }
            }
            break;
        case 'devtools-shell':
            if (win && !win.isDestroyed()) {
                if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
                else win.webContents.openDevTools({ mode: 'detach' });
            }
            break;
        case 'edit-template':
            autofillManager.openEditorWindow(win);
            break;
        case 'reset-template':
            autofillManager.deleteTemplateFile(win);
            break;
        case 'about':
            windowManager.openAboutWindow(win);
            break;
        case 'license-generator':
            if (!app.isPackaged) {
                try {
                    const preloadPath = path.join(__dirname, 'license-generator-preload.js');
                    const win = new BrowserWindow({
                        width: 900,
                        height: 1100,
                        webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: false }
                    });
                    win.loadFile(path.join(__dirname, '../private/license-tools/license-generator.html')).catch(() => { });
                } catch (e) {
                    log('[LICENSE-GEN] Failed to open generator window:', e.message);
                }
            }
            break;
    }
});

ipcMain.handle('get-about-version', () => updater.getLocalTerralinkVersion());

ipcMain.on('check-about-updates', () => {
    const currentVersion = updater.getLocalTerralinkVersion();
    const updateUrl = 'https://raw.githubusercontent.com/fizardstudio/terralink-updates/main/update.json';
    
    if (state.aboutWindow && !state.aboutWindow.isDestroyed()) {
        state.aboutWindow.webContents.send('update-about-status', 'Menghubungkan ke GitHub...');
    }
    
    const req = https.get(updateUrl, { timeout: 5000, rejectUnauthorized: false }, (res) => {
        if (res.statusCode !== 200) {
            if (state.aboutWindow && !state.aboutWindow.isDestroyed()) {
                state.aboutWindow.webContents.send('update-about-status', `Gagal mendapatkan info pembaruan (HTTP ${res.statusCode})`);
            }
            return;
        }
        
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
            try {
                const updateInfo = JSON.parse(body);
                if (state.aboutWindow && !state.aboutWindow.isDestroyed()) {
                    if (updateInfo && updateInfo.version && updater.isNewerVersion(updateInfo.version, currentVersion)) {
                        state.aboutWindow.webContents.send('update-about-status', `Versi baru v${updateInfo.version} tersedia! Mengunduh...`);
                        setTimeout(() => {
                            if (state.aboutWindow && !state.aboutWindow.isDestroyed()) state.aboutWindow.close();
                            updater.checkTerralinkUpdates();
                        }, 1200);
                    } else {
                        state.aboutWindow.webContents.send('update-about-status', 'Aplikasi Terralink sudah menggunakan versi terbaru.');
                    }
                }
            } catch (err) {
                if (state.aboutWindow && !state.aboutWindow.isDestroyed()) {
                    state.aboutWindow.webContents.send('update-about-status', 'Gagal memproses data pembaruan.');
                }
            }
        });
    });
    
    req.on('error', () => {
        if (state.aboutWindow && !state.aboutWindow.isDestroyed()) {
            state.aboutWindow.webContents.send('update-about-status', 'Gagal menghubungkan ke server.');
        }
    });
});

ipcMain.on('clear-cache-refresh', async (event) => {
    try {
        const win = windowManager.getWindowFromWebContents(event.sender);
        const appSession = session.fromPartition('persist:secure-browser');
        await appSession.clearCache();
        await appSession.clearStorageData({ storages: ['cookies', 'serviceworkers', 'cachestorage'] });
        const activeView = windowManager.getActiveView(win);
        if (activeView && !activeView.webContents.isDestroyed()) {
            activeView.webContents.reload();
        }
        if (win && !win.isDestroyed()) {
            win.webContents.send('show-notification', 'Cache berhasil dibersihkan & Halaman dimuat ulang!');
        }
    } catch (e) {
        log('[CACHE-CLEAN-ERROR] Failed to clear cache:', e.message);
    }
});

ipcMain.on('get-is-packaged', (event) => {
    event.returnValue = app.isPackaged;
});

ipcMain.on('log-to-main', (event, msg) => {
    console.log('[RENDERER-LOG]', msg);
});

ipcMain.on('set-menu-open-state', (event, isOpen) => {
    const win = windowManager.getWindowFromWebContents(event.sender);
    if (!win) return;
    const view = windowManager.getActiveView(win);
    if (view && win && !win.isDestroyed()) {
        if (isOpen) {
            win.removeBrowserView(view);
        } else {
            win.setBrowserView(view);
            const bounds = win.getContentBounds();
            view.setBounds({ x: 0, y: 106, width: bounds.width, height: bounds.height - 106 });
        }
    }
});