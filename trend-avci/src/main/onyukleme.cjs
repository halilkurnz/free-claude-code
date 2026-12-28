// Arayüz ile ana süreç arasındaki tek köprü.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('trend', {
  cagir: (ad, veri) => ipcRenderer.invoke('trend:islem', ad, veri),
  kilitlenince: (geri) => {
    ipcRenderer.on('trend:kilitlendi', () => geri());
  },
});
