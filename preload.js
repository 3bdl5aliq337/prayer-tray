const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('prayer', {
  payload: () => ipcRenderer.invoke('payload'),
  height: (h) => ipcRenderer.send('height', h),
  done: () => ipcRenderer.send('done'),
  fade: (ms, hold) => ipcRenderer.send('fade', ms, hold),
  clip: (id) => ipcRenderer.invoke('clip', id),
  whoosh: () => ipcRenderer.invoke('whoosh'),
  reciting: () => ipcRenderer.send('reciting'), // tells the other windows to stop theirs
  onHush: (fn) => ipcRenderer.on('hush', () => fn()),
  sceneDepth: () => ipcRenderer.invoke('sceneDepth'),
  nameStyle: (s) => ipcRenderer.send('nameStyle', s),
  editSwitch: (k) => ipcRenderer.send('editSwitch', k),
  hover: () => ipcRenderer.invoke('hover'),
  read: () => ipcRenderer.send('read'),
});
