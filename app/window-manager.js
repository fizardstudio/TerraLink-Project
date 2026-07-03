const { app, BrowserWindow, BrowserView, Menu, clipboard, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const state = require('./state');
const { log } = require('./logger');
const forensic = require('./forensic');

function getWindowState(win) {
    if (!win) {
        win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    }
    if (!win) return null;
    let winState = state.windowStates.get(win.id);
    if (!winState) {
        winState = {
            window: win,
            tabs: {},
            activeTabId: null,
            devToolsWindows: {}
        };
        state.windowStates.set(win.id, winState);
    }
    return winState;
}

function getWindowFromWebContents(webContents) {
    for (const winState of state.windowStates.values()) {
        if (winState.window.webContents === webContents) return winState.window;
        for (const tabId in winState.tabs) {
            if (winState.tabs[tabId].view && winState.tabs[tabId].view.webContents === webContents) {
                return winState.window;
            }
        }
    }
    return null;
}

function getActiveView(win) {
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (!win) return null;
    const winState = getWindowState(win);
    if (winState && winState.activeTabId && winState.tabs[winState.activeTabId]) {
        return winState.tabs[winState.activeTabId].view;
    }
    return null;
}

function broadcastToAllWindows(channel, ...args) {
    for (const winState of state.windowStates.values()) {
        if (winState.window && !winState.window.isDestroyed()) {
            const sendFn = winState.window.webContents._originalSend || winState.window.webContents.send;
            sendFn.apply(winState.window.webContents, [channel, ...args]);
        }
    }
}

function getNextZoomFactor(currentFactor, direction) {
    if (direction === 1) {
        for (let f of state.ZOOM_FACTORS) {
            if (f > currentFactor + 0.01) return f;
        }
        return state.ZOOM_FACTORS[state.ZOOM_FACTORS.length - 1];
    } else {
        for (let i = state.ZOOM_FACTORS.length - 1; i >= 0; i--) {
            if (state.ZOOM_FACTORS[i] < currentFactor - 0.01) return state.ZOOM_FACTORS[i];
        }
        return state.ZOOM_FACTORS[0];
    }
}

function createNewTab(win, initialURL) {
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (!win) return null;
    const winState = getWindowState(win);

    const view = new BrowserView({
        webPreferences: {
            nativeWindowOpen: true,
            partition: 'persist:secure-browser',
            preload: path.join(__dirname, 'tab-preload.js')
        }
    });

    view.webContents.setUserAgent(app.userAgentFallback);

    const tabId = `tab-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    winState.tabs[tabId] = { view, lastURL: null, title: 'Loading...', zoomFactor: 1.0 };

    view.webContents.setVisualZoomLevelLimits(1, 5);

    view.webContents.on('before-input-event', (event, input) => {
        const { handleShortcuts } = require('./shortcut-manager');
        handleShortcuts(event, input, view.webContents, win);
    });

    view.webContents.on('context-menu', (event, params) => {
        if (params.pageURL && params.pageURL.startsWith('devtools://')) return;
        const menuTemplate = [];
        
        if (params.misspelledWord) {
            if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
                params.dictionarySuggestions.forEach(suggestion => {
                    menuTemplate.push({
                        label: suggestion,
                        click: () => view.webContents.replaceMisspelling(suggestion)
                    });
                });
            } else {
                menuTemplate.push({ label: 'Tidak ada saran ejaan', enabled: false });
            }
            menuTemplate.push({ type: 'separator' });
        }
        
        let hasContext = false;

        if (params.linkURL) {
            menuTemplate.push({ label: 'Salin Alamat Tautan', click: () => clipboard.writeText(params.linkURL) });
            if (params.linkURL.startsWith('http')) menuTemplate.push({ label: 'Buka Tautan di Tab Baru', click: () => createNewTab(win, params.linkURL) });
            hasContext = true;
        }
        if (params.hasImageContents || params.mediaType === 'image') {
            menuTemplate.push({ label: 'Salin Gambar', click: () => view.webContents.copyImageAt(params.x, params.y) });
            if (params.srcURL) menuTemplate.push({ label: 'Salin Alamat Gambar', click: () => clipboard.writeText(params.srcURL) });
            hasContext = true;
        }
        if (params.selectionText) {
            menuTemplate.push({ label: 'Salin Teks', click: () => view.webContents.copy() });
            hasContext = true;
        }
        if (params.isEditable) {
            menuTemplate.push({ label: 'Tempel (Paste)', click: () => view.webContents.paste() });
            menuTemplate.push({ label: 'Potong (Cut)', click: () => view.webContents.cut() });
            menuTemplate.push({ label: 'Pilih Semua', click: () => view.webContents.selectAll() });
            hasContext = true;
        }
        if (!hasContext && !params.isEditable) {
            menuTemplate.push({ label: 'Salin', click: () => view.webContents.copy() });
            menuTemplate.push({ label: 'Pilih Semua', click: () => view.webContents.selectAll() });
        }

        menuTemplate.push({ type: 'separator' });

        const profileNames = Object.keys(state.autoFillTemplate.profiles || {}).filter(k => k !== 'sso_login');
        const profileSubmenu = profileNames.map(name => ({
            label: name, type: 'radio', checked: name === state.autoFillTemplate._activeProfile,
            click: () => {
                state.autoFillTemplate._activeProfile = name;
                fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
            }
        }));

        const { fillActiveForm, saveActiveForm } = require('./autofill-manager');
        menuTemplate.push({ label: `Isi Form (Profil: ${state.autoFillTemplate._activeProfile})`, click: () => fillActiveForm(win) });
        menuTemplate.push({ label: `Simpan ke Profil: ${state.autoFillTemplate._activeProfile}`, click: () => saveActiveForm(win) });
        menuTemplate.push({ label: 'Pilih Profil Aktif', submenu: profileSubmenu });
        menuTemplate.push({ type: 'separator' });

        menuTemplate.push({
            label: 'Inspect Element',
            click: () => {
                view.webContents.inspectElement(params.x, params.y);
                if (!view.webContents.isDevToolsOpened()) {
                    const dtWin = new BrowserWindow({ width: 900, height: 600, title: 'Developer Tools - Tab Web' });
                    view.webContents.setDevToolsWebContents(dtWin.webContents);
                    view.webContents.openDevTools({ mode: 'detach' });
                    winState.devToolsWindows[tabId] = dtWin;
                    dtWin.on('closed', () => {
                        if (!view.webContents.isDestroyed()) view.webContents.closeDevTools();
                        delete winState.devToolsWindows[tabId];
                    });
                }
            }
        });

        Menu.buildFromTemplate(menuTemplate).popup({ window: win });
    });

    view.webContents.on('page-title-updated', (evt, title) => {
        if (winState.tabs[tabId] && title) {
            winState.tabs[tabId].title = title;
            if (win && !win.isDestroyed()) {
                win.webContents.send('tab-title-updated', { tabId, title });
            }
        }
    });

    const updateNavState = () => {
        try {
            const canGoBack = view.webContents.canGoBack();
            const canGoForward = view.webContents.canGoForward();
            if (win && !win.isDestroyed()) win.webContents.send('navigate-state', { canGoBack, canGoForward, hasView: true });
        } catch { }
    };

    view.webContents.on('did-start-loading', () => { if (win && !win.isDestroyed()) win.webContents.send('tab-loading', { tabId, isLoading: true }); });
    view.webContents.on('did-stop-loading', () => { if (win && !win.isDestroyed()) win.webContents.send('tab-loading', { tabId, isLoading: false }); });
    view.webContents.on('did-navigate', (evt, url) => {
        if (winState.tabs[tabId]) winState.tabs[tabId].lastURL = url;
        updateNavState();
        if (win && !win.isDestroyed()) win.webContents.send('tab-url-updated', { tabId, url });
        try {
            forensic.logEvent('NAVIGATE', url);
        } catch (e) {}
    });
    view.webContents.on('did-navigate-in-page', (evt, url) => {
        updateNavState();
        if (win && !win.isDestroyed()) win.webContents.send('tab-url-updated', { tabId, url });
        try {
            forensic.logEvent('NAVIGATE', url);
        } catch (e) {}
    });
    view.webContents.on('dom-ready', () => {
        try {
            const url = view.webContents.getURL();
            if (url.includes('loginpihak3')) {
                const ssoProfile = state.autoFillTemplate.profiles.sso_login;
                if (ssoProfile) {
                    const username = ssoProfile.username ? ssoProfile.username.value : '';
                    const password = ssoProfile.password ? ssoProfile.password.value : '';
                    if (username && password) {
                        view.webContents.executeJavaScript(`
                            (function() {
                                const uInput = document.getElementById('username') || document.querySelector('input[name="username"]') || document.querySelector('input[type="text"]');
                                const pInput = document.getElementById('password') || document.querySelector('input[name="password"]') || document.querySelector('input[type="password"]');
                                if (uInput) {
                                    uInput.value = ${JSON.stringify(username)};
                                    uInput.dispatchEvent(new Event('input', { bubbles: true }));
                                    uInput.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                                if (pInput) {
                                    pInput.value = ${JSON.stringify(password)};
                                    pInput.dispatchEvent(new Event('input', { bubbles: true }));
                                    pInput.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                            })();
                        `).catch(() => {});
                    }
                }
            }
        } catch (err) {}
    });

    view.webContents.setWindowOpenHandler(({ url }) => { createNewTab(win, url); return { action: 'deny' }; });

    let urlToLoad = initialURL || `https://127.0.0.1:${global.proxyPort}/__h/entridata/`;
    if (urlToLoad.includes('127.0.0.1:') && urlToLoad.includes('/__h/')) {
        urlToLoad = urlToLoad.replace(/127\.0\.0\.1:\d+/, `127.0.0.1:${global.proxyPort}`);
    }
    winState.tabs[tabId].lastURL = urlToLoad;
    switchToTab(win, tabId);
    view.webContents.loadURL(urlToLoad).catch(e => log(`[MAIN-ERROR] Frame load failure on tab ${tabId}:`, e));

    if (win && !win.isDestroyed()) win.webContents.send('new-tab-created', tabId);
    return tabId;
}

function switchToTab(win, tabId) {
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (!win) return;
    const winState = getWindowState(win);

    if (winState.tabs[tabId] && winState.activeTabId !== tabId) {
        winState.activeTabId = tabId;
        win.setBrowserView(winState.tabs[tabId].view);
        const bounds = win.getContentBounds();
        winState.tabs[tabId].view.setBounds({ x: 0, y: 106, width: bounds.width, height: bounds.height - 106 });
        winState.tabs[tabId].view.setAutoResize({ width: true, height: true });

        try {
            winState.tabs[tabId].view.webContents.focus();
        } catch (e) { }

        if (win && !win.isDestroyed()) {
            win.webContents.send('active-tab-changed', tabId);
            if (winState.tabs[tabId].lastURL) win.webContents.send('tab-url-updated', { tabId, url: winState.tabs[tabId].lastURL });
            try {
                const zoomFactor = winState.tabs[tabId].view.webContents.getZoomFactor();
                win.webContents.send('zoom-changed', zoomFactor);
            } catch (e) { }
        }
        try {
            const view = winState.tabs[tabId].view;
            if (win && !win.isDestroyed()) win.webContents.send('navigate-state', { canGoBack: view.webContents.canGoBack(), canGoForward: view.webContents.canGoForward(), hasView: true });
        } catch { }

        setTimeout(() => {
            try {
                if (winState.tabs[tabId] && winState.tabs[tabId].view && !winState.tabs[tabId].view.webContents.isDestroyed()) {
                    winState.tabs[tabId].view.webContents.focus();
                }
            } catch (e) { }
        }, 50);
    }
}

function closeTab(win, tabId) {
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (!win) return;
    const winState = getWindowState(win);

    if (winState.tabs[tabId]) {
        if (winState.devToolsWindows[tabId] && !winState.devToolsWindows[tabId].isDestroyed()) winState.devToolsWindows[tabId].close();
        delete winState.devToolsWindows[tabId];

        const viewToDestroy = winState.tabs[tabId].view;

        if (winState.activeTabId === tabId) {
            if (win && !win.isDestroyed()) win.removeBrowserView(viewToDestroy);
            winState.activeTabId = null;
        }

        if (viewToDestroy && !viewToDestroy.webContents.isDestroyed()) viewToDestroy.webContents.destroy();

        delete winState.tabs[tabId];

        const remainingTabIds = Object.keys(winState.tabs);
        if (remainingTabIds.length > 0) {
            if (!winState.activeTabId) switchToTab(win, remainingTabIds[0]);
        } else {
            if (win && !win.isDestroyed()) {
                win.webContents.send('no-tabs-left');
                win.webContents.send('navigate-state', { canGoBack: false, canGoForward: false, hasView: false });
            }
        }
    }
}

function createNewWindow() {
    const preloadPath = path.join(__dirname, 'preload.js');

    let iconPath = path.join(__dirname, '../assets/icon.png');
    if (process.platform === 'win32') {
        iconPath = path.join(__dirname, '../assets/icon.ico');
    }

    const { getLocalTerralinkVersion } = require('./updater');
    const activeVersion = getLocalTerralinkVersion();

    const win = new BrowserWindow({
        width: 1280,
        height: 768,
        title: `Terralink v${activeVersion}`,
        icon: iconPath,
        frame: false,
        webPreferences: {
            preload: preloadPath,
            contextIsolation: true,
            sandbox: false
        }
    });

    if (!state.mainWindow || state.mainWindow.isDestroyed()) {
        state.mainWindow = win;
    }

    const winState = getWindowState(win);

    const originalSend = win.webContents.send;
    win.webContents._originalSend = originalSend;
    win.webContents.send = function (channel, ...args) {
        if (channel === 'session-kicked') {
            broadcastToAllWindows('session-kicked', ...args);
        } else if (channel === 'active-profile-changed') {
            broadcastToAllWindows('active-profile-changed', ...args);
        } else if (channel === 'show-notification') {
            broadcastToAllWindows('show-notification', ...args);
        } else {
            originalSend.apply(win.webContents, [channel, ...args]);
        }
    };

    win.on('page-title-updated', (event) => {
        event.preventDefault();
        win.setTitle('Aplikasi Kementerian ATR/BPN');
    });

    win.setTitle('Aplikasi Kementerian ATR/BPN');
    win.webContents.session.clearCache().then(() => {
        win.loadFile(path.join(__dirname, '../src/shell.html')).catch(err => log('[FATAL] load error', err));
    });

    win.webContents.on('before-input-event', (event, input) => {
        const { handleShortcuts } = require('./shortcut-manager');
        handleShortcuts(event, input, win.webContents, win);
    });

    win.webContents.once('dom-ready', () => {
        setTimeout(() => {
            if (win === state.mainWindow) {
                const { checkTerralinkUpdates } = require('./updater');
                checkTerralinkUpdates();
            }
        }, 3000);
    });

    win.on('closed', () => {
        const winState = state.windowStates.get(win.id);
        if (winState) {
            for (const tabId in winState.tabs) {
                try {
                    winState.tabs[tabId].view.webContents.destroy();
                } catch (e) { }
            }
            state.windowStates.delete(win.id);
        }
        if (win === state.mainWindow) {
            state.mainWindow = null;
        }
        if (state.windowStates.size === 0) {
            app.quit();
        }
    });

    return win;
}

function createWindow() {
    createNewWindow();
}

function openAboutWindow(parentWin) {
    if (state.aboutWindow) { state.aboutWindow.focus(); return; }
    
    let iconPath = path.join(__dirname, '../assets/icon.png');
    if (process.platform === 'win32') {
        iconPath = path.join(__dirname, '../assets/icon.ico');
    }
    
    state.aboutWindow = new BrowserWindow({
        width: 420,
        height: 400,
        title: 'Tentang Terralink',
        parent: parentWin || state.mainWindow,
        modal: true,
        icon: iconPath,
        resizable: false,
        minimizable: false,
        maximizable: false,
        webPreferences: {
            preload: path.join(__dirname, 'about-preload.js'),
            contextIsolation: true,
            sandbox: false
        }
    });
    
    state.aboutWindow.setMenu(null);
    state.aboutWindow.loadFile(path.join(__dirname, '../src/about.html'));
    
    state.aboutWindow.on('closed', () => {
        state.aboutWindow = null;
    });
}

function openPairingWindow(parentWin) {
    if (state.pairingWindow) { state.pairingWindow.focus(); return; }
    
    let iconPath = path.join(__dirname, '../assets/icon.png');
    if (process.platform === 'win32') {
        iconPath = path.join(__dirname, '../assets/icon.ico');
    }
    
    state.pairingWindow = new BrowserWindow({
        width: 520,
        height: 540,
        title: 'Pairing HP Pendamping',
        parent: parentWin || state.mainWindow,
        modal: true,
        icon: iconPath,
        resizable: false,
        minimizable: false,
        maximizable: false,
        webPreferences: {
            preload: path.join(__dirname, 'pairing-preload.js'),
            contextIsolation: true,
            sandbox: false
        }
    });
    
    state.pairingWindow.setMenu(null);
    state.pairingWindow.loadFile(path.join(__dirname, '../src/pairing.html'));
    
    state.pairingWindow.on('closed', () => {
        state.pairingWindow = null;
    });
}

function rebuildApplicationMenu() {
    let nextTabHotkey = state.autoFillTemplate._tabNextHotkey || 'Ctrl+Tab';
    if (typeof nextTabHotkey === 'object' && nextTabHotkey !== null) nextTabHotkey = nextTabHotkey.value;

    let prevTabHotkey = state.autoFillTemplate._tabPrevHotkey || 'Ctrl+Shift+Tab';
    if (typeof prevTabHotkey === 'object' && prevTabHotkey !== null) prevTabHotkey = prevTabHotkey.value;

    const isDev = !app.isPackaged || __dirname.includes('testing-ui') || fs.existsSync(path.join(__dirname, '../../private'));
    log('[DEBUG] isDev detected as:', isDev, 'app.isPackaged:', app.isPackaged);
    const menuTemplate = [];

    if (isDev) {
        menuTemplate.push({ label: 'File', submenu: [{ role: 'quit' }] });
    }

    menuTemplate.push({
        label: 'Edit',
        submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }]
    });

    const { openEditorWindow, deleteTemplateFile } = require('./autofill-manager');

    menuTemplate.push({
        label: 'Template',
        submenu: [
            { label: 'Edit Template', click: () => { const win = BrowserWindow.getFocusedWindow(); openEditorWindow(win); } },
            { label: 'Hapus & Reset Template', click: () => { const win = BrowserWindow.getFocusedWindow(); deleteTemplateFile(win); } }
        ]
    });

    if (isDev) {
        menuTemplate.push({
            label: 'Navigasi Tab', submenu: [
                { label: 'Tab Baru', accelerator: 'CmdOrCtrl+T', click: () => { const win = BrowserWindow.getFocusedWindow(); if (win) createNewTab(win); } },
                { label: 'Tutup Tab', accelerator: 'CmdOrCtrl+W', click: () => { const win = BrowserWindow.getFocusedWindow(); if (win) { const winState = getWindowState(win); if (winState.activeTabId) closeTab(win, winState.activeTabId); } } },
                {
                    label: 'Tab Selanjutnya', accelerator: nextTabHotkey, click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        if (win) {
                            const winState = getWindowState(win);
                            const tabIds = Object.keys(winState.tabs);
                            if (tabIds.length > 1) switchToTab(win, tabIds[(tabIds.indexOf(winState.activeTabId) + 1) % tabIds.length]);
                        }
                    }
                },
                {
                    label: 'Tab Sebelumnya', accelerator: prevTabHotkey, click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        if (win) {
                            const winState = getWindowState(win);
                            const tabIds = Object.keys(winState.tabs);
                            if (tabIds.length > 1) switchToTab(win, tabIds[(tabIds.indexOf(winState.activeTabId) - 1 + tabIds.length) % tabIds.length]);
                        }
                    }
                }
            ]
        });
    }

    if (isDev) {
        menuTemplate.push({
            label: 'View', submenu: [
                { role: 'reload' }, { role: 'forceReload' }, { type: 'separator' },
                {
                    label: 'Perbesar Halaman (Zoom In)', accelerator: 'CmdOrCtrl+Plus', click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        const activeView = getActiveView(win);
                        if (activeView) activeView.webContents.setZoomFactor(getNextZoomFactor(activeView.webContents.getZoomFactor(), 1));
                    }
                },
                {
                    label: 'Perkecil Halaman (Zoom Out)', accelerator: 'CmdOrCtrl+-', click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        const activeView = getActiveView(win);
                        if (activeView) activeView.webContents.setZoomFactor(getNextZoomFactor(activeView.webContents.getZoomFactor(), -1));
                    }
                },
                {
                    label: 'Reset Ukuran (Zoom Reset)', accelerator: 'CmdOrCtrl+0', click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        const activeView = getActiveView(win);
                        if (activeView) activeView.webContents.setZoomFactor(1.0);
                    }
                },
                { type: 'separator' },
                {
                    label: 'Developer Tools (Tab Web Aktif)', accelerator: 'CmdOrCtrl+Shift+I', click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        if (win) {
                            const winState = getWindowState(win);
                            const activeView = getActiveView(win);
                            const activeTabId = winState.activeTabId;
                            if (activeView && !activeView.webContents.isDestroyed() && activeTabId) {
                                if (activeView.webContents.isDevToolsOpened()) {
                                    activeView.webContents.closeDevTools();
                                    if (winState.devToolsWindows[activeTabId] && !winState.devToolsWindows[activeTabId].isDestroyed()) {
                                        winState.devToolsWindows[activeTabId].close();
                                    }
                                    delete winState.devToolsWindows[activeTabId];
                                }
                                else {
                                    const dtWin = new BrowserWindow({ width: 900, height: 600, title: 'Developer Tools - Terralink Web' });
                                    activeView.webContents.setDevToolsWebContents(dtWin.webContents);
                                    activeView.webContents.openDevTools({ mode: 'detach' });
                                    winState.devToolsWindows[activeTabId] = dtWin;
                                    dtWin.on('closed', () => {
                                        if (!activeView.webContents.isDestroyed()) activeView.webContents.closeDevTools();
                                        delete winState.devToolsWindows[activeTabId];
                                    });
                                }
                            }
                        }
                    }
                },
                {
                    label: 'Developer Tools (UI Shell)', accelerator: 'F12', click: () => {
                        const win = BrowserWindow.getFocusedWindow();
                        if (win && !win.isDestroyed()) {
                            if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
                            else win.webContents.openDevTools({ mode: 'detach' });
                        }
                    }
                },
                { type: 'separator' }, { role: 'togglefullscreen' }
            ]
        });
    }

    if (isDev) {
        menuTemplate.push({
            label: 'Tools',
            submenu: [
                {
                    label: 'License Generator',
                    click: () => {
                        try {
                            const preloadPath = path.join(__dirname, 'license-generator-preload.js');
                            const win = new BrowserWindow({
                                width: 900,
                                height: 1100,
                                webPreferences: {
                                    preload: preloadPath,
                                    contextIsolation: true
                                }
                            });
                            win.loadFile(path.join(__dirname, '../private/license-tools/license-generator.html')).catch(() => { });
                        } catch (e) {
                            log('[LICENSE-GEN] Failed to open generator window:', e.message);
                        }
                    }
                }
            ]
        });
    }

    const menu = Menu.buildFromTemplate(menuTemplate);
    Menu.setApplicationMenu(menu);
}

module.exports = {
    getWindowState,
    getWindowFromWebContents,
    getActiveView,
    broadcastToAllWindows,
    getNextZoomFactor,
    createNewTab,
    switchToTab,
    closeTab,
    createNewWindow,
    createWindow,
    openAboutWindow,
    openPairingWindow,
    rebuildApplicationMenu
};
