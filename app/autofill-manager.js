const { app, BrowserWindow, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const state = require('./state');
const { log } = require('./logger');
const defaultTemplate = require('./default-template');

function migrateProfileToAdvancedMode(profile) {
    if (!profile) return {};
    const newProfile = {};
    let needsMigration = false;
    for (const key in profile) {
        if (key.startsWith('_')) {
            if (typeof profile[key] === 'object' && profile[key] !== null) {
                newProfile[key] = profile[key].value || '';
                needsMigration = true;
            } else { newProfile[key] = profile[key]; }
            continue;
        }
        if (typeof profile[key] !== 'object' || profile[key] === null || !('value' in profile[key])) {
            needsMigration = true;
            newProfile[key] = { value: profile[key], mode: 'save' };
        } else {
            if (!profile[key].mode) { profile[key].mode = 'save'; needsMigration = true; }
            newProfile[key] = profile[key];
        }
    }
    return newProfile;
}

function synchronizeProfileCheckboxData(profile) {
    if (!profile) return profile;
    const truthyValues = ['1', 1, true, 'true', 'on'];
    const atasNamaKeys = Object.keys(profile).filter(k => k.startsWith('AtasNama'));
    for (const atasNamaKey of atasNamaKeys) {
        const anKey = atasNamaKey.replace('AtasNama', 'An');
        if (profile[atasNamaKey] && profile[anKey]) {
            const isChecked = truthyValues.includes(profile[atasNamaKey].value);
            profile[anKey].value = isChecked ? '1' : '0';
            profile[atasNamaKey].value = isChecked ? '1' : '0';
        }
    }
    return profile;
}

async function fillActiveForm(win) {
    const { getActiveView } = require('./window-manager');
    const view = getActiveView(win);
    if (!view || view.webContents.isDestroyed()) return;
    const activeProfileName = state.autoFillTemplate._activeProfile || Object.keys(state.autoFillTemplate.profiles)[0];
    let templateData = state.autoFillTemplate.profiles[activeProfileName];
    if (!templateData) return;
    templateData = synchronizeProfileCheckboxData(templateData);

    const script = `
    (async function() {
      const data = ${JSON.stringify(templateData)};
      const simpleKeys = []; const triggerKeys = [];
      
      const fillElement = async (key) => {
        if (key.startsWith('_')) return;
        const fieldData = data[key]; let value = fieldData.value; const mode = fieldData.mode || 'save';
        let el = document.getElementById('frmBukuTanah_' + key) || document.getElementById('frmDtlPemilik_' + key) || document.getElementById(key) || document.querySelector(\`[name="\${key}"]\`);
        
        if (el) {
          // Smart fallback: If idKantorSKBaru is set, resolve symbolic values dynamically based on select options
          if (key === 'idKantorSKBaru') {
            if (el.tagName === 'SELECT') {
              // Backward compatibility mapping for old templates
              if (value === '5C7D7CC3F914CA41E040A8C010012FB6') value = 'KANTAH';
              else if (value === 'A1DED793DAEFC64DE0400B0A9A144C4A' || value === 'A1DED793DADBC64DE0400B0A9A144C4A') value = 'KANWIL';
              else if (value === '980FECFC746D8C80E0400B0A9214067D') value = 'PUSAT';

              const validOptions = Array.from(el.options).filter(opt => opt.value && opt.value.trim() !== '');
              if (validOptions.length > 0) {
                if (!value || value.trim() === '' || value === 'KANTAH') {
                  const kantahOpt = validOptions.find(opt => opt.text.toLowerCase().includes('kantor pertanahan')) || validOptions[0];
                  value = kantahOpt.value;
                } else if (value === 'KANWIL') {
                  const kanwilOpt = validOptions.find(opt => opt.text.toLowerCase().includes('kantor wilayah') || opt.text.toLowerCase().includes('kanwil')) || validOptions[1] || validOptions[0];
                  value = kanwilOpt.value;
                } else if (value === 'PUSAT') {
                  const pusatOpt = validOptions.find(opt => opt.text.toLowerCase().includes('badan pertanahan')) || validOptions[2] || validOptions[validOptions.length - 1];
                  value = pusatOpt.value;
                }
              }
            }
          }

          let shouldSkip = false;
          if (mode === 'save') {
              if (el.type === 'checkbox') {
                  const shouldBeChecked = (value == '1' || value === true || value == 'true');
                  if(el.checked === shouldBeChecked) shouldSkip = true;
              } else if (el.value && el.value.trim() !== '') { shouldSkip = true; }
          }
          if(shouldSkip) return;
          
          if (el.type === 'checkbox') {
            const shouldBeChecked = (value == '1' || value === true || value == 'true');
            if (el.checked !== shouldBeChecked) { 
                el.checked = shouldBeChecked; 
                el.dispatchEvent(new Event('change', { bubbles: true })); 
            }
          } else {
            el.value = value; 
            el.dispatchEvent(new Event('input', { bubbles: true })); 
            el.dispatchEvent(new Event('change', { bubbles: true })); 
            
            if (el.tagName === 'SELECT') {
              if (typeof jQuery !== 'undefined') {
                try { jQuery(el).trigger('change'); } catch(e) {}
              } else if (typeof $ !== 'undefined') {
                try { $(el).trigger('change'); } catch(e) {}
              }
            }
          }
          
          await new Promise(resolve => setTimeout(resolve, 15));
        }
      };

      for (const key in data) {
        if (key.startsWith('_')) continue;
        const fieldData = data[key];
        const trigger = fieldData.inputType === 'select-trigger' || fieldData.inputType === 'input-trigger';
        if (trigger) { triggerKeys.push(key); } else { simpleKeys.push(key); }
      }
      
      for (const k of simpleKeys) await fillElement(k);
      for (const k of triggerKeys) await fillElement(k);
      
    })();
  `;
    view.webContents.executeJavaScript(script).catch(e => { });
}

function saveActiveForm(win) {
    const { getActiveView } = require('./window-manager');
    const view = getActiveView(win);
    if (!view || view.webContents.isDestroyed()) return;
    const activeProfileName = state.autoFillTemplate._activeProfile;
    const currentProfile = state.autoFillTemplate.profiles[activeProfileName];
    if (!currentProfile) return;

    const script = `
    (function(profileKeys) {
      const formData = {};
      for (const key of profileKeys) {
        if (key.startsWith('_')) continue;
        let el = document.getElementById('frmBukuTanah_' + key) || document.getElementById('frmDtlPemilik_' + key) || document.getElementById(key) || document.querySelector(\`[name="\${key}"]\`);
        if (el && el.type !== 'checkbox') formData[key] = el.value;
      }
      return formData;
    })(${JSON.stringify(Object.keys(currentProfile))});
  `;
    view.webContents.executeJavaScript(script).then(formDataFromWhitelist => {
        if (formDataFromWhitelist) {
            const newProfileData = {};
            for (const key in currentProfile) {
                if (Object.prototype.hasOwnProperty.call(formDataFromWhitelist, key)) {
                    const oldMode = currentProfile[key].mode || 'save';
                    const inputType = currentProfile[key].inputType;
                    newProfileData[key] = { value: formDataFromWhitelist[key], mode: oldMode };
                    if (inputType) newProfileData[key].inputType = inputType;
                } else { newProfileData[key] = currentProfile[key]; }
            }
            state.autoFillTemplate.profiles[activeProfileName] = newProfileData;
            fs.writeFileSync(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2));
        }
    }).catch(e => { });
}

function deleteTemplateFile(win) {
    if (!win || win.isDestroyed()) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    const parentWin = (win && !win.isDestroyed()) ? win : null;
    const templatePath = path.join(app.getPath('userData'), 'autofill-template.json');
    dialog.showMessageBox(parentWin, { type: 'warning', buttons: ['Hapus Template', 'Batal'], defaultId: 1, title: 'Konfirmasi', message: 'Apakah Anda yakin?' }).then(result => {
        if (result.response === 0) {
            if (fs.existsSync(templatePath)) fs.unlinkSync(templatePath);
            loadTemplateFromFile();
            const afterWin = (parentWin && !parentWin.isDestroyed()) ? parentWin : null;
            dialog.showMessageBox(afterWin, { title: 'Berhasil', message: 'Template berhasil dihapus.' });
        }
    });
}

function loadTemplateFromFile() {
    const templatePath = path.join(app.getPath('userData'), 'autofill-template.json');
    let hasUpdates = false;

    if (fs.existsSync(templatePath)) {
        try {
            let savedTemplate = JSON.parse(fs.readFileSync(templatePath, 'utf-8'));
            if (savedTemplate.profiles && savedTemplate._activeProfile) {
                for (const profileName in savedTemplate.profiles) {
                    let profile = savedTemplate.profiles[profileName];
                    profile = migrateProfileToAdvancedMode(profile);
                    profile = synchronizeProfileCheckboxData(profile);
                    savedTemplate.profiles[profileName] = profile;
                }
                for (const defProfile in defaultTemplate.profiles) {
                    if (!savedTemplate.profiles[defProfile]) {
                        savedTemplate.profiles[defProfile] = defaultTemplate.profiles[defProfile];
                        hasUpdates = true;
                    } else {
                        const savedProfile = savedTemplate.profiles[defProfile];
                        const defaultProfile = defaultTemplate.profiles[defProfile];
                        const orderedProfile = {};
                        let profileChanged = false;

                        const savedKeys = Object.keys(savedProfile);
                        const defaultKeys = Object.keys(defaultProfile);

                        for (const key of defaultKeys) {
                            if (savedProfile[key]) {
                                orderedProfile[key] = savedProfile[key];
                            } else {
                                orderedProfile[key] = defaultProfile[key];
                                profileChanged = true;
                            }
                        }

                        for (const key of savedKeys) {
                            if (!orderedProfile.hasOwnProperty(key)) {
                                orderedProfile[key] = savedProfile[key];
                                profileChanged = true;
                            }
                        }

                        if (JSON.stringify(savedKeys) !== JSON.stringify(Object.keys(orderedProfile))) {
                            profileChanged = true;
                        }

                        if (profileChanged) {
                            savedTemplate.profiles[defProfile] = orderedProfile;
                            hasUpdates = true;
                        }
                    }
                }
                if (savedTemplate._tabSearchHotkey === undefined) {
                    savedTemplate._tabSearchHotkey = defaultTemplate._tabSearchHotkey || '';
                    hasUpdates = true;
                }
                if (savedTemplate._tabDeleteDuplicateDIHotkey === undefined) {
                    savedTemplate._tabDeleteDuplicateDIHotkey = defaultTemplate._tabDeleteDuplicateDIHotkey || '';
                    hasUpdates = true;
                }
                if (savedTemplate._tabNextHotkey === undefined) {
                    savedTemplate._tabNextHotkey = defaultTemplate._tabNextHotkey || 'Ctrl+Tab';
                    hasUpdates = true;
                }
                if (savedTemplate._tabPrevHotkey === undefined) {
                    savedTemplate._tabPrevHotkey = defaultTemplate._tabPrevHotkey || 'Ctrl+Shift+Tab';
                    hasUpdates = true;
                }
                state.autoFillTemplate = savedTemplate;
            }
        } catch (e) { }
    } else {
        hasUpdates = true;
    }

    if (hasUpdates) {
        fs.writeFileSync(templatePath, JSON.stringify(state.autoFillTemplate, null, 2));
    }
}

function openEditorWindow(win) {
    const { globalShortcut } = require('electron');
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (state.editorWindow) { state.editorWindow.focus(); return; }

    globalShortcut.unregisterAll();

    let iconPath = path.join(__dirname, '../assets/icon.png');
    if (process.platform === 'win32') {
        iconPath = path.join(__dirname, '../assets/icon.ico');
    }

    const { getActiveView, getWindowState } = require('./window-manager');
    const activeView = getActiveView(win);
    if (activeView && win) {
        win.removeBrowserView(activeView);
    }

    state.editorWindow = new BrowserWindow({
        width: 600,
        height: 700,
        title: 'Editor Template',
        parent: win,
        modal: true,
        icon: iconPath,
        webPreferences: {
            preload: path.join(__dirname, 'editor-preload.js'),
            contextIsolation: true,
            sandbox: false
        }
    });
    state.editorWindow.loadFile(path.join(__dirname, '../src/editor.html'));
    
    state.editorWindow.webContents.on('context-menu', (event, params) => {
        const menuTemplate = [];
        
        if (params.misspelledWord) {
            if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
                params.dictionarySuggestions.forEach(suggestion => {
                    menuTemplate.push({
                        label: suggestion,
                        click: () => state.editorWindow.webContents.replaceMisspelling(suggestion)
                    });
                });
            } else {
                menuTemplate.push({ label: 'Tidak ada saran ejaan', enabled: false });
            }
            menuTemplate.push({ type: 'separator' });
        }
        
        if (params.isEditable) {
            menuTemplate.push({ label: 'Potong (Cut)', click: () => state.editorWindow.webContents.cut() });
            menuTemplate.push({ label: 'Salin (Copy)', click: () => state.editorWindow.webContents.copy() });
            menuTemplate.push({ label: 'Tempel (Paste)', click: () => state.editorWindow.webContents.paste() });
            menuTemplate.type = 'separator';
            menuTemplate.push({ label: 'Pilih Semua', click: () => state.editorWindow.webContents.selectAll() });
        } else if (params.selectionText) {
            menuTemplate.push({ label: 'Salin (Copy)', click: () => state.editorWindow.webContents.copy() });
        }
        
        if (menuTemplate.length > 0) {
            Menu.buildFromTemplate(menuTemplate).popup({ window: state.editorWindow });
        }
    });
    
    state.editorWindow.on('closed', () => {
        state.editorWindow = null;

        const winState = getWindowState(win);
        if (winState && winState.activeTabId && winState.tabs[winState.activeTabId] && win && !win.isDestroyed()) {
            win.setBrowserView(winState.tabs[winState.activeTabId].view);
            const bounds = win.getContentBounds();
            winState.tabs[winState.activeTabId].view.setBounds({ x: 0, y: 106, width: bounds.width, height: bounds.height - 106 });
            try {
                winState.tabs[winState.activeTabId].view.webContents.focus();
            } catch (e) { }
        }

        const { registerDynamicHotkeys } = require('./shortcut-manager');
        registerDynamicHotkeys();
    });
}

function executeProfileFill(win, profileName) {
    if (!win) win = BrowserWindow.getFocusedWindow() || state.mainWindow;
    if (!state.autoFillTemplate.profiles[profileName]) return;
    state.autoFillTemplate._activeProfile = profileName;
    fillActiveForm(win);
    if (win && !win.isDestroyed()) win.webContents.send('show-notification', `Profil Aktif: ${profileName}`);
    fs.writeFile(path.join(app.getPath('userData'), 'autofill-template.json'), JSON.stringify(state.autoFillTemplate, null, 2), () => { });
}

module.exports = {
    migrateProfileToAdvancedMode,
    synchronizeProfileCheckboxData,
    fillActiveForm,
    saveActiveForm,
    deleteTemplateFile,
    loadTemplateFromFile,
    openEditorWindow,
    executeProfileFill
};
