'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('assistant', {
  send: (cmd, arg) => ipcRenderer.send('assistant', cmd, arg),
  on: (cb) => ipcRenderer.on('assistant-state', (_e, data) => cb(data)),
  onAudio: (cb) => ipcRenderer.on('assistant-audio', (_e, msg) => cb(msg)),
});
