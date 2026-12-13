'use strict';
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const SF = require('./src/shared/savefile');

if (process.env.TANKS_USERDATA) app.setPath('userData', process.env.TANKS_USERDATA);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;
const consoleErrors = [];
const savePath = () => path.join(app.getPath('userData'), 'tanks-save.json');

function createWindow() {
  const save = SF.load(savePath());
  win = new BrowserWindow({
    width: 1280, height: 720, minWidth: 640, minHeight: 460,
    fullscreen: save.options.fullscreen && !process.env.TANKS_WINDOWED,
    backgroundColor: '#0d0905', title: 'Tanks', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  if (process.platform === 'darwin') {
    // macOS needs an app menu so Cmd+Q, Cmd+H and Cmd+M work.
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }
  win.once('ready-to-show', () => win.show());
  win.webContents.on('console-message', (...args) => {
    // Electron changed this event's shape across versions, so accept both.
    const ev = args[0];
    let level, message, line, source;
    if (ev && typeof ev.message === 'string') { level = ev.level; message = ev.message; line = ev.lineNumber; source = ev.sourceId; }
    else { level = args[1]; message = args[2]; line = args[3]; source = args[4]; }
    const isError = level === 'error' || level === 3;
    if (isError) consoleErrors.push(message + ' (' + source + ':' + line + ')');
    if (process.env.TANKS_LOG || isError) console.log('[renderer ' + level + '] ' + message + ' (' + source + ':' + line + ')');
  });
  win.webContents.on('render-process-gone', (e, d) => { consoleErrors.push('render process gone: ' + d.reason); console.log('[renderer gone] ' + d.reason); });
  win.loadFile(path.join(__dirname, 'index.html'));
  return win;
}

ipcMain.on('save:load', (e) => { e.returnValue = SF.load(savePath()); });
ipcMain.on('save:write', (e, data) => { try { SF.write(savePath(), data); } catch (err) { console.error('save failed', err); } });
ipcMain.on('win:fullscreen', (e, on) => { if (win) win.setFullScreen(!!on); });
ipcMain.on('app:quit', () => app.quit());

const gotLock = process.env.TANKS_NO_LOCK ? true : app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  if (!process.env.TANKS_NO_AUTOSTART) {
    app.whenReady().then(createWindow);
  }
  app.on('window-all-closed', () => app.quit());
}

module.exports = { createWindow, getWindow: () => win, savePath, consoleErrors };
