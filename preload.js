/***************************************************************************************************
 * Preload Script (preload.js)
 * Exposes secure APIs to renderer process including IP-based location.
 ***************************************************************************************************/
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Wi-Fi related functions
    getWifiSignal: () => ipcRenderer.invoke('get-wifi-signal'),
    setWifiSignalOverride: (signal) => ipcRenderer.send('set-wifi-signal-override', signal),
    
    // Location functions (now using IP-based location)
    getCurrentLocation: () => ipcRenderer.invoke('get-current-location'),
    logLocationToCSV: (latitude, longitude, metadata) => ipcRenderer.invoke('log-location-to-csv', latitude, longitude, metadata),
    
    // File operations
    readCsvFile: () => ipcRenderer.invoke('read-csv-file'),
    
    // Window controls
    minimizeApp: () => ipcRenderer.send('minimize-app'),
    closeApp: () => ipcRenderer.send('close-app')
});