'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('opengravityDesktop', {
  isDesktop: true,
  getInfo: () => ipcRenderer.invoke('og-pc:info'),
  listDir: (targetPath) => ipcRenderer.invoke('og-pc:list-dir', targetPath),
  readFile: (filePath) => ipcRenderer.invoke('og-pc:read-file', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('og-pc:write-file', filePath, content),
  openPath: (targetPath) => ipcRenderer.invoke('og-pc:open-path', targetPath),
  runCommand: (command, cwd) => ipcRenderer.invoke('og-pc:run-command', command, cwd),
});
