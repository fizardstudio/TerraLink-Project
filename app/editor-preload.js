// File: app/editor-preload.js
// Context: Preload script for the editor window to securely expose IPC channels for template management.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('editorBridge', {
    // Function to request data when the editor window is initialized
    getTemplateData: () => ipcRenderer.invoke('get-template-data'),

    // Function to transmit data payload to the main process when the editor saves
    saveTemplateData: (updatedTemplate) => ipcRenderer.send('save-template-data', updatedTemplate)
});