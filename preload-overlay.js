'use strict';
// Préchargement des calques Nexa (introduction, palette de commandes)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  send: (cmd, arg) => ipcRenderer.send('overlay', cmd, arg),
  invoke: (cmd, arg) => ipcRenderer.invoke('overlay:invoke', cmd, arg),
  on: (cb) => ipcRenderer.on('overlay-state', (_e, data) => cb(data)),
});
