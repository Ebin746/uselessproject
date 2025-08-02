/***************************************************************************************************
 * Renderer Process (renderer.js)
 * Manages views, Wi-Fi logic, map logic, and automatic IP-based location logging on Wi-Fi connection.
 ***************************************************************************************************/
document.addEventListener('DOMContentLoaded', () => {
    // --- Global Elements ---
    const appTitle = document.getElementById('app-title');
    const motivatorView = document.getElementById('motivator-view');
    const mapView = document.getElementById('map-view');
    const navBtnLeft = document.getElementById('nav-btn-left');
    const navBtnRight = document.getElementById('nav-btn-right');
    const minimizeBtn = document.getElementById('minimize-btn');
    const closeBtn = document.getElementById('close-btn');
    const testingNotice = document.getElementById('testing-notice');

    // --- Wi-Fi Motivator Elements ---
    const quoteText = document.getElementById('quote-text');
    const wifiIcon = document.getElementById('wifi-icon');
    const wifiInfo = document.getElementById('wifi-info');
    const wifiStrengthEl = document.getElementById('wifi-strength');
    const logLocationBtn = document.getElementById('log-location-btn');

    // --- Map Elements ---
    let map;
    let mapLayers = []; // To keep track of markers and lines
    const routeInfoPanel = document.getElementById('route-info-panel');
    const refreshMapBtn = document.getElementById('refresh-map-btn');

    // --- State ---
    let mapInitialized = false;
    let isWifiConnected = false;
    let lastKnownSSID = null;

    // --- Navigation ---
    navBtnRight.addEventListener('click', () => {
        appTitle.textContent = 'GPS Route Map';
        motivatorView.classList.remove('active');
        mapView.classList.add('active');
        navBtnRight.classList.add('hidden');
        navBtnLeft.classList.remove('hidden');
        if (!mapInitialized) {
            initMap();
            loadRoute();
            mapInitialized = true;
        }
    });

    navBtnLeft.addEventListener('click', () => {
        appTitle.textContent = 'Wi-Fi Motivator';
        mapView.classList.remove('active');
        motivatorView.classList.add('active');
        navBtnLeft.classList.add('hidden');
        navBtnRight.classList.remove('hidden');
    });

    // --- Window Controls ---
    minimizeBtn.addEventListener('click', () => window.electronAPI.minimizeApp());
    closeBtn.addEventListener('click', () => window.electronAPI.closeApp());

    // --- Manual Location Logging ---
    logLocationBtn.addEventListener('click', () => {
        console.log('🔘 Log Location button clicked!');
        logCurrentLocationFromIP(true); // Manual logging
    });

    // --- IP-Based Location Logging Functions ---
    async function logCurrentLocationFromIP(isManual = false) {
        try {
            const statusMessage = isManual ? 'Getting your location via IP...' : 'Wi-Fi connected! Getting location via IP...';
            showNotification(statusMessage, 'info');
            console.log('Starting IP-based location request...');
            
            const locationResult = await window.electronAPI.getCurrentLocation();
            
            if (!locationResult.success) {
                throw new Error(locationResult.error);
            }
            
            // Console log the coordinates immediately after getting them
            console.log('=== IP-BASED LOCATION COORDINATES ===');
            console.log(`Latitude: ${locationResult.latitude}`);
            console.log(`Longitude: ${locationResult.longitude}`);
            console.log(`Accuracy: ${locationResult.accuracy}`);
            console.log(`Source: ${locationResult.source || 'Unknown'}`);
            console.log(`City: ${locationResult.city}`);
            console.log(`Region: ${locationResult.region}`);
            console.log(`Country: ${locationResult.country}`);
            console.log(`Timestamp: ${new Date().toISOString()}`);
            console.log('====================================');
            
            // Prepare metadata for CSV logging
            const metadata = {
                accuracy: locationResult.accuracy,
                city: locationResult.city,
                region: locationResult.region,
                country: locationResult.country
            };
            
            const csvResult = await window.electronAPI.logLocationToCSV(
                locationResult.latitude, 
                locationResult.longitude,
                metadata
            );
            
            if (csvResult.success) {
                const message = isManual 
                    ? `Location logged manually! (${locationResult.accuracy} via ${locationResult.source || 'IP'} - ${locationResult.city})` 
                    : `Location auto-logged on Wi-Fi connection! (${locationResult.accuracy} via ${locationResult.source || 'IP'} - ${locationResult.city})`;
                showNotification(message, 'success');
                
                console.log('Location successfully saved to CSV:', csvResult.data);
                
                // Refresh map if it's currently visible
                if (mapView.classList.contains('active') && mapInitialized) {
                    loadRoute();
                }
            } else {
                console.error('Failed to save location to CSV:', csvResult.error);
                showNotification(`Error logging location: ${csvResult.error}`, 'error');
            }
        } catch (error) {
            console.error('IP-based location logging failed:', error);
            showNotification(`Location error: ${error.message}`, 'error');
        }
    }

    function showNotification(message, type = 'info') {
        testingNotice.textContent = message;
        testingNotice.className = type; // Add class for styling
        testingNotice.style.opacity = 1;
        setTimeout(() => {
            testingNotice.style.opacity = 0;
            testingNotice.className = '';
        }, 5000); // Show for 5 seconds since IP location takes longer
    }

    // ============================================================================================
    // MAP LOGIC (Updated to handle new CSV format with location metadata)
    // ============================================================================================
    refreshMapBtn.addEventListener('click', loadRoute);

    function initMap() {
        map = L.map('map', { zoomControl: false }).setView([9.99, 76.3], 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap'
        }).addTo(map);
    }

    function clearMap() {
        mapLayers.forEach(layer => map.removeLayer(layer));
        mapLayers = [];
    }

    function parseCSV(csvText) {
        const lines = csvText.trim().split('\n');
        if (lines.length <= 1) return []; // Only headers or empty
        
        const headers = lines.shift().split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
        const latIndex = headers.indexOf('latitude');
        const lngIndex = headers.indexOf('longitude');
        const timeIndex = headers.indexOf('timestamp');
        const locationTypeIndex = headers.indexOf('location_type');
        const cityIndex = headers.indexOf('city');
        const regionIndex = headers.indexOf('region');
        const countryIndex = headers.indexOf('country');

        if (latIndex === -1 || lngIndex === -1) {
            throw new Error('CSV needs "latitude" & "longitude" columns.');
        }

        return lines.map(line => {
            if (!line.trim()) return null;
            const values = line.split(',').map(v => v.trim().replace(/"/g, ''));
            const lat = parseFloat(values[latIndex]);
            const lng = parseFloat(values[lngIndex]);
            if (isNaN(lat) || isNaN(lng)) return null;
            
            return { 
                lat, 
                lng, 
                timestamp: timeIndex !== -1 ? values[timeIndex] : null,
                locationType: locationTypeIndex !== -1 ? values[locationTypeIndex] : 'unknown',
                city: cityIndex !== -1 ? values[cityIndex] : '',
                region: regionIndex !== -1 ? values[regionIndex] : '',
                country: countryIndex !== -1 ? values[countryIndex] : ''
            };
        }).filter(p => p !== null);
    }

    function displayRoute(routePoints) {
        clearMap();
        if (routePoints.length === 0) {
            routeInfoPanel.innerHTML = `<p>No route data found. Connect to Wi-Fi or manually log locations to see your route!</p>`;
            return;
        }

        const latLngs = routePoints.map(p => [p.lat, p.lng]);
        const routeLine = L.polyline(latLngs, { color: '#ffc857', weight: 4, opacity: 0.8 });
        mapLayers.push(routeLine);
        routeLine.addTo(map);
        
        map.fitBounds(routeLine.getBounds(), { padding: [20, 20] });

        routePoints.forEach((point, index) => {
            let marker;
            const tooltipContent = `
                Time: ${point.timestamp || 'N/A'}<br>
                Type: ${point.locationType}<br>
                Location: ${point.city}, ${point.region}
            `;
            
            if (index === 0) {
                marker = L.marker([point.lat, point.lng], { 
                    icon: L.divIcon({ 
                        className: 'map-marker start', 
                        html: 'S',
                        iconSize: [25, 25]
                    }) 
                }).bindTooltip(`Start<br>${tooltipContent}`);
            } else if (index === routePoints.length - 1) {
                marker = L.marker([point.lat, point.lng], { 
                    icon: L.divIcon({ 
                        className: 'map-marker end', 
                        html: 'E',
                        iconSize: [25, 25]
                    }) 
                }).bindTooltip(`End<br>${tooltipContent}`);
            } else {
                marker = L.circleMarker([point.lat, point.lng], { 
                    radius: 4, 
                    fillColor: "#ffc857", 
                    color: "#000", 
                    weight: 1, 
                    opacity: 1, 
                    fillOpacity: 0.8 
                }).bindTooltip(tooltipContent);
            }
            mapLayers.push(marker);
            marker.addTo(map);
        });

        updateRouteInfo(routePoints);
    }

    function updateRouteInfo(routePoints) {
        let totalDistance = 0;
        for (let i = 1; i < routePoints.length; i++) {
            totalDistance += L.latLng(routePoints[i - 1]).distanceTo(L.latLng(routePoints[i]));
        }
        totalDistance /= 1000;

        const startTime = routePoints[0]?.timestamp;
        const endTime = routePoints[routePoints.length - 1]?.timestamp;
        const locationTypes = [...new Set(routePoints.map(p => p.locationType))].join(', ');

        routeInfoPanel.innerHTML = `
            <p><strong>Points:</strong> ${routePoints.length}</p>
            <p><strong>Distance:</strong> ${totalDistance.toFixed(2)} km</p>
            <p><strong>Location Types:</strong> ${locationTypes}</p>
            <p><strong>Start:</strong> ${startTime || 'N/A'}</p>
            <p><strong>End:</strong> ${endTime || 'N/A'}</p>
        `;
    }

    async function loadRoute() {
        try {
            const result = await window.electronAPI.readCsvFile();
            if (!result.success) throw new Error(result.error);
            const routePoints = parseCSV(result.data);
            displayRoute(routePoints);
        } catch (error) {
            routeInfoPanel.innerHTML = `<p style="color: #e84a5f;">Error loading route: ${error.message}</p>`;
            console.error('Route loading failed:', error);
        }
    }

    // ============================================================================================
    // WI-FI MOTIVATOR LOGIC WITH AUTOMATIC IP-BASED LOCATION LOGGING
    // ============================================================================================
    const quotes = {
        strong: [
            "The struggle you're in today is developing the strength you need for tomorrow.",
            "Every expert was once a beginner. Every pro was once an amateur.",
            "Don't watch the clock; do what it does. Keep going."
        ],
        medium: [
            "The future belongs to those who believe in the beauty of their dreams.",
            "Success is not final, failure is not fatal: it is the courage to continue that counts.",
            "Believe you can and you're halfway there."
        ],
        low: [
            "A little progress each day adds up to big results.",
            "The only way to do great work is to love what you do.",
            "Don't be afraid to give up the good to go for the great."
        ]
    };

    function getQuote(signalStrength) {
        let category;
        if (signalStrength <= 30) category = quotes.strong;
        else if (signalStrength <= 70) category = quotes.medium;
        else category = quotes.low;
        
        return category[Math.floor(Math.random() * category.length)];
    }

    function updateWifiIcon(signalStrength) {
        if (signalStrength <= 30) {
            wifiIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"></path><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"></path><path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>`;
        } else if (signalStrength <= 70) {
            wifiIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>`;
        } else {
            wifiIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>`;
        }
    }

    async function updateQuoteAndWifi() {
        try {
            const wifiData = await window.electronAPI.getWifiSignal();
            
            // Update quote and icon
            quoteText.textContent = getQuote(wifiData.quality);
            updateWifiIcon(wifiData.quality);
            
            // Determine if currently connected to a real Wi-Fi network
            const currentlyConnected = wifiData.ssid !== null && 
                                     wifiData.ssid !== 'Not Connected' && 
                                     wifiData.ssid !== 'Error' &&
                                     wifiData.ssid !== 'Parse Error';
            
            // Check for Wi-Fi connection state change
            if (!isWifiConnected && currentlyConnected) {
                // Wi-Fi just connected - log location automatically using IP
                isWifiConnected = true;
                lastKnownSSID = wifiData.ssid;
                console.log(`Wi-Fi connected to: ${wifiData.ssid}`);
                
                // Auto-log location using IP with a small delay to ensure connection is stable
                setTimeout(() => {
                    logCurrentLocationFromIP(false);
                }, 2000); // Slightly longer delay for IP-based location
                
            } else if (isWifiConnected && !currentlyConnected) {
                // Wi-Fi disconnected
                isWifiConnected = false;
                lastKnownSSID = null;
                console.log('Wi-Fi disconnected');
            } else if (isWifiConnected && currentlyConnected && wifiData.ssid !== lastKnownSSID) {
                // Connected to a different network
                lastKnownSSID = wifiData.ssid;
                console.log(`Wi-Fi network changed to: ${wifiData.ssid}`);
                
                // Log location for new network connection using IP
                setTimeout(() => {
                    logCurrentLocationFromIP(false);
                }, 2000);
            }
            
            // Update UI
            if (wifiData.ssid === null) {
                wifiInfo.textContent = '--- Simulating Signal ---';
                wifiStrengthEl.textContent = `Strength: ${wifiData.quality}%`;
            } else if (wifiData.ssid === 'Not Connected') {
                wifiInfo.textContent = 'Not connected to Wi-Fi';
                wifiStrengthEl.textContent = 'No signal';
            } else {
                wifiInfo.textContent = `Connected to: ${wifiData.ssid}`;
                wifiStrengthEl.textContent = `Strength: ${wifiData.quality}%`;
            }
            
        } catch (error) {
            console.error('Wi-Fi update error:', error);
            quoteText.textContent = "Could not fetch a quote. Stay strong!";
            wifiStrengthEl.textContent = 'Error getting Wi-Fi info';
            isWifiConnected = false;
            lastKnownSSID = null;
        }
    }

    // Initialize and start polling
    console.log('🚀 Wi-Fi Motivator renderer initialized with IP-based location');
    console.log('🌐 Using IP-based location instead of GPS');
    updateQuoteAndWifi();
    setInterval(updateQuoteAndWifi, 3000); // Check every 3 seconds

    // --- TESTING SIMULATION ---
    document.addEventListener('keydown', (event) => {
        let simulationText = '';
        if (event.key === '1') {
            window.electronAPI.setWifiSignalOverride(20);
            simulationText = 'Simulating: Weak Signal (20%)';
        } else if (event.key === '2') {
            window.electronAPI.setWifiSignalOverride(50);
            simulationText = 'Simulating: Medium Signal (50%)';
        } else if (event.key === '3') {
            window.electronAPI.setWifiSignalOverride(90);
            simulationText = 'Simulating: Strong Signal (90%)';
        } else if (event.key === '0') {
            window.electronAPI.setWifiSignalOverride(null);
            simulationText = 'Using Real Wi-Fi Signal';
        } else if (event.key === 'l' || event.key === 'L') {
            logCurrentLocationFromIP(true);
            simulationText = 'Manual IP-based location logging triggered';
        }

        if (simulationText) {
            showNotification(simulationText, 'info');
            setTimeout(updateQuoteAndWifi, 500);
        }
    });

    // Add keyboard shortcuts info
    console.log('Keyboard shortcuts:');
    console.log('1 - Simulate weak signal (20%)');
    console.log('2 - Simulate medium signal (50%)');
    console.log('3 - Simulate strong signal (90%)');
    console.log('0 - Use real Wi-Fi signal');
    console.log('L - Manual IP-based location log');
});