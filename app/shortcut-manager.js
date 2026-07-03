const { app, globalShortcut, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const state = require('./state');
const { log } = require('./logger');

function matchInputToAccelerator(input, acceleratorStr) {
    if (!acceleratorStr || typeof acceleratorStr !== 'string') return false;
    
    const parts = acceleratorStr.toLowerCase().split('+');
    
    let targetControl = false;
    let targetAlt = false;
    let targetShift = false;
    let targetMeta = false;
    let targetKey = '';
    
    for (const part of parts) {
        const p = part.trim();
        if (p === 'ctrl' || p === 'control' || p === 'cmdorctrl' || p === 'commandorcontrol') {
            targetControl = true;
        } else if (p === 'alt') {
            targetAlt = true;
        } else if (p === 'shift') {
            targetShift = true;
        } else if (p === 'meta' || p === 'cmd' || p === 'command') {
            targetMeta = true;
        } else {
            targetKey = p;
        }
    }
    
    const matchesControl = (input.control || false) === targetControl;
    const matchesAlt = (input.alt || false) === targetAlt;
    const matchesShift = (input.shift || false) === targetShift;
    const matchesMeta = (input.meta || false) === targetMeta;
    
    let matchesKey = false;
    if (targetKey) {
        let inputKey = input.key.toLowerCase();
        
        // Normalize arrow keys
        if (inputKey === 'arrowleft') inputKey = 'left';
        else if (inputKey === 'arrowright') inputKey = 'right';
        else if (inputKey === 'arrowup') inputKey = 'up';
        else if (inputKey === 'arrowdown') inputKey = 'down';
        
        if (inputKey === targetKey) {
            matchesKey = true;
        } else if (targetKey === 'plus' && inputKey === '+') {
            matchesKey = true;
        } else if (targetKey === 'space' && inputKey === ' ') {
            matchesKey = true;
        }
    } else {
        matchesKey = true;
    }
    
    return matchesControl && matchesAlt && matchesShift && matchesMeta && matchesKey;
}

function triggerTabSearch(win) {
    const { getActiveView } = require('./window-manager');
    const activeView = getActiveView(win);
    if (activeView && !activeView.webContents.isDestroyed()) {
        activeView.webContents.executeJavaScript(`
            (function() {
                const el = document.getElementById('carihak-tab') || 
                           document.getElementById('carisu-tab') || 
                           document.querySelector('a[href="#tabCariHak"]') || 
                           document.querySelector('a[href="#tabCariSU"]') || 
                           document.querySelector('a[href*="tabCari"]');
                if (el) {
                    el.click();
                    if (typeof jQuery !== 'undefined') {
                        try { jQuery(el).tab('show'); } catch(e) {}
                    } else if (typeof $ !== 'undefined') {
                        try { $(el).tab('show'); } catch(e) {}
                    }
                }
            })();
        `).catch(() => { });
    }
}

function triggerDeleteDuplicateDI(win) {
    log(`[Alt+d] triggerDeleteDuplicateDI called. win provided: ${!!win}`);
    const { getActiveView, getWindowState } = require('./window-manager');
    const activeView = getActiveView(win);
    log(`[Alt+d] activeView: ${activeView ? 'found' : 'not found'}`);
    if (activeView && !activeView.webContents.isDestroyed()) {
        log(`[Alt+d] Injecting script into BrowserView webContents...`);
        activeView.webContents.executeJavaScript(`
            (async function() {
                let targetWindow = window;
                let diList = null;

                const getVal = (obj, keys) => {
                    for (const k of keys) {
                        if (obj[k] !== undefined) return obj[k];
                    }
                    for (const key in obj) {
                        if (keys.some(k => k.toLowerCase() === key.toLowerCase())) {
                            return obj[key];
                        }
                    }
                    return undefined;
                };

                function searchFrames(w) {
                    let winPath = 'cross-origin';
                    try {
                        winPath = w.location.pathname;
                    } catch(e) {}
                    console.log('[Terralink Alt+d] Checking window/frame:', winPath);

                    try {
                        const hasActiveCatatanPanel = window.document.querySelector('.side-panel.active') || w.document.querySelector('.side-panel.active') || w.location.pathname.toLowerCase().includes('catatan') || w.location.pathname.toLowerCase().includes('roya');
                        if (hasActiveCatatanPanel && typeof w.showDaftarDICt === 'function') {
                            const tempDIs = [];
                            const original = w.createDIModalContent;
                            w.createDIModalContent = function(curlst) {
                                if (Array.isArray(curlst)) {
                                    tempDIs.push(...curlst);
                                }
                            };
                            
                            const onclickElements = w.document.querySelectorAll('[onclick*="showDaftarDICt"]');
                            const types = new Set();
                            onclickElements.forEach(el => {
                                const attr = el.getAttribute('onclick');
                                const match = attr.match(/showDaftarDICt\\(['"]([^'"]+)\\['"]\\)/);
                                if (match && match[1]) {
                                    types.add(match[1]);
                                }
                            });
                            
                            if (types.size === 0) {
                                ['DI307', 'DI208', 'DI301', 'DI202', 'DI302', 'DI303'].forEach(t => types.add(t));
                            }

                            types.forEach(t => {
                                try { w.showDaftarDICt(t); } catch(e) {}
                            });

                            w.createDIModalContent = original;
                            if (tempDIs.length > 0) {
                                console.log('[Terralink Alt+d] Found DI list by intercepting showDaftarDICt on frame:', winPath);
                                return { diList: tempDIs, win: w };
                            }
                        }

                        if (typeof w.showDaftarDI === 'function') {
                            try {
                                const fnStr = w.showDaftarDI.toString();
                                const marker = 'lstdi =';
                                const startIndex = fnStr.indexOf(marker);
                                if (startIndex !== -1) {
                                    const arrayStartIndex = fnStr.indexOf('[', startIndex);
                                    if (arrayStartIndex !== -1) {
                                        let bracketCount = 1;
                                        let currentIndex = arrayStartIndex + 1;
                                        while (bracketCount > 0 && currentIndex < fnStr.length) {
                                            const char = fnStr[currentIndex];
                                            if (char === '[') bracketCount++;
                                            else if (char === ']') bracketCount--;
                                            currentIndex++;
                                        }
                                        const jsonStr = fnStr.substring(arrayStartIndex, currentIndex);
                                        const parsed = JSON.parse(jsonStr);
                                        if (parsed && parsed.length > 0) {
                                            console.log('[Terralink Alt+d] Found DI list from showDaftarDI on frame:', winPath);
                                            return { diList: parsed, win: w };
                                        }
                                    }
                                }
                            } catch(e) {}
                        }

                        if (w.__latestDIList && w.__latestDIList.length > 0) {
                            console.log('[Terralink Alt+d] Found DI list from __latestDIList on frame:', winPath);
                            return { diList: w.__latestDIList, win: w };
                        }

                        for (let key in w) {
                            try {
                                if (Array.isArray(w[key]) && w[key].length > 0) {
                                    let first = w[key][0];
                                    if (first && (first.DaftarIsianId || first.daftarIsianId)) {
                                        console.log(\`[Terralink Alt+d] Found DI list in global array window.\${key} on frame:\`, winPath);
                                        return { diList: w[key], win: w };
                                    }
                                }
                            } catch(e) {}
                        }

                        if (typeof w.jQuery !== 'undefined') {
                            let foundGridData = null;
                            w.jQuery('.k-grid').each(function() {
                                try {
                                    var grid = w.jQuery(this).data('kendoGrid');
                                    if (grid && grid.dataSource) {
                                        var data = grid.dataSource.data();
                                        if (data && data.length > 0) {
                                            var first = data[0];
                                            if (first && (first.DaftarIsianId || first.daftarIsianId)) {
                                                foundGridData = Array.from(data);
                                            }
                                        }
                                    }
                                } catch(e) {}
                            });
                            if (foundGridData) {
                                console.log('[Terralink Alt+d] Found DI list from Kendo Grid on frame:', winPath);
                                return { diList: foundGridData, win: w };
                            }
                        }

                        if (w.frames && w.frames.length > 0) {
                            for (let i = 0; i < w.frames.length; i++) {
                                try {
                                    const res = searchFrames(w.frames[i]);
                                    if (res) return res;
                                } catch(frameErr) {
                                    console.warn('[Terralink Alt+d] Skipping frame access error:', frameErr.message);
                                }
                            }
                        }
                    } catch(e) {}
                    return null;
                }

                const searchResult = searchFrames(window);
                if (searchResult) {
                    diList = searchResult.diList;
                    targetWindow = searchResult.win;
                }

                if (!diList || diList.length === 0) {
                    alert('Tidak ditemukan daftar DI di halaman ini.');
                    return;
                }

                const path = targetWindow.location.pathname.toLowerCase();
                const isUkur = path.includes('pengukuran');
                const isCatatan = path.includes('catatan') || path.includes('roya') || window.document.querySelector('.side-panel.active') !== null || targetWindow.document.querySelector('.side-panel.active') !== null;

                console.log('[Terralink Alt+d] path:', path);
                console.log('[Terralink Alt+d] isCatatan:', isCatatan);
                console.log('[Terralink Alt+d] diList:', JSON.stringify(diList));

                const seen = new Map();
                const toDelete = [];

                for (const item of diList) {
                    const kodeDI = getVal(item, ['KodeDI', 'kodeDI', 'kodeDi', 'KodeDi']) || '';
                    const nomor = getVal(item, ['Nomor', 'nomor']) || '';
                    const tahun = getVal(item, ['Tahun', 'tahun']) || '';

                    const key = isCatatan ? kodeDI.toUpperCase() : \`\${kodeDI}_\${nomor}_\${tahun}\`.toUpperCase();
                    const duplicate = seen.has(key);
                    console.log('[Terralink Alt+d] Checking item:', kodeDI, nomor, tahun, 'key:', key, 'duplicate:', duplicate);

                    if (duplicate) {
                        toDelete.push(item);
                    } else {
                        seen.set(key, item);
                    }
                }

                console.log('[Terralink Alt+d] toDelete count:', toDelete.length);

                if (toDelete.length === 0) {
                    alert('Tidak ada DI ganda yang ditemukan.');
                    return;
                }

                let msg = \`Ditemukan \${toDelete.length} DI ganda. Hapus entri duplikat berikut?\\n\\n\`;
                toDelete.forEach((item, index) => {
                    const kodeDI = getVal(item, ['KodeDI', 'kodeDI', 'kodeDi', 'KodeDi']) || '';
                    const nomor = getVal(item, ['Nomor', 'nomor']) || '';
                    const tahun = getVal(item, ['Tahun', 'tahun']) || '';
                    msg += \`\${index + 1}. \${kodeDI} No. \${nomor} Tahun \${tahun}\\n\`;
                });

                if (!confirm(msg)) {
                    return;
                }

                console.log('Memulai penghapusan DI ganda...');

                const endpoint = isUkur ? '/DokumenPengukuran/HapusDIDokukur' : '/DokumenHak/HapusDICatatan';

                const tokenEl = targetWindow.document.querySelector('input[name="__RequestVerificationToken"]');
                const tokenVal = tokenEl ? tokenEl.value : '';

                for (let i = 0; i < toDelete.length; i++) {
                    const item = toDelete[i];
                    const dVal = getVal(item, ['DaftarIsianId', 'daftarIsianId']);
                    const cVal = getVal(item, ['DokumenId', 'dokumenId', 'SuratUkurId', 'suratUkurId']);
                    
                    let tVal = getVal(item, ['TipedokumenId', 'tipedokumenId', 'TipeDokumenId']);
                    if (!tVal) {
                        tVal = isUkur ? 'SU' : (isCatatan ? 'Catatan' : 'BT1');
                    } else if (isCatatan) {
                        tVal = 'Catatan';
                    }

                    const bEl = targetWindow.document.getElementById('DokumenhakId') || 
                                targetWindow.document.getElementById('BukuTanahId') || 
                                targetWindow.document.querySelector('[name="DokumenhakId"]') || 
                                targetWindow.document.querySelector('[name="BukuTanahId"]');
                    const bVal = bEl ? bEl.value : cVal;

                    const kodeDI = getVal(item, ['KodeDI', 'kodeDI', 'kodeDi', 'KodeDi']) || '';
                    const nomor = getVal(item, ['Nomor', 'nomor']) || '';

                    console.log(\`Menghapus duplikat: \${kodeDI} No. \${nomor}...\`);

                    const params = new URLSearchParams();
                    params.append('d', dVal || '');
                    if (isUkur) {
                        params.append('s', cVal || '');
                        params.append('t', tVal);
                    } else {
                        params.append('c', cVal || '');
                        params.append('b', bVal || cVal || '');
                        params.append('t', tVal);
                    }

                    if (tokenVal) {
                        params.append('__RequestVerificationToken', tokenVal);
                    }

                    try {
                        const response = await fetch(endpoint, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                'Sent-Time': new Date().toString()
                            },
                            body: params.toString()
                        });
                        const text = await response.text();
                        console.log(\`Respon hapus \${kodeDI} No. \${nomor}:\`, text);
                    } catch (err) {
                        console.error(\`Gagal menghapus \${kodeDI} No. \${nomor}:\`, err);
                    }

                    if (i < toDelete.length - 1) {
                        const delay = 1000 + Math.random() * 500;
                        console.log(\`Menunggu \${delay.toFixed(0)}ms...\`);
                        await new Promise(resolve => setTimeout(resolve, delay));
                    }
                }

                if (isUkur) {
                    alert('Penghapusan DI ganda selesai. Silakan klik tombol "Selesai perbaikan data (Simpan)" untuk menyimpan perubahan.');
                } else if (isCatatan) {
                    alert('Penghapusan DI ganda selesai. Silakan simpan catatan atau muat ulang halaman untuk memperbarui tampilan.');
                } else {
                    const saveBtn = targetWindow.document.getElementById('etUATenTeded') || 
                                    targetWindow.document.querySelector('button[title="Simpan perubahan"]') || 
                                    Array.from(targetWindow.document.querySelectorAll('button')).find(btn => btn.querySelector('.fa-save') || btn.textContent.includes('Simpan'));
                    if (saveBtn) {
                        console.log('Mengklik tombol Simpan...');
                        saveBtn.click();
                    } else {
                        alert('Penghapusan DI ganda selesai. Tombol Simpan tidak ditemukan.');
                    }
                }
            })();
        `).catch((err) => {
            log('[ERROR] executeJavaScript Alt+d', err);
        });
    }
}

function handleShortcuts(event, input, webContents, win) {
    if (input.type !== 'keyDown') return;

    const { getWindowState, getActiveView, switchToTab, createNewTab, closeTab, createNewWindow, getNextZoomFactor } = require('./window-manager');
    const { saveActiveForm, executeProfileFill } = require('./autofill-manager');

    if (!win) win = BrowserWindow.fromWebContents(webContents) || state.mainWindow;
    if (!win) return;
    const winState = getWindowState(win);
    const tabs = winState.tabs;
    const activeTabId = winState.activeTabId;

    let nextTabHotkey = state.autoFillTemplate._tabNextHotkey || 'Ctrl+Tab';
    if (typeof nextTabHotkey === 'object' && nextTabHotkey !== null) nextTabHotkey = nextTabHotkey.value;

    let prevTabHotkey = state.autoFillTemplate._tabPrevHotkey || 'Ctrl+Shift+Tab';
    if (typeof prevTabHotkey === 'object' && prevTabHotkey !== null) prevTabHotkey = prevTabHotkey.value;

    let searchHotkey = state.autoFillTemplate._tabSearchHotkey || 'Alt+c';
    if (typeof searchHotkey === 'object' && searchHotkey !== null) searchHotkey = searchHotkey.value;

    let deleteDIHotkey = state.autoFillTemplate._tabDeleteDuplicateDIHotkey || 'Alt+d';
    if (typeof deleteDIHotkey === 'object' && deleteDIHotkey !== null) deleteDIHotkey = deleteDIHotkey.value;

    if (matchInputToAccelerator(input, nextTabHotkey)) {
        event.preventDefault();
        const tabIds = Object.keys(tabs);
        if (tabIds.length > 1) {
            const nextTabId = tabIds[(tabIds.indexOf(activeTabId) + 1) % tabIds.length];
            setTimeout(() => {
                switchToTab(win, nextTabId);
            }, 0);
        }
        return;
    }

    if (matchInputToAccelerator(input, prevTabHotkey)) {
        event.preventDefault();
        const tabIds = Object.keys(tabs);
        if (tabIds.length > 1) {
            const prevTabId = tabIds[(tabIds.indexOf(activeTabId) - 1 + tabIds.length) % tabIds.length];
            setTimeout(() => {
                switchToTab(win, prevTabId);
            }, 0);
        }
        return;
    }

    if (matchInputToAccelerator(input, 'Ctrl+T')) {
        event.preventDefault();
        setTimeout(() => {
            createNewTab(win);
        }, 0);
        return;
    }

    if (matchInputToAccelerator(input, 'Ctrl+N')) {
        event.preventDefault();
        setTimeout(() => {
            createNewWindow();
        }, 0);
        return;
    }

    if (matchInputToAccelerator(input, 'Ctrl+W')) {
        event.preventDefault();
        if (activeTabId) {
            setTimeout(() => {
                closeTab(win, activeTabId);
            }, 0);
        }
        return;
    }

    if (input.control && (input.key === '=' || input.key === '+')) {
        event.preventDefault();
        if (activeTabId && winState.tabs[activeTabId]) {
            const tab = winState.tabs[activeTabId];
            const currentFactor = tab.zoomFactor || 1.0;
            const nextFactor = getNextZoomFactor(currentFactor, 1);
            tab.zoomFactor = nextFactor;
            if (tab.view && !tab.view.webContents.isDestroyed()) {
                tab.view.webContents.send('set-tab-zoom', nextFactor);
                win.webContents.send('zoom-changed', nextFactor);
            }
        }
        return;
    }

    if (input.control && input.key === '-') {
        event.preventDefault();
        if (activeTabId && winState.tabs[activeTabId]) {
            const tab = winState.tabs[activeTabId];
            const currentFactor = tab.zoomFactor || 1.0;
            const nextFactor = getNextZoomFactor(currentFactor, -1);
            tab.zoomFactor = nextFactor;
            if (tab.view && !tab.view.webContents.isDestroyed()) {
                tab.view.webContents.send('set-tab-zoom', nextFactor);
                win.webContents.send('zoom-changed', nextFactor);
            }
        }
        return;
    }

    if (input.control && input.key === '0') {
        event.preventDefault();
        if (activeTabId && winState.tabs[activeTabId]) {
            const tab = winState.tabs[activeTabId];
            tab.zoomFactor = 1.0;
            if (tab.view && !tab.view.webContents.isDestroyed()) {
                tab.view.webContents.send('set-tab-zoom', 1.0);
                win.webContents.send('zoom-changed', 1.0);
            }
        }
        return;
    }

    if (matchInputToAccelerator(input, searchHotkey)) {
        event.preventDefault();
        triggerTabSearch(win);
        return;
    }

    if (matchInputToAccelerator(input, deleteDIHotkey)) {
        event.preventDefault();
        triggerDeleteDuplicateDI(win);
        return;
    }

    if (matchInputToAccelerator(input, 'Alt+Shift+S')) {
        event.preventDefault();
        saveActiveForm(win);
        return;
    }

    if (matchInputToAccelerator(input, 'Alt+Shift+P')) {
        event.preventDefault();
        const profileNames = Object.keys(state.autoFillTemplate.profiles || {}).filter(k => k !== 'sso_login');
        if (profileNames.length > 1) {
            const currentIndex = profileNames.indexOf(state.autoFillTemplate._activeProfile);
            const nextProfileName = profileNames[(currentIndex + 1) % profileNames.length];
            state.autoFillTemplate._activeProfile = nextProfileName;
            fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
            const { broadcastToAllWindows } = require('./window-manager');
            broadcastToAllWindows('active-profile-changed', nextProfileName);
            broadcastToAllWindows('show-notification', `Profil Aktif: ${nextProfileName}`);
        }
        return;
    }

    for (const profileName in state.autoFillTemplate.profiles) {
        if (profileName === 'sso_login') continue;
        const profile = state.autoFillTemplate.profiles[profileName];
        let hotkeyStr = profile._hotkey;
        if (typeof hotkeyStr === 'object' && hotkeyStr !== null) hotkeyStr = hotkeyStr.value;
        if (typeof hotkeyStr === 'string' && hotkeyStr.trim() !== '') {
            if (matchInputToAccelerator(input, hotkeyStr)) {
                event.preventDefault();
                executeProfileFill(win, profileName);
                return;
            }
        }
    }

    if (input.key === 'Escape') {
        const activeView = getActiveView(win);
        if (activeView && !activeView.webContents.isDestroyed()) {
            activeView.webContents.executeJavaScript(`
                (function() {
                    function closeActivePanel(w) {
                        try {
                            if (w.document.querySelector('.swal-overlay--show') || 
                                w.document.querySelector('.sweet-overlay') ||
                                w.document.querySelector('.select2-container--open') ||
                                Array.from(w.document.querySelectorAll('.ui-autocomplete, .ui-menu, .k-list-container')).some(el => el.style.display !== 'none' && el.style.visibility !== 'hidden')) {
                                return true; 
                            }

                            const activePanel = w.document.querySelector('.side-panel.active');
                            if (activePanel) {
                                const closeBtn = activePanel.querySelector('.cls-sp button');
                                if (closeBtn) {
                                    closeBtn.click();
                                    console.log('[Terralink] Closed active side panel via Escape hotkey on frame:', w.location.pathname);
                                    return true;
                                }
                            }

                            if (w.frames && w.frames.length > 0) {
                                for (let i = 0; i < w.frames.length; i++) {
                                    try {
                                        if (closeActivePanel(w.frames[i])) {
                                            return true;
                                        }
                                    } catch(e) {}
                                }
                            }
                        } catch(e) {}
                        return false;
                    }
                    closeActivePanel(window);
                })();
            `).catch(() => {});
        }
    }

    if (matchInputToAccelerator(input, 'F12')) {
        event.preventDefault();
        if (win && !win.isDestroyed()) {
            if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
            else win.webContents.openDevTools({ mode: 'detach' });
        }
        return;
    }

    if (matchInputToAccelerator(input, 'CmdOrCtrl+Shift+I') || matchInputToAccelerator(input, 'Ctrl+Shift+I')) {
        event.preventDefault();
        const view = getActiveView(win);
        if (view && !view.webContents.isDestroyed() && activeTabId) {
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
        return;
    }

    if (matchInputToAccelerator(input, 'F11')) {
        event.preventDefault();
        if (win && !win.isDestroyed()) {
            win.setFullScreen(!win.isFullScreen());
        }
        return;
    }
}

function registerDynamicHotkeys() {
    globalShortcut.unregisterAll();
    const { broadcastToAllWindows } = require('./window-manager');
    const { saveActiveForm, executeProfileFill } = require('./autofill-manager');

    for (const profileName in state.autoFillTemplate.profiles) {
        if (profileName === 'sso_login') continue;
        const profile = state.autoFillTemplate.profiles[profileName];
        let hotkeyStr = profile._hotkey;
        if (typeof hotkeyStr === 'object' && hotkeyStr !== null) hotkeyStr = hotkeyStr.value;
        if (typeof hotkeyStr === 'string' && hotkeyStr.trim() !== '') {
            globalShortcut.register(hotkeyStr, () => executeProfileFill(undefined, profileName));
        }
    }

    let searchHotkey = state.autoFillTemplate._tabSearchHotkey;
    if (typeof searchHotkey === 'object' && searchHotkey !== null) searchHotkey = searchHotkey.value;
    if (typeof searchHotkey === 'string' && searchHotkey.trim() !== '') {
        globalShortcut.register(searchHotkey, () => triggerTabSearch());
    }

    globalShortcut.register('Alt+Shift+S', () => saveActiveForm());
    globalShortcut.register('Alt+Shift+P', () => {
        const profileNames = Object.keys(state.autoFillTemplate.profiles || {}).filter(k => k !== 'sso_login');
        if (profileNames.length > 1) {
            const currentIndex = profileNames.indexOf(state.autoFillTemplate._activeProfile);
            const nextProfileName = profileNames[(currentIndex + 1) % profileNames.length];
            state.autoFillTemplate._activeProfile = nextProfileName;
            fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
            broadcastToAllWindows('active-profile-changed', nextProfileName);
            broadcastToAllWindows('show-notification', `Profil Aktif: ${nextProfileName}`);
        }
    });

    let deleteDIHotkey = state.autoFillTemplate._tabDeleteDuplicateDIHotkey;
    if (typeof deleteDIHotkey === 'object' && deleteDIHotkey !== null) deleteDIHotkey = deleteDIHotkey.value;
    if (typeof deleteDIHotkey === 'string' && deleteDIHotkey.trim() !== '') {
        globalShortcut.register(deleteDIHotkey, () => triggerDeleteDuplicateDI());
    }
}

module.exports = {
    matchInputToAccelerator,
    triggerTabSearch,
    triggerDeleteDuplicateDI,
    handleShortcuts,
    registerDynamicHotkeys
};
