/***************************************************************************************************
 * Main Process (main.js)
 * Manages splash screen, main window, and logs location to CSV using IP-based location.
 ***************************************************************************************************/
const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const { exec } = require('child_process');
const fs = require('fs');
const https = require('https');
const http = require('http');

let signalOverride = null;

// IP-based location function with multiple fallback APIs
async function getLocationFromIP() {
    const locationAPIs = [
        {
            name: 'ipapi.co',
            getLocation: (ip) => `https://ipapi.co/${ip}/json/`,
            parseResponse: (data) => ({
                latitude: data.latitude,
                longitude: data.longitude,
                city: data.city || 'Unknown',
                region: data.region || data.region_code || 'Unknown',
                country: data.country_name || data.country || 'Unknown'
            })
        },
        {
            name: 'ip-api.com',
            getLocation: (ip) => `http://ip-api.com/json/${ip}`,
            parseResponse: (data) => ({
                latitude: data.lat,
                longitude: data.lon,
                city: data.city || 'Unknown',
                region: data.regionName || data.region || 'Unknown',
                country: data.country || 'Unknown'
            })
        },
        {
            name: 'ipinfo.io',
            getLocation: (ip) => `https://ipinfo.io/${ip}/json`,
            parseResponse: (data) => {
                const [lat, lon] = (data.loc || '0,0').split(',');
                return {
                    latitude: parseFloat(lat),
                    longitude: parseFloat(lon),
                    city: data.city || 'Unknown',
                    region: data.region || 'Unknown',
                    country: data.country || 'Unknown'
                };
            }
        }
    ];

    return new Promise((resolve, reject) => {
        // First get public IP
        const ipReq = https.get('https://api.ipify.org?format=json', (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', async () => {
                try {
                    const ipData = JSON.parse(data);
                    const publicIP = ipData.ip;
                    console.log(`🌐 Public IP: ${publicIP}`);
                    
                    // Try each location API until one works
                    for (const api of locationAPIs) {
                        try {
                            console.log(`🔍 Trying ${api.name} for location...`);
                            
                            const location = await new Promise((apiResolve, apiReject) => {
                                const url = api.getLocation(publicIP);
                                const protocol = url.startsWith('https:') ? https : require('http');
                                
                                const locationReq = protocol.get(url, (locRes) => {
                                    let locationData = '';
                                    locRes.on('data', (chunk) => locationData += chunk);
                                    locRes.on('end', () => {
                                        try {
                                            console.log(`📦 Raw response from ${api.name}:`, locationData.substring(0, 200) + '...');
                                            const rawLocation = JSON.parse(locationData);
                                            console.log(`📍 Parsed response from ${api.name}:`, rawLocation);
                                            
                                            const parsedLocation = api.parseResponse(rawLocation);
                                            console.log(`🔧 Processed location from ${api.name}:`, parsedLocation);
                                            
                                            // Validate the parsed location
                                            if (parsedLocation.latitude && parsedLocation.longitude &&
                                                !isNaN(parsedLocation.latitude) && !isNaN(parsedLocation.longitude) &&
                                                parsedLocation.latitude !== 0 && parsedLocation.longitude !== 0) {
                                                
                                                apiResolve({
                                                    latitude: parseFloat(parsedLocation.latitude),
                                                    longitude: parseFloat(parsedLocation.longitude),
                                                    city: parsedLocation.city,
                                                    region: parsedLocation.region,
                                                    country: parsedLocation.country,
                                                    accuracy: 'city-level',
                                                    source: api.name
                                                });
                                            } else {
                                                console.log(`❌ Invalid coordinates from ${api.name}:`, parsedLocation);
                                                apiReject(new Error(`Invalid coordinates from ${api.name}: lat=${parsedLocation.latitude}, lng=${parsedLocation.longitude}`));
                                            }
                                        } catch (parseError) {
                                            console.log(`❌ Parse error from ${api.name}:`, parseError.message);
                                            console.log(`📦 Raw data causing error:`, locationData);
                                            apiReject(new Error(`Parse error from ${api.name}: ${parseError.message}`));
                                        }
                                    });
                                });
                                
                                locationReq.on('error', (error) => {
                                    apiReject(new Error(`${api.name} API error: ${error.message}`));
                                });
                                
                                locationReq.setTimeout(8000, () => {
                                    locationReq.destroy();
                                    apiReject(new Error(`${api.name} timeout`));
                                });
                            });
                            
                            // If we get here, the API worked
                            console.log(`✅ Successfully got location from ${api.name}:`, location);
                            resolve(location);
                            return;
                            
                        } catch (apiError) {
                            console.log(`❌ ${api.name} failed:`, apiError.message);
                            // Continue to next API
                        }
                    }
                    
                    // If all APIs failed
                    reject(new Error('All location APIs failed. Check your internet connection.'));
                    
                } catch (parseError) {
                    reject(new Error(`Failed to parse IP data: ${parseError.message}`));
                }
            });
        });
        
        ipReq.on('error', (error) => {
            reject(new Error(`IP API error: ${error.message}`));
        });
        
        ipReq.setTimeout(10000, () => {
            ipReq.destroy();
            reject(new Error('IP request timeout'));
        });
    });
}

function createWindow() {
    const splash = new BrowserWindow({ 
        width: 400, 
        height: 600, 
        transparent: true, 
        frame: false, 
        alwaysOnTop: true,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });
    splash.loadFile('splash.html');

    const mainWindow = new BrowserWindow({
        width: 400,
        height: 600,
        frame: false,
        transparent: true,
        show: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            enableRemoteModule: false
        }
    });
    mainWindow.loadFile('index.html');

    mainWindow.once('ready-to-show', () => {
        setTimeout(() => {
            splash.destroy();
            mainWindow.show();
            
            // Automatically open DevTools for debugging (remove this in production)
            mainWindow.webContents.openDevTools();
            console.log('🔧 DevTools opened for debugging');
        }, 2000);
    });

    // --- IPC HANDLERS ---
    
    // Get Wi-Fi signal information
    ipcMain.handle('get-wifi-signal', async () => {
        // If testing override is set, return simulation data
        if (signalOverride !== null) {
            return { quality: signalOverride, ssid: null };
        }
        
        return new Promise((resolve) => {
            exec('netsh wlan show interfaces', (error, stdout) => {
                if (error) { 
                    console.error('Wi-Fi command error:', error);
                    resolve({ quality: 0, ssid: 'Error' }); 
                    return; 
                }
                
                try {
                    const ssidMatch = stdout.match(/^\s*SSID\s*:\s*(.*)\s*$/m);
                    const signalMatch = stdout.match(/^\s*Signal\s*:\s*(\d+)\s*%\s*$/m);
                    const stateMatch = stdout.match(/^\s*State\s*:\s*(.*)\s*$/m);
                    
                    const ssid = ssidMatch ? ssidMatch[1].trim() : 'Not Connected';
                    const quality = signalMatch ? parseInt(signalMatch[1], 10) : 0;
                    const state = stateMatch ? stateMatch[1].trim() : 'unknown';
                    
                    // Check if actually connected
                    const isConnected = state.toLowerCase().includes('connected') && ssid && ssid !== '';
                    
                    resolve({ 
                        quality, 
                        ssid: isConnected ? (ssid || 'Connected (Hidden)') : 'Not Connected'
                    });
                } catch (e) { 
                    console.error('Wi-Fi parsing error:', e);
                    resolve({ quality: 0, ssid: 'Parse Error' }); 
                }
            });
        });
    });

    // Read CSV file for route display
    ipcMain.handle('read-csv-file', async () => {
        try {
            const csvPath = path.join(__dirname, 'data.csv');
            
            // If no file exists, create one with headers
            if (!fs.existsSync(csvPath)) {
                fs.writeFileSync(csvPath, 'latitude,longitude,timestamp,location_type,city,region,country\n');
                console.log('Created new data.csv file with headers');
            }
            
            const csvData = fs.readFileSync(csvPath, 'utf8');
            return { success: true, data: csvData };
        } catch (error) {
            console.error('CSV read error:', error);
            return { success: false, error: error.message };
        }
    });

    // Get current location using IP and log to CSV
    ipcMain.handle('get-current-location', async () => {
        try {
            console.log('🔍 Getting location from IP...');
            const locationData = await getLocationFromIP();
            
            console.log('=== IP-BASED LOCATION ===');
            console.log(`Latitude: ${locationData.latitude}`);
            console.log(`Longitude: ${locationData.longitude}`);
            console.log(`City: ${locationData.city}`);
            console.log(`Region: ${locationData.region}`);
            console.log(`Country: ${locationData.country}`);
            console.log(`Source: ${locationData.source}`);
            console.log(`Accuracy: ${locationData.accuracy}`);
            console.log('==========================');
            
            return {
                success: true,
                latitude: locationData.latitude,
                longitude: locationData.longitude,
                accuracy: locationData.accuracy,
                city: locationData.city,
                region: locationData.region,
                country: locationData.country,
                source: locationData.source
            };
        } catch (error) {
            console.error('All location APIs failed:', error.message);
            
            // Fallback to approximate Thrissur, Kerala coordinates if all APIs fail
            console.log('🔄 Using fallback location for Thrissur, Kerala...');
            const fallbackLocation = {
                latitude: 10.5276,
                longitude: 76.2144,
                city: 'Thrissur',
                region: 'Kerala',
                country: 'India',
                accuracy: 'fallback-city-center',
                source: 'fallback'
            };
            
            console.log('=== FALLBACK LOCATION ===');
            console.log(`Latitude: ${fallbackLocation.latitude}`);
            console.log(`Longitude: ${fallbackLocation.longitude}`);
            console.log(`City: ${fallbackLocation.city}`);
            console.log(`Region: ${fallbackLocation.region}`);
            console.log(`Country: ${fallbackLocation.country}`);
            console.log(`Source: ${fallbackLocation.source}`);
            console.log('=========================');
            
            return {
                success: true,
                latitude: fallbackLocation.latitude,
                longitude: fallbackLocation.longitude,
                accuracy: fallbackLocation.accuracy,
                city: fallbackLocation.city,
                region: fallbackLocation.region,
                country: fallbackLocation.country,
                source: fallbackLocation.source
            };
        }
    });

    // Log location coordinates to CSV (updated to include location metadata)
    ipcMain.handle('log-location-to-csv', async (event, latitude, longitude, metadata = {}) => {
        try {
            // Validate input coordinates
            if (typeof latitude !== 'number' || typeof longitude !== 'number') {
                return { success: false, error: 'Invalid coordinates: must be numbers.' };
            }
            
            if (isNaN(latitude) || isNaN(longitude)) {
                return { success: false, error: 'Invalid coordinates: NaN values.' };
            }
            
            if (latitude < -90 || latitude > 90) {
                return { success: false, error: 'Invalid latitude: must be between -90 and 90.' };
            }
            
            if (longitude < -180 || longitude > 180) {
                return { success: false, error: 'Invalid longitude: must be between -180 and 180.' };
            }

            const csvPath = path.join(__dirname, 'data.csv');
            
            // Ensure CSV file exists with proper headers
            if (!fs.existsSync(csvPath)) {
                fs.writeFileSync(csvPath, 'latitude,longitude,timestamp,location_type,city,region,country\n');
                console.log('Created new data.csv file');
            }

            // Create timestamp in readable format
            const now = new Date();
            const timestamp = now.toISOString().replace('T', ' ').substring(0, 19);
            
            // Format coordinates to reasonable precision (6 decimal places ≈ 0.1m accuracy)
            const formattedLat = parseFloat(latitude.toFixed(6));
            const formattedLng = parseFloat(longitude.toFixed(6));
            
            // Create CSV line with metadata
            const locationType = metadata.accuracy || 'unknown';
            const city = metadata.city || '';
            const region = metadata.region || '';
            const country = metadata.country || '';
            
            const csvLine = `${formattedLat},${formattedLng},${timestamp},${locationType},"${city}","${region}","${country}"\n`;
            
            // Append to CSV file
            fs.appendFileSync(csvPath, csvLine);
            
            console.log('📍 LOCATION LOGGED TO CSV:');
            console.log(`   Coordinates: ${formattedLat}, ${formattedLng}`);
            console.log(`   Timestamp: ${timestamp}`);
            console.log(`   Type: ${locationType}`);
            console.log(`   Location: ${city}, ${region}, ${country}`);
            console.log(`   File: ${csvPath}`);
            
            return { 
                success: true, 
                message: 'Location logged successfully!',
                data: {
                    latitude: formattedLat,
                    longitude: formattedLng,
                    timestamp: timestamp,
                    locationType: locationType,
                    city: city,
                    region: region,
                    country: country
                }
            };
        } catch (error) {
            console.error('Location logging error:', error);
            return { success: false, error: error.message };
        }
    });

    // Testing functions
    ipcMain.on('set-wifi-signal-override', (event, signal) => { 
        signalOverride = signal; 
        console.log('Wi-Fi signal override set to:', signal);
    });
    
    // Window controls
    ipcMain.on('minimize-app', () => {
        mainWindow.minimize();
    });
    
    ipcMain.on('close-app', () => {
        app.quit();
    });

    // Cleanup on window close
    mainWindow.on('closed', () => {
        console.log('Main window closed');
    });
}

// App lifecycle
app.whenReady().then(() => {
    createWindow();
    console.log('Wi-Fi Motivator started with IP-based location tracking');
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// Handle app errors
process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});