const { contextBridge, ipcRenderer } = require('electron');

// 暴露安全的API给前端
contextBridge.exposeInMainWorld('electronAPI', {
    // 配置相关
    getConfig: () => ipcRenderer.invoke('get-config'),
    saveConfig: (config) => ipcRenderer.invoke('save-config', config),
    selectDownloadDir: () => ipcRenderer.invoke('select-download-dir'),
    
    // 服务器相关
    getServerPort: () => ipcRenderer.invoke('get-server-port'),
    onServerReady: (callback) => ipcRenderer.on('server-ready', callback),
    
    // 环境检查
    checkPython: () => ipcRenderer.invoke('check-python'),
    checkFFmpeg: () => ipcRenderer.invoke('check-ffmpeg')
});