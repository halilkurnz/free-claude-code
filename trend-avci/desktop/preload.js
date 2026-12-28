'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  call: (method, params) => ipcRenderer.invoke('native', method, params ?? {}),
  onEvent: (callback) => ipcRenderer.on('native-event', (_e, data) => callback(data)),
});
