const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', { isDesktop: true, version: ipcRenderer.sendSync('app-version') });
