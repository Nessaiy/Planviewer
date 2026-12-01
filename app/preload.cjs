'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('pv', {
  getInitial: () => ipcRenderer.invoke('get-initial'),
  openDialog: () => ipcRenderer.invoke('open-dialog'),
  readFile: (p) => ipcRenderer.invoke('read-file', p),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return null; } },
  saveAnnotations: (filePath, json) => ipcRenderer.invoke('save-annotations', filePath, json),
  loadAnnotationsDialog: () => ipcRenderer.invoke('load-annotations-dialog'),
  savePng: (name, dataUrl) => ipcRenderer.invoke('save-png', name, dataUrl),
  savePdf: (suggestedPath, bytes) => ipcRenderer.invoke('save-pdf', suggestedPath, bytes),
  copyImage: (dataUrl) => ipcRenderer.invoke('copy-image', dataUrl),
  copyText: (t) => ipcRenderer.invoke('copy-text', t),
  setDirty: (d) => ipcRenderer.send('set-dirty', d),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  saveUi: (ui) => ipcRenderer.send('save-ui-settings', ui),
  newWindow: () => ipcRenderer.send('new-window'),
  showInFolder: (p) => ipcRenderer.send('show-in-folder', p),
  closeNow: () => ipcRenderer.send('close-now'),
  onSaveBeforeClose: (cb) => ipcRenderer.on('save-before-close', () => cb()),
  onOpenFiles: (cb) => ipcRenderer.on('open-files', (e, files) => cb(Array.isArray(files) ? files.filter(f => typeof f === 'string') : []))
});
