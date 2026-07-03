// File: app/pairing-preload.js
const { contextBridge, ipcRenderer } = require('electron');

const channels = [
  'bridge:connection-changed',
  'bridge:data-received',
  'bridge:pairing-info-updated',
  'queue:updated'
];

const bus = {};
channels.forEach(ch => { bus[ch] = []; });

function on(channel, fn) {
  if (bus[channel] && typeof fn === 'function') {
    bus[channel].push(fn);
    return () => {
      const i = bus[channel].indexOf(fn);
      if (i > -1) bus[channel].splice(i, 1);
    };
  }
  return () => {};
}

channels.forEach(channel => {
  ipcRenderer.on(channel, (event, ...args) => {
    bus[channel].forEach(fn => fn(...args));
  });
});

contextBridge.exposeInMainWorld('secureBridge', {
  getPairingInfo:             () => ipcRenderer.invoke('bridge:get-pairing-info'),
  getBridgeStatus:            () => ipcRenderer.invoke('bridge:get-status'),
  disconnectClients:          () => ipcRenderer.send('bridge:disconnect-clients'),
  regenerateToken:            () => ipcRenderer.send('bridge:regenerate-token'),
  onBridgeConnectionChanged:  (fn) => on('bridge:connection-changed', fn),
  onBridgeDataReceived:       (fn) => on('bridge:data-received', fn),
  onBridgePairingInfoUpdated: (fn) => on('bridge:pairing-info-updated', fn),
  closeWindow:                () => ipcRenderer.send('bridge:close-pairing-window'),

  // Scanned Queue Operations
  getQueue:                   () => ipcRenderer.invoke('queue:get'),
  deleteRecord:               (id) => ipcRenderer.send('queue:delete', id),
  integrateRecord:            (id) => ipcRenderer.invoke('queue:integrate', id),
  onQueueUpdated:             (fn) => on('queue:updated', fn)
});
