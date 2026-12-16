const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pxl', {
  platform: process.platform,
  save: (name, data) => ipcRenderer.invoke('save', { name, data }),
  onFiles: cb => ipcRenderer.on('files', (_e, files) => cb(files)),
  onCommand: cb => ipcRenderer.on('cmd', (_e, cmd) => cb(cmd)),
  saveMany: files => ipcRenderer.invoke('saveMany', { files }),
  csvOpen: () => ipcRenderer.invoke('csv:open'),
  csvLink: suggest => ipcRenderer.invoke('csv:link', suggest),
  csvSave: (target, text) => ipcRenderer.invoke('csv:save', { target, text }),
  onStream: h => ipcRenderer.on('stream', (_e, m) => { if (m.kind === 'begin') h.begin(m.name, m.size); else if (m.kind === 'chunk') h.chunk(m.data); else h.end(); })
});
