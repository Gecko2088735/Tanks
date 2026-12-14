'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tanksAPI', {
  loadSave: () => ipcRenderer.sendSync('save:load'),
  writeSave: (data) => ipcRenderer.send('save:write', data),
  setFullscreen: (on) => ipcRenderer.send('win:fullscreen', !!on),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openUpdatePage: () => ipcRenderer.send('update:open'),
  quit: () => ipcRenderer.send('app:quit')
});
