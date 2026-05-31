// OliveScout Application State
const state = {
    lat: -37.7167,
    lon: 145.0000,
    radius: 10,       // km
    eps: 150,         // meters
    minSamples: 3,    // min trees in hotspot
    trees: [],        // merged tree list
    clusters: {},     // computed clusters info
    map: null,
    layers: {
        center: null,
        markers: [],
        zones: []
    },
    tileLayers: {}
};

// Lucide icon replacement helper
function initIcons() {
    lucide.createIcons();
}

// Haversine Distance helper (km)
function haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371.0;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// DBSCAN Clustering Algorithm
function runDBSCAN(points, epsMeters, minSamples) {
    const n = points.length;
    const labels = new Array(n).fill(-1); // -1 means noise/isolated
    const visited = new Set();
    const epsKm = epsMeters / 1000.0;
    
    function getNeighbors(pointIdx) {
        const neighbors = [];
        const p1 = points[pointIdx];
        for (let i = 0; i < n; i++) {
            const p2 = points[i];
            const dist = haversineDistance(p1.lat, p1.lon, p2.lat, p2.lon);
            if (dist <= epsKm) {
                neighbors.push(i);
            }
        }
        return neighbors;
    }
    
    function expandCluster(pointIdx, neighbors, cid) {
        for (let j = 0; j < neighbors.length; j++) {
            const neighborIdx = neighbors[j];
            if (!visited.has(neighborIdx)) {
                visited.add(neighborIdx);
                const nextNeighbors = getNeighbors(neighborIdx);
                if (nextNeighbors.length >= minSamples) {
                    neighbors.push(...nextNeighbors);
                }
            }
            if (labels[neighborIdx] === -1 || labels[neighborIdx] === undefined) {
                labels[neighborIdx] = cid;
            }
        }
    }
    
    let clusterId = 0;
    for (let i = 0; i < n; i++) {
        if (visited.has(i)) continue;
        visited.add(i);
        
        const neighbors = getNeighbors(i);
        if (neighbors.length < minSamples) {
            labels[i] = -1; // Noise
        } else {
            labels[i] = clusterId;
            expandCluster(i, neighbors, clusterId);
            clusterId++;
        }
    }
    
    return labels;
}

// Initialize Leaflet Map
function initMap() {
    state.map = L.map('map', {
        zoomControl: true,
        attributionControl: true
    }).setView([state.lat, state.lon], 13);
    
    // Add tile layers
    state.tileLayers.street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(state.map);
    
    state.tileLayers.satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community'
    });
    
    const baseLayers = {
        "Street Map": state.tileLayers.street,
        "Satellite View": state.tileLayers.satellite
    };
    
    L.control.layers(baseLayers, null, { collapsed: false }).addTo(state.map);
    
    // Layer groups for markers and zones
    state.layers.centerGroup = L.layerGroup().addTo(state.map);
    state.layers.zonesGroup = L.layerGroup().addTo(state.map);
    state.layers.markersGroup = L.layerGroup().addTo(state.map);

    // Click anywhere on map to send coordinates to Google Maps on phone
    state.map.on('click', function(e) {
        const clickedLat = e.latlng.lat;
        const clickedLon = e.latlng.lng;
        
        L.popup()
            .setLatLng(e.latlng)
            .setContent(`
                <div style="font-family: var(--font-body); width: 180px; color: #fff; line-height: 1.4;">
                    <h4 style="margin: 0 0 4px 0; color: var(--accent-olive); font-family: var(--font-header); font-size: 13px;">Clicked Point</h4>
                    Lat: ${clickedLat.toFixed(5)}<br/>
                    Lon: ${clickedLon.toFixed(5)}<br/>
                    <button class="popup-phone-btn" onclick="sendToPhone(${clickedLat}, ${clickedLon})">
                        📱 Send to Phone
                    </button>
                </div>
            `)
            .openOn(state.map);
    });
}

// Show/Hide Loading Overlay
function showLoading(status, substatus) {
    const overlay = document.getElementById('loading-overlay');
    document.getElementById('loading-status').innerText = status;
    document.getElementById('loading-substatus').innerText = substatus || 'Connecting to servers...';
    overlay.classList.remove('hidden');
}

function hideLoading() {
    document.getElementById('loading-overlay').classList.add('hidden');
}

// 1. Geocode location using OSM Nominatim (suburb search)
async function geocodeLocation(suburbName) {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(suburbName)}&format=json&limit=5&countrycodes=au`;
    try {
        const res = await fetch(url, {
            headers: { 'User-Agent': 'OliveTreeForagerApp/1.0 (ross@example.com)' }
        });
        if (res.ok) {
            const data = await res.json();
            return data;
        }
    } catch (e) {
        console.error("Geocoding failed:", e);
    }
    return [];
}

// 2. Fetch iNaturalist Observations
async function fetchINaturalist(lat, lon, radiusKm) {
    // Search Taxon ID for Olea europaea
    const taxonUrl = "https://api.inaturalist.org/v1/taxa?q=Olea%20europaea";
    let taxonId = 57140; // Default fallback
    try {
        const taxaRes = await fetch(taxonUrl);
        if (taxaRes.ok) {
            const data = await taxaRes.json();
            if (data.results && data.results.length > 0) {
                taxonId = data.results[0].id;
            }
        }
    } catch(e) {
        console.warn("Taxon search failed, using default ID", e);
    }
    
    const obsUrl = `https://api.inaturalist.org/v1/observations?taxon_id=${taxonId}&lat=${lat}&lng=${lon}&radius=${radiusKm}&per_page=200&order=desc&order_by=observed_on`;
    const records = [];
    try {
        const res = await fetch(obsUrl);
        if (res.ok) {
            const data = await res.json();
            if (data.results) {
                data.results.forEach(obs => {
                    if (!obs.location) return;
                    const [oLat, oLon] = obs.location.split(',').map(Number);
                    
                    let photoUrl = null;
                    if (obs.photos && obs.photos.length > 0) {
                        photoUrl = obs.photos[0].url.replace("square", "medium");
                    }
                    
                    let date = obs.observed_on || obs.created_at || "Unknown Date";
                    date = date.split('T')[0];
                    
                    records.push({
                        id: `inat-${obs.id}`,
                        lat: oLat,
                        lon: oLon,
                        name: "Olea europaea (Olive)",
                        locality: obs.place_guess || "Street verge / Nature strip",
                        observer: obs.user?.login || "Anonymous iNaturalist user",
                        date: date,
                        url: `https://www.inaturalist.org/observations/${obs.id}`,
                        photo_url: photoUrl,
                        source: "iNaturalist"
                    });
                });
            }
        }
    } catch(e) {
        console.error("iNaturalist fetch failed", e);
    }
    return records;
}

// 3. Fetch Atlas of Living Australia (ALA) occurrences
async function fetchALA(lat, lon, radiusKm) {
    // Convert radius to approx bounding box
    const latDiff = radiusKm / 110.574;
    const lonDiff = radiusKm / (111.320 * Math.cos(lat * Math.PI / 180));
    
    const s = lat - latDiff;
    const n = lat + latDiff;
    const w = lon - lonDiff;
    const e = lon + lonDiff;
    
    const url = `https://biocache-ws.ala.org.au/ws/occurrences/search?q=scientificName:%22Olea%20europaea%22&fq=decimalLatitude:[${s.toFixed(6)}%20TO%20${n.toFixed(6)}]&fq=decimalLongitude:[${w.toFixed(6)}%20TO%20${e.toFixed(6)}]&pageSize=300`;
    const records = [];
    try {
        const res = await fetch(url);
        if (res.ok) {
            const data = await res.json();
            if (data.occurrences) {
                data.occurrences.forEach(occ => {
                    if (occ.decimalLatitude === undefined || occ.decimalLongitude === undefined) return;
                    
                    const occLat = parseFloat(occ.decimalLatitude);
                    const occLon = parseFloat(occ.decimalLongitude);
                    
                    let source = "ALA";
                    if (occ.dataResourceName && occ.dataResourceName.includes("iNaturalist")) {
                        source = "iNaturalist";
                    }
                    
                    let date = "Unknown date";
                    if (occ.eventDate) {
                        try {
                            date = new Date(occ.eventDate).toISOString().split('T')[0];
                        } catch(err) {}
                    }
                    
                    records.push({
                        id: `ala-${occ.uuid}`,
                        lat: occLat,
                        lon: occLon,
                        name: "Olea europaea (Olive)",
                        locality: occ.locality || occ.state || "Public Area",
                        observer: occ.collector || occ.recordedBy || "ALA contributor",
                        date: date,
                        url: `https://biocache.ala.org.au/occurrences/${occ.uuid}`,
                        photo_url: occ.firstImageUrl || occ.thumbnailUrl || null,
                        source: source
                    });
                });
            }
        }
    } catch(e) {
        console.error("ALA fetch failed", e);
    }
    return records;
}

// 4. Fetch City of Melbourne street trees
async function fetchMelbourneCouncil(lat, lon, radiusKm) {
    const url = `https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/trees-with-species-and-dimensions-urban-forest/records?where=scientific_name%20like%20'Olea%20europaea%25'&limit=100`;
    const records = [];
    try {
        const res = await fetch(url);
        if (res.ok) {
            const data = await res.json();
            if (data.results) {
                data.results.forEach(r => {
                    const occLat = r.latitude || r.coordinatelocation?.lat || r.geolocation?.lat;
                    const occLon = r.longitude || r.coordinatelocation?.lon || r.geolocation?.lon;
                    if (!occLat || !occLon) return;
                    
                    // Filter locally by distance to center
                    const dist = haversineDistance(lat, lon, parseFloat(occLat), parseFloat(occLon));
                    if (dist > radiusKm) return;
                    
                    const age = r.age_description || "Unknown age";
                    const precinct = r.precinct || "Melbourne";
                    const locatedIn = r.located_in || "Street verge";
                    const datePlanted = r.date_planted || r.year_planted || "Unknown date";
                    
                    records.push({
                        id: `melb-${r.com_id}`,
                        lat: parseFloat(occLat),
                        lon: parseFloat(occLon),
                        name: "Olea europaea (Olive)",
                        locality: `${locatedIn} at ${precinct}, VIC (Nature strip/Verge)`,
                        observer: "City of Melbourne Council",
                        date: `Planted: ${datePlanted} (${age})`,
                        url: `https://data.melbourne.vic.gov.au/explore/dataset/trees-with-species-and-dimensions-urban-forest/table/?q=${r.com_id}`,
                        photo_url: null,
                        source: "Melbourne Council"
                    });
                });
            }
        }
    } catch(e) {
        console.error("Melbourne Council fetch failed", e);
    }
    return records;
}

// Scan & Process Pipeline
async function scanAndProcess() {
    showLoading("Initiating Foraging Scan...", `Searching around Lat: ${state.lat.toFixed(5)}, Lon: ${state.lon.toFixed(5)}`);
    
    // Fetch in parallel
    const [inatData, alaData, councilData] = await Promise.all([
        fetchINaturalist(state.lat, state.lon, state.radius),
        fetchALA(state.lat, state.lon, state.radius),
        fetchMelbourneCouncil(state.lat, state.lon, state.radius)
    ]);
    
    showLoading("Processing Tree Coordinates...", "De-duplicating spatial records...");
    
    // Merge and de-duplicate (spatial matching: trees within ~5 meters of each other)
    const combined = [...inatData, ...alaData, ...councilData];
    const deduped = [];
    const thresholdDeg = 0.00005; // approx 5 meters
    
    combined.forEach(tree => {
        // Find if we already added a tree very close
        const isDuplicate = deduped.some(existing => {
            const latDiff = Math.abs(existing.lat - tree.lat);
            const lonDiff = Math.abs(existing.lon - tree.lon);
            return latDiff < thresholdDeg && lonDiff < thresholdDeg;
        });
        
        if (!isDuplicate) {
            deduped.push(tree);
        } else {
            // If duplicate, try to keep the one that has a photo or is from a direct source
            const matchIdx = deduped.findIndex(existing => {
                const latDiff = Math.abs(existing.lat - tree.lat);
                const lonDiff = Math.abs(existing.lon - tree.lon);
                return latDiff < thresholdDeg && lonDiff < thresholdDeg;
            });
            
            // Prefer keeping iNaturalist if it has a photo
            if (matchIdx !== -1 && tree.photo_url && !deduped[matchIdx].photo_url) {
                deduped[matchIdx] = tree;
            }
        }
    });
    
    state.trees = deduped;
    
    showLoading("Pinpointing Density Hotspots...", "Running DBSCAN Machine Learning Algorithm...");
    
    // DBSCAN clustering
    const labels = runDBSCAN(state.trees, state.eps, state.minSamples);
    
    // Attach labels to trees
    state.trees.forEach((tree, idx) => {
        tree.cluster_id = labels[idx];
    });
    
    // Compute cluster centers & counts
    state.clusters = {};
    state.trees.forEach(tree => {
        if (tree.cluster_id === -1) return;
        
        if (!state.clusters[tree.cluster_id]) {
            state.clusters[tree.cluster_id] = {
                id: tree.cluster_id,
                count: 0,
                latSum: 0,
                lonSum: 0,
                localities: []
            };
        }
        
        const c = state.clusters[tree.cluster_id];
        c.count++;
        c.latSum += tree.lat;
        c.lonSum += tree.lon;
        if (tree.locality) c.localities.push(tree.locality);
    });
    
    // Finalize cluster properties
    Object.keys(state.clusters).forEach(cid => {
        const c = state.clusters[cid];
        c.lat = c.latSum / c.count;
        c.lon = c.lonSum / c.count;
        
        // Pick the most common locality string
        let mainLocality = "Public street verge";
        if (c.localities.length > 0) {
            const counts = {};
            c.localities.forEach(loc => {
                // Shorten address if it's too long
                const short = loc.length > 50 ? loc.substring(0, 47) + "..." : loc;
                counts[short] = (counts[short] || 0) + 1;
            });
            mainLocality = Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
        }
        c.address = mainLocality;
    });
    
    hideLoading();
    updateUI();
    renderMap();
}

// Update UI Text & Counters
function updateUI() {
    // 1. Set coordinate labels
    document.getElementById('current-lat').innerText = state.lat.toFixed(5);
    document.getElementById('current-lon').innerText = state.lon.toFixed(5);
    
    // 2. Set stats counters
    const totalCount = state.trees.length;
    const hotspotCount = Object.keys(state.clusters).length;
    const councilCount = state.trees.filter(t => t.source === "Melbourne Council").length;
    const scienceCount = totalCount - councilCount;
    
    document.getElementById('stat-total').innerText = totalCount;
    document.getElementById('stat-hotspots').innerText = hotspotCount;
    document.getElementById('stat-council').innerText = councilCount;
    document.getElementById('stat-science').innerText = scienceCount;
    
    // 3. Populate Hotspots Drawer Panel
    const listElement = document.getElementById('hotspots-list');
    listElement.innerHTML = '';
    
    const sortedClusters = Object.values(state.clusters).sort((a,b) => b.count - a.count);
    
    if (sortedClusters.length === 0) {
        listElement.innerHTML = '<div class="empty-list-message">No hotspots found in this radius. Adjust controls or scan a different area.</div>';
        return;
    }
    
    sortedClusters.forEach(c => {
        const card = document.createElement('div');
        card.className = 'hotspot-card';
        card.onclick = () => focusOnHotspot(c.id);
        
        card.innerHTML = `
            <div class="hotspot-card-title">
                <h4>Hotspot #${c.id}</h4>
                <span class="hotspot-badge">${c.count} Trees</span>
            </div>
            <p class="hotspot-info"><b>Location:</b> ${c.address}</p>
            <p class="hotspot-info"><b>Center:</b> ${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}</p>
            <div class="hotspot-card-footer">
                <span>Pan Map to Zone</span>
                <i data-lucide="crosshair" style="width:12px; height:12px;"></i>
            </div>
        `;
        listElement.appendChild(card);
    });
    
    lucide.createIcons();
}

// Render Map Markers and Groups
function renderMap() {
    // Clear existing
    state.layers.centerGroup.clearLayers();
    state.layers.zonesGroup.clearLayers();
    state.layers.markersGroup.clearLayers();
    
    // 1. Draw search center marker
    L.marker([state.lat, state.lon], {
        icon: L.icon({
            iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
            shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
            iconSize: [25, 41],
            iconAnchor: [12, 41],
            popupAnchor: [1, -34],
            shadowSize: [41, 41]
        })
    }).bindPopup("<b>Scan Center</b><br/>Search origin coordinates.").addTo(state.layers.centerGroup);
    
    // 2. Draw tree markers
    state.trees.forEach(tree => {
        const isClustered = tree.cluster_id !== -1;
        
        // Popup HTML
        const photoHtml = tree.photo_url ? `<img src="${tree.photo_url}" style="width:100%; max-width:200px; border-radius:6px; margin-bottom:8px;"/><br/>` : "";
        const popupHtml = `
            <div style="font-family: var(--font-body); width: 220px; line-height: 1.4; color: #fff;">
                <h4 style="margin: 0 0 6px 0; color: var(--accent-olive); font-family: var(--font-header); font-size: 14px;">Olive Tree</h4>
                ${photoHtml}
                <b>Locality:</b> ${tree.locality}<br/>
                <b>Source:</b> ${tree.source}<br/>
                <b>Details:</b> ${tree.date}<br/>
                <b>Observer:</b> ${tree.observer}<br/>
                <a href="${tree.url}" target="_blank" style="display:inline-block; margin-top:8px; color: var(--accent-olive); text-decoration:none; font-weight:bold;">View Original &rarr;</a>
                <button class="popup-phone-btn" onclick="sendToPhone(${tree.lat}, ${tree.lon})">
                    📱 Send to Phone
                </button>
            </div>
        `;
        
        const color = isClustered ? "#e65100" : "#2e7d32";
        const fillColor = isClustered ? "#ff7043" : "#81c784";
        const radius = isClustered ? 7 : 5;
        
        // Tree marker
        const marker = L.circleMarker([tree.lat, tree.lon], {
            radius: radius,
            color: color,
            weight: 2,
            fill: true,
            fillColor: fillColor,
            fillOpacity: 0.9
        }).bindPopup(popupHtml);
        
        marker.addTo(state.layers.markersGroup);
        tree.leafletMarker = marker; // Keep reference to trigger click programmatically
        
        // Drawing a 50-meter translucent buffer zone around clustered trees
        if (isClustered) {
            L.circle([tree.lat, tree.lon], {
                radius: 50,
                color: "#ff7043",
                weight: 1,
                fill: true,
                fillColor: "#ffcc80",
                fillOpacity: 0.08,
                interactive: false
            }).addTo(state.layers.zonesGroup);
        }
    });
    
    // 3. Draw Hotspot DivIcon labels
    Object.values(state.clusters).forEach(c => {
        const labelMarker = L.marker([c.lat, c.lon], {
            icon: L.divIcon({
                html: `<div style="
                    background-color: var(--accent-hotspot); 
                    color: white; 
                    border-radius: 50%; 
                    width: 32px; 
                    height: 32px; 
                    display: flex; 
                    align-items: center; 
                    justify-content: center; 
                    font-weight: bold; 
                    font-family: var(--font-header);
                    font-size: 13px;
                    border: 2px solid white;
                    box-shadow: 0px 4px 10px rgba(0,0,0,0.5);
                    transform: translate(-16px, -16px);
                ">#${c.id}</div>`,
                className: 'hotspot-label-div'
            })
        }).bindPopup(`
            <div style="font-family: var(--font-body); width: 180px; color: #fff;">
                <h4 style="margin: 0 0 4px 0; color: #ff9800; font-family: var(--font-header);">Hotspot #${c.id}</h4>
                <b>Density:</b> ${c.count} trees<br/>
                <b>General Locality:</b> ${c.address}<br/>
                <p style="font-size:11px; color:#aaa; margin-top:5px;">Walk along nature strips here to forage multiple trees close together.</p>
            </div>
        `);
        labelMarker.addTo(state.layers.markersGroup);
        c.leafletMarker = labelMarker;
    });
    
    // Adjust map viewport to cover search radius or fit markers
    state.map.panTo([state.lat, state.lon]);
}

// Click on hotspot card
function focusOnHotspot(clusterId) {
    const c = state.clusters[clusterId];
    if (!c) return;
    
    state.map.setView([c.lat, c.lon], 16, { animate: true });
    
    // Open popup
    setTimeout(() => {
        c.leafletMarker.openPopup();
    }, 400);
}

// Generate KML content in browser and download
function downloadKML() {
    if (state.trees.length === 0) {
        alert("No tree data to export. Run a scan first!");
        return;
    }
    
    let kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Olive Tree Hotspots &amp; Foraging Map</name>
    <description>Foraged street olive tree locations and computed hotspots near Lat: ${state.lat}, Lon: ${state.lon}</description>
    <Style id="oliveNormal">
      <IconStyle>
        <color>ff00ff00</color>
        <scale>0.8</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="oliveCluster">
      <IconStyle>
        <color>ff0000ff</color>
        <scale>1.1</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/shapes/target.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="hotspotCenter">
      <IconStyle>
        <color>ff00ffff</color>
        <scale>1.3</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/shapes/star.png</href></Icon>
      </IconStyle>
    </Style>
    <Folder>
      <name>Hotspot Concentration Centers</name>
`;

    // Add hotspot centers
    Object.values(state.clusters).forEach(c => {
        kml += `      <Placemark>
        <name>Hotspot #${c.id} (${c.count} Trees)</name>
        <description><![CDATA[
          <h3>Hotspot #${c.id}</h3>
          <p><b>Density:</b> ${c.count} trees clustered</p>
          <p><b>Estimated Area:</b> ${c.address}</p>
        ]]></description>
        <styleUrl>#hotspotCenter</styleUrl>
        <Point><coordinates>${c.lon},${c.lat},0</coordinates></Point>
      </Placemark>
`;
    });

    kml += `    </Folder>
    <Folder>
      <name>Individual Olive Trees</name>
`;

    // Add individual trees
    state.trees.forEach(t => {
        const isClustered = t.cluster_id !== -1;
        const style = isClustered ? "#oliveCluster" : "#oliveNormal";
        const photoHtml = t.photo_url ? `<br/><img src="${t.photo_url}" width="200"/><br/>` : "";
        
        kml += `      <Placemark>
        <name>${t.locality.substring(0, 30)}</name>
        <description><![CDATA[
          <h3>Olive Tree</h3>
          <p><b>Location:</b> ${t.locality}</p>
          <p><b>Source:</b> ${t.source}</p>
          <p><b>Collector/Observer:</b> ${t.observer}</p>
          <p><b>Spotted On:</b> ${t.date}</p>
          <p><a href="${t.url}">View database record</a></p>
          ${photoHtml}
        ]]></description>
        <styleUrl>${style}</styleUrl>
        <Point><coordinates>${t.lon},${t.lat},0</coordinates></Point>
      </Placemark>
`;
    });

    kml += `    </Folder>
  </Document>
</kml>`;

    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `olive_locations_${state.lat.toFixed(4)}_${state.lon.toFixed(4)}.kml`;
    link.click();
}

// Generate CSV content in browser and download
function downloadCSV() {
    if (state.trees.length === 0) {
        alert("No tree data to export. Run a scan first!");
        return;
    }
    
    let csv = "id,latitude,longitude,name,locality,observer,date,source,cluster_id\n";
    
    state.trees.forEach(t => {
        // Escape quotes in locality
        const loc = t.locality.replace(/"/g, '""');
        const obs = t.observer.replace(/"/g, '""');
        csv += `"${t.id}",${t.lat},${t.lon},"${t.name}","${loc}","${obs}","${t.date}","${t.source}",${t.cluster_id}\n`;
    });
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `olive_locations_${state.lat.toFixed(4)}_${state.lon.toFixed(4)}.csv`;
    link.click();
}

// Setup Event Listeners & UI Inputs
function setupControls() {
    // Radius Slider
    const radSlider = document.getElementById('radius-slider');
    const radVal = document.getElementById('radius-val');
    radSlider.oninput = () => {
        state.radius = parseInt(radSlider.value);
        radVal.innerText = `${state.radius} km`;
    };
    
    // Epsilon Slider
    const epsSlider = document.getElementById('eps-slider');
    const epsVal = document.getElementById('eps-val');
    epsSlider.oninput = () => {
        state.eps = parseInt(epsSlider.value);
        epsVal.innerText = `${state.eps} m`;
    };
    
    // Min Samples Slider
    const minSlider = document.getElementById('min-samples-slider');
    const minVal = document.getElementById('min-samples-val');
    minSlider.oninput = () => {
        state.minSamples = parseInt(minSlider.value);
        minVal.innerText = `${state.minSamples} trees`;
    };
    
    // Scan Button
    document.getElementById('refresh-btn').onclick = scanAndProcess;
    
    // Exports
    document.getElementById('export-kml').onclick = downloadKML;
    document.getElementById('export-csv').onclick = downloadCSV;
    
    // Collapsible Drawer Panel
    const panel = document.getElementById('hotspots-panel');
    document.getElementById('panel-toggle').onclick = () => {
        panel.classList.toggle('open');
    };
    
    // Address Search Logic
    const locInput = document.getElementById('location-input');
    const searchBtn = document.getElementById('search-btn');
    const suggestions = document.getElementById('suggestions-box');
    
    let debounceTimer;
    locInput.oninput = () => {
        clearTimeout(debounceTimer);
        const q = locInput.value.trim();
        if (q.length < 3) {
            suggestions.classList.add('hidden');
            return;
        }
        
        // Search suggestions after typing delay (300ms)
        debounceTimer = setTimeout(async () => {
            const results = await geocodeLocation(q);
            if (results && results.length > 0) {
                suggestions.innerHTML = '';
                results.forEach(res => {
                    const div = document.createElement('div');
                    div.className = 'suggestion-item';
                    div.innerText = res.display_name;
                    div.onclick = () => {
                        locInput.value = res.display_name;
                        state.lat = parseFloat(res.lat);
                        state.lon = parseFloat(res.lon);
                        suggestions.classList.add('hidden');
                        scanAndProcess(); // Auto-scan when selected
                    };
                    suggestions.appendChild(div);
                });
                suggestions.classList.remove('hidden');
            } else {
                suggestions.classList.add('hidden');
            }
        }, 300);
    };
    
    // Trigger search when pressing Enter or Clicking Magnifying Glass
    searchBtn.onclick = async () => {
        const q = locInput.value.trim();
        if (!q) return;
        showLoading("Searching Location...", `Resolving: "${q}"`);
        const results = await geocodeLocation(q);
        if (results && results.length > 0) {
            const top = results[0];
            locInput.value = top.display_name;
            state.lat = parseFloat(top.lat);
            state.lon = parseFloat(top.lon);
            suggestions.classList.add('hidden');
            scanAndProcess();
        } else {
            hideLoading();
            alert(`Could not find the location "${q}". Please try another search term.`);
        }
    };
    
    locInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
            searchBtn.click();
        }
    };
    
    // Close suggestions if clicking elsewhere
    document.addEventListener('click', (e) => {
        if (e.target !== locInput && e.target !== suggestions) {
            suggestions.classList.add('hidden');
        }
    });

    // QR Code Modal Close Button
    const modal = document.getElementById('qr-modal');
    document.getElementById('close-modal-btn').onclick = () => {
        modal.classList.add('hidden');
    };
    
    // Close modal if clicking the background overlay
    modal.onclick = (e) => {
        if (e.target === modal) {
            modal.classList.add('hidden');
        }
    };
}

// Send coordinates to Google Maps on phone via QR code modal
window.sendToPhone = function(lat, lon) {
    const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
    
    // Call the free public QR code API to render a 200x200 QR code
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(gmapsUrl)}`;
    
    document.getElementById('qr-image').src = qrUrl;
    document.getElementById('direct-maps-link').href = gmapsUrl;
    
    // Display the Modal
    const modal = document.getElementById('qr-modal');
    modal.classList.remove('hidden');
    
    // Refresh icons inside modal
    lucide.createIcons();
};

// App Entrypoint
window.onload = () => {
    initIcons();
    initMap();
    setupControls();
    
    // Initial Scan on load
    scanAndProcess();
};
