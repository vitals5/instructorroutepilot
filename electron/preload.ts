import { contextBridge, ipcRenderer } from 'electron';

const api = {
  isElectron: true as const,
  platform: process.platform,
  fetchOsmJson: (url: string) => ipcRenderer.invoke('net:fetchOsmJson', url),
  saveFileDialog: (options: {
    defaultPath: string;
    filters: Array<{ name: string; extensions: string[] }>;
    content: string;
  }) => ipcRenderer.invoke('dialog:saveFile', options),
};

contextBridge.exposeInMainWorld('irpElectron', api);
