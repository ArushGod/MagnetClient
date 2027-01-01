const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mc', {
  call: async (ch, arg) => { const r = await ipcRenderer.invoke(ch, arg); if (r && r.__err) throw new Error(r.__err); return r; },
  on: (ch, cb) => ipcRenderer.on(ch, (_, d) => cb(d)),
});
