'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tanksAPI', {
  loadSave: () => ipcRenderer.sendSync('save:load'),
  writeSave: (data) => ipcRenderer.send('save:write', data),
  setFullscreen: (on) => ipcRenderer.send('win:fullscreen', !!on),
  quit: () => ipcRenderer.send('app:quit')
});
