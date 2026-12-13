'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// classe du système (os-win32, os-darwin, os-linux) pour adapter la barre d'onglets
window.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('os-' + process.platform));

const CHANNELS = ['state', 'focus-address', 'find-open', 'find-close', 'find-result', 'downloads', 'toast', 'sfx', 'wake', 'tabs-slept', 'split-layout'];

contextBridge.exposeInMainWorld('nexaUI', {
  send: (cmd, arg) => ipcRenderer.send('ui', cmd, arg),
  suggest: (text) => ipcRenderer.invoke('ui:suggest', text),
  on: (channel, cb) => {
    if (!CHANNELS.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  },
});
