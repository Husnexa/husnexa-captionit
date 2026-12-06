/** Preload for the desktop window: gives the page a small, fixed set of update actions. */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ucsDesktop', {
  update: {
    getState: () => ipcRenderer.invoke('ucs-update:get'),
    check: () => ipcRenderer.invoke('ucs-update:check'),
    download: () => ipcRenderer.invoke('ucs-update:download'),
    install: () => ipcRenderer.invoke('ucs-update:install'),
    /** Calls back with every new state; returns a function that stops listening. */
    onState: (callback) => {
      const handler = (_event, next) => callback(next);
      ipcRenderer.on('ucs-update:state', handler);
      return () => ipcRenderer.removeListener('ucs-update:state', handler);
    },
  },
});
