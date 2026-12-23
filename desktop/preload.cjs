const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("hengzoo", {
    platform: process.platform,
    read: (key) => ipcRenderer.sendSync("study-data", key),
    write: (key, data) => ipcRenderer.sendSync("study-data", key, data),
});
document.addEventListener("DOMContentLoaded", () => {
    document.documentElement.dataset.platform = process.platform;
});
