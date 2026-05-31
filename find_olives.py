#!/usr/bin/env python3
import argparse
import os
import requests
import json
import math
import pandas as pd
import numpy as np
from sklearn.cluster import DBSCAN
import folium
from datetime import datetime

# Center of Reservoir, VIC by default
DEFAULT_LAT = -37.7167
DEFAULT_LON = 145.0000

def get_inaturalist_data(lat, lon, radius_km, headers):
    """Fetches Olea europaea observations from iNaturalist API."""
    print("Fetching data from iNaturalist API...")
    
    # 1. First get the taxon ID for Olea europaea (Olive)
    taxon_url = "https://api.inaturalist.org/v1/taxa"
    try:
        taxa_res = requests.get(taxon_url, params={"q": "Olea europaea"}, headers=headers, timeout=10)
        if taxa_res.status_code != 200:
            print(f"  iNaturalist taxon search failed: HTTP {taxa_res.status_code}")
            return []
        
        taxa_results = taxa_res.json().get("results", [])
        if not taxa_results:
            print("  No Olea europaea taxon found on iNaturalist.")
            return []
        
        taxon_id = taxa_results[0]["id"]
        print(f"  Matched Taxon: {taxa_results[0]['name']} (ID: {taxon_id})")
    except Exception as e:
        print(f"  Error searching iNaturalist taxon: {e}")
        return []

    # 2. Get observations for this taxon within the radius
    obs_url = "https://api.inaturalist.org/v1/observations"
    observations = []
    page = 1
    per_page = 200
    
    while True:
        params = {
            "taxon_id": taxon_id,
            "lat": lat,
            "lng": lon,
            "radius": radius_km,
            "per_page": per_page,
            "page": page,
            "order": "desc",
            "order_by": "observed_on"
        }
        try:
            res = requests.get(obs_url, params=params, headers=headers, timeout=15)
            if res.status_code != 200:
                print(f"  iNaturalist observations fetch failed: HTTP {res.status_code}")
                break
            
            data = res.json()
            results = data.get("results", [])
            if not results:
                break
            
            for obs in results:
                # Extract lat/lon
                loc = obs.get("location")
                if not loc:
                    continue
                try:
                    obs_lat, obs_lon = map(float, loc.split(","))
                except ValueError:
                    continue
                
                # Extract photo URL (medium size is better than square thumbnail)
                photo_url = None
                photos = obs.get("photos", [])
                if photos and len(photos) > 0:
                    orig_url = photos[0].get("url")
                    if orig_url:
                        photo_url = orig_url.replace("square", "medium")
                
                # Get date
                obs_date = obs.get("observed_on") or obs.get("created_at")
                if obs_date:
                    try:
                        # Normalize date string
                        obs_date = obs_date.split("T")[0]
                    except:
                        pass
                else:
                    obs_date = "Unknown date"

                observations.append({
                    "id": f"inat-{obs.get('id')}",
                    "lat": obs_lat,
                    "lon": obs_lon,
                    "name": "Olea europaea (Olive)",
                    "locality": obs.get("place_guess") or "Street verge / Nature strip",
                    "observer": obs.get("user", {}).get("login") or "Anonymous iNaturalist user",
                    "date": obs_date,
                    "url": f"https://www.inaturalist.org/observations/{obs.get('id')}",
                    "photo_url": photo_url,
                    "source": "iNaturalist"
                })
            
            # Pagination check
            total_results = data.get("total_results", 0)
            if len(observations) >= total_results or len(results) < per_page:
                break
            page += 1
            if page > 5: # Safety cap to avoid calling too many pages
                break
        except Exception as e:
            print(f"  Error fetching iNaturalist page {page}: {e}")
            break
            
    print(f"  Retrieved {len(observations)} observations from iNaturalist.")
    return observations

def get_ala_data(lat, lon, radius_km, headers):
    """Fetches Olea europaea records from the Atlas of Living Australia API."""
    print("Fetching data from Atlas of Living Australia (ALA)...")
    
    # Calculate a bounding box equivalent to the radius in km
    # 1 degree lat is ~111km. 1 degree lon is ~111km * cos(lat)
    lat_diff = radius_km / 110.574
    lon_diff = radius_km / (111.320 * math.cos(math.radians(lat)))
    
    s = lat - lat_diff
    n = lat + lat_diff
    w = lon - lon_diff
    e = lon + lon_diff
    
    url = "https://biocache-ws.ala.org.au/ws/occurrences/search"
    params = {
        "q": 'scientificName:"Olea europaea"',
        "fq": [
            f"decimalLatitude:[{s:.6f} TO {n:.6f}]",
            f"decimalLongitude:[{w:.6f} TO {e:.6f}]"
        ],
        "pageSize": 500
    }
    
    records = []
    try:
        res = requests.get(url, params=params, headers=headers, timeout=15)
        if res.status_code == 200:
            data = res.json()
            occurrences = data.get("occurrences", [])
            for occ in occurrences:
                # Extract lat/lon
                occ_lat = occ.get("decimalLatitude")
                occ_lon = occ.get("decimalLongitude")
                if occ_lat is None or occ_lon is None:
                    continue
                
                # Check resource name
                resource_name = occ.get("dataResourceName", "ALA")
                # iNaturalist records are also shared with ALA. We will label them as iNaturalist
                # to prevent duplicating in later steps if they match.
                source = "ALA"
                if "iNaturalist" in resource_name:
                    source = "iNaturalist"
                
                # Format date
                event_date_ms = occ.get("eventDate")
                occ_date = "Unknown date"
                if event_date_ms:
                    try:
                        occ_date = datetime.fromtimestamp(event_date_ms / 1000.0).strftime('%Y-%m-%d')
                    except:
                        pass
                
                records.append({
                    "id": f"ala-{occ.get('uuid')}",
                    "lat": float(occ_lat),
                    "lon": float(occ_lon),
                    "name": "Olea europaea (Olive)",
                    "locality": occ.get("locality") or occ.get("state") or "Public area / Park",
                    "observer": occ.get("collector") or occ.get("recordedBy") or "ALA contributor",
                    "date": occ_date,
                    "url": f"https://biocache.ala.org.au/occurrences/{occ.get('uuid')}",
                    "photo_url": occ.get("firstImageUrl") or occ.get("thumbnailUrl"),
                    "source": source
                })
        else:
            print(f"  ALA fetch failed: HTTP {res.status_code}")
    except Exception as e:
        print(f"  Error querying ALA API: {e}")
        
    print(f"  Retrieved {len(records)} records from ALA.")
    return records
def haversine_distance(lat1, lon1, lat2, lon2):
    """Calculates the Haversine distance between two points in km."""
    R = 6371.0  # Earth's radius in km
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c

def get_melbourne_council_data(lat, lon, radius_km, headers):
    """Fetches official street tree records from the City of Melbourne Open Data API."""
    print("Fetching data from City of Melbourne Council Tree Registry...")
    url = "https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/trees-with-species-and-dimensions-urban-forest/records"
    params = {
        "where": "scientific_name like 'Olea europaea%'",
        "limit": 100
    }
    
    records = []
    try:
        res = requests.get(url, params=params, headers=headers, timeout=10)
        if res.status_code == 200:
            results = res.json().get("results", [])
            for r in results:
                # Extract lat/lon safely
                occ_lat = r.get("latitude") or r.get("coordinatelocation", {}).get("lat") or r.get("geolocation", {}).get("lat")
                occ_lon = r.get("longitude") or r.get("coordinatelocation", {}).get("lon") or r.get("geolocation", {}).get("lon")
                if occ_lat is None or occ_lon is None:
                    continue
                
                # Check distance from search center
                dist = haversine_distance(lat, lon, float(occ_lat), float(occ_lon))
                if dist > radius_km:
                    continue
                
                # Extract metadata
                com_id = r.get("com_id", "unknown")
                age = r.get("age_description") or "Unknown age"
                precinct = r.get("precinct") or "Melbourne"
                located_in = r.get("located_in") or "Street verge"
                date_planted = r.get("date_planted") or r.get("year_planted") or "Unknown planting date"
                
                records.append({
                    "id": f"melb-{com_id}",
                    "lat": float(occ_lat),
                    "lon": float(occ_lon),
                    "name": "Olea europaea (Olive)",
                    "locality": f"{located_in} at {precinct}, VIC (Nature strip/Verge)",
                    "observer": "City of Melbourne Council",
                    "date": f"Planted: {date_planted} ({age})",
                    "url": f"https://data.melbourne.vic.gov.au/explore/dataset/trees-with-species-and-dimensions-urban-forest/table/?q={com_id}",
                    "photo_url": None,
                    "source": "Melbourne Council"
                })
        else:
            print(f"  Melbourne Council fetch failed: HTTP {res.status_code}")
    except Exception as e:
        print(f"  Error querying Melbourne Council API: {e}")
        
    print(f"  Retrieved {len(records)} records from Melbourne Council within radius.")
    return records

def merge_and_deduplicate(inat_data, ala_data, council_data):
    """Merges and de-duplicates tree coordinates between datasets."""
    print("Merging and de-duplicating records...")
    combined = inat_data + ala_data + council_data
    if not combined:
        return pd.DataFrame()
    
    df = pd.DataFrame(combined)
    
    # Simple spatial de-duplication: trees within ~5 meters of each other are merged
    # 5 meters is approx 0.00005 degrees
    # We round to 5 decimal places for lat/lon as a rough bucket
    df['lat_round'] = df['lat'].round(5)
    df['lon_round'] = df['lon'].round(5)
    
    # Sort so that iNaturalist records or records with photos are preferred
    df['has_photo'] = df['photo_url'].notna()
    df = df.sort_values(by=['lat_round', 'lon_round', 'has_photo', 'source'], ascending=[True, True, False, True])
    
    # Drop duplicates by rounded coordinates
    dedup_df = df.drop_duplicates(subset=['lat_round', 'lon_round'], keep='first').copy()
    dedup_df = dedup_df.drop(columns=['lat_round', 'lon_round', 'has_photo'])
    
    print(f"  Initial combined count: {len(combined)}")
    print(f"  After spatial de-duplication: {len(dedup_df)} unique olive tree locations.")
    return dedup_df

def perform_clustering(df, eps_meters, min_samples):
    """Performs DBSCAN clustering to find dense hotspots of olive trees."""
    if df.empty or len(df) < min_samples:
        df['cluster_id'] = -1
        return df, {}
    
    print(f"Running DBSCAN clustering (epsilon={eps_meters}m, min_trees={min_samples})...")
    
    # Convert coordinates to Radians for the Haversine formula (distance in radians)
    coords = np.radians(df[['lat', 'lon']].values)
    
    # Convert epsilon meters to radians: Earth's mean radius is 6,371,008.8 meters
    kms_per_radian = 6371008.8
    epsilon_radians = eps_meters / kms_per_radian
    
    db = DBSCAN(eps=epsilon_radians, min_samples=min_samples, metric='haversine')
    df['cluster_id'] = db.fit_predict(coords)
    
    clusters = df[df['cluster_id'] != -1]
    cluster_counts = clusters['cluster_id'].value_counts()
    
    print(f"  Found {len(cluster_counts)} high-density olive tree hotspots.")
    
    cluster_info = {}
    for cid, count in cluster_counts.items():
        c_data = clusters[clusters['cluster_id'] == cid]
        center_lat = c_data['lat'].mean()
        center_lon = c_data['lon'].mean()
        
        # Build description of area
        # Try to find a common road or locality from the data
        localities = c_data['locality'].dropna().tolist()
        main_locality = "Public nature strip"
        if localities:
            # Pick a common address/place guess or the shortest street description
            street_guesses = [l for l in localities if len(l) < 50 and ',' in l]
            if street_guesses:
                main_locality = max(set(street_guesses), key=street_guesses.count)
            else:
                main_locality = max(set(localities), key=localities.count)
        
        cluster_info[int(cid)] = {
            "count": int(count),
            "center_lat": float(center_lat),
            "center_lon": float(center_lon),
            "approx_address": main_locality
        }
        print(f"  -> Hotspot #{cid}: {count} trees concentrated near {main_locality} (Lat: {center_lat:.5f}, Lon: {center_lon:.5f})")
        
    return df, cluster_info

def generate_kml(df, cluster_info, output_path):
    """Generates a KML file for use in Google Earth."""
    print(f"Generating Google Earth KML file: {output_path}...")
    
    kml_header = """<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Olive Tree Hotspots &amp; Foraging Map</name>
    <description>Harvestable olive tree locations and high-concentration zones.</description>
    
    <!-- Styles -->
    <Style id="oliveTreeNormal">
      <IconStyle>
        <color>ff00ff00</color> <!-- Green -->
        <scale>0.8</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href>
        </Icon>
      </IconStyle>
    </Style>
    <Style id="oliveTreeCluster">
      <IconStyle>
        <color>ff0000ff</color> <!-- Red/Orange -->
        <scale>1.1</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/shapes/target.png</href>
        </Icon>
      </IconStyle>
    </Style>
    <Style id="hotspotCenter">
      <IconStyle>
        <color>ff00ffff</color> <!-- Yellow -->
        <scale>1.3</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/shapes/star.png</href>
        </Icon>
      </IconStyle>
    </Style>
"""
    
    # Write Hotspots Folder
    hotspots_kml = "    <Folder>\n      <name>Hotspot Centers (Concentrations)</name>\n"
    for cid, info in cluster_info.items():
        hotspots_kml += f"""      <Placemark>
        <name>Hotspot #{cid} ({info['count']} Trees)</name>
        <description><![CDATA[
          <h3>Olive Tree Hotspot #{cid}</h3>
          <p><b>Tree Count:</b> {info['count']} trees clustered closely</p>
          <p><b>Estimated Area:</b> {info['approx_address']}</p>
          <p><b>Coordinates:</b> {info['center_lat']:.5f}, {info['center_lon']:.5f}</p>
        ]]></description>
        <styleUrl>#hotspotCenter</styleUrl>
        <Point>
          <coordinates>{info['center_lon']},{info['center_lat']},0</coordinates>
        </Point>
      </Placemark>
"""
    hotspots_kml += "    </Folder>\n"
    
    # Write Tree Points Folder
    trees_kml = "    <Folder>\n      <name>Individual Olive Trees</name>\n"
    for _, row in df.iterrows():
        is_clustered = row['cluster_id'] != -1
        style = "#oliveTreeCluster" if is_clustered else "#oliveTreeNormal"
        cluster_text = f"Hotspot #{row['cluster_id']}" if is_clustered else "Isolated Tree"
        
        photo_html = f'<br/><img src="{row["photo_url"]}" width="200"/><br/>' if pd.notna(row['photo_url']) else ""
        
        trees_kml += f"""      <Placemark>
        <name>{row['locality'][:30]} ({row['source']})</name>
        <description><![CDATA[
          <h3>Olive Tree ({row['name']})</h3>
          <p><b>Location:</b> {row['locality']}</p>
          <p><b>Status:</b> {cluster_text}</p>
          <p><b>Observed:</b> {row['date']} by {row['observer']}</p>
          <p><b>Source:</b> {row['source']}</p>
          <p><a href="{row['url']}">View Original Record &amp; Photos</a></p>
          {photo_html}
        ]]></description>
        <styleUrl>{style}</styleUrl>
        <Point>
          <coordinates>{row['lon']},{row['lat']},0</coordinates>
        </Point>
      </Placemark>
"""
    trees_kml += "    </Folder>\n"
    
    kml_footer = """  </Document>
</kml>
"""
    
    with open(output_path, 'w', encoding='utf-8') as f:
        f.write(kml_header + hotspots_kml + trees_kml + kml_footer)
    print("  KML file generated successfully.")

def generate_interactive_map(df, cluster_info, lat, lon, output_path):
    """Generates an interactive HTML map with satellite layers, hotspots, and popups."""
    print(f"Generating interactive Leaflet HTML map: {output_path}...")
    
    # Create map centered at coordinates
    m = folium.Map(location=[lat, lon], zoom_start=13, control_scale=True)
    
    # Add beautiful custom tiles
    folium.TileLayer(
        tiles='openstreetmap',
        name='Street Map',
        control=True
    ).add_to(m)
    
    # ESRI World Imagery (Satellite)
    folium.TileLayer(
        tiles='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attr='Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
        name='Satellite View',
        control=True
    ).add_to(m)

    # 1. Plot the search center
    folium.Marker(
        location=[lat, lon],
        popup="<b>Search Center</b>",
        tooltip="Search Center",
        icon=folium.Icon(color='blue', icon='info-sign')
    ).add_to(m)

    # Create feature groups for organization
    isolated_group = folium.FeatureGroup(name="Isolated Trees", show=True)
    cluster_group = folium.FeatureGroup(name="Clustered Trees (Hotspots)", show=True)
    zones_group = folium.FeatureGroup(name="Hotspot Zones (100m buffers)", show=True)

    # Plot individual trees
    for _, row in df.iterrows():
        is_clustered = row['cluster_id'] != -1
        
        # Build Popup HTML
        photo_html = f'<img src="{row["photo_url"]}" style="width:100%; max-width:200px; border-radius:5px; margin-bottom:8px;"/><br/>' if pd.notna(row['photo_url']) else ""
        popup_html = f"""
        <div style="font-family: Arial, sans-serif; width: 220px; line-height: 1.4;">
            <h4 style="margin: 0 0 5px 0; color: #2e7d32;">Olive Tree ({row['name']})</h4>
            {photo_html}
            <b>Address/Locality:</b> {row['locality']}<br/>
            <b>Source:</b> {row['source']}<br/>
            <b>Date Spotted:</b> {row['date']}<br/>
            <b>Spotter:</b> {row['observer']}<br/>
            <a href="{row['url']}" target="_blank" style="display:inline-block; margin-top:8px; color:#1565c0; text-decoration:none; font-weight:bold;">View Details &rarr;</a>
        </div>
        """
        
        # Tooltip
        tooltip_text = f"Olive Tree ({row['source']}) - {'In Hotspot #' + str(row['cluster_id']) if is_clustered else 'Isolated'}"
        
        if is_clustered:
            # Clustered trees get Orange/Red circle markers
            folium.CircleMarker(
                location=[row['lat'], row['lon']],
                radius=7,
                color="#b71c1c", # Dark red boundary
                fill=True,
                fill_color="#ff5722", # Orange fill
                fill_opacity=0.8,
                popup=folium.Popup(popup_html, max_width=250),
                tooltip=tooltip_text
            ).add_to(cluster_group)
            
            # Draw a small 50-meter buffer around each clustered tree to show harvestable zone coverage
            folium.Circle(
                location=[row['lat'], row['lon']],
                radius=50,
                color="#ff5722",
                weight=1,
                fill=True,
                fill_color="#ffcc80",
                fill_opacity=0.15,
                tooltip=f"Harvesting Zone buffer (50m)"
            ).add_to(zones_group)
        else:
            # Isolated trees get Silver/Green circle markers
            folium.CircleMarker(
                location=[row['lat'], row['lon']],
                radius=6,
                color="#2e7d32", # Green boundary
                fill=True,
                fill_color="#81c784", # Silver green fill
                fill_opacity=0.8,
                popup=folium.Popup(popup_html, max_width=250),
                tooltip=tooltip_text
            ).add_to(isolated_group)

    # 2. Add Hotspot center markers and indicators
    for cid, info in cluster_info.items():
        popup_hotspot = f"""
        <div style="font-family: Arial, sans-serif; width: 200px; line-height: 1.4;">
            <h4 style="margin: 0 0 5px 0; color: #d84315;">Hotspot #{cid}</h4>
            <b>Concentration:</b> {info['count']} trees<br/>
            <b>General Location:</b> {info['approx_address']}<br/>
            <p style="font-size:11px; color:#555; margin-top:5px;">This area has a high density of street olive trees. Perfect for foot walks and harvesting.</p>
        </div>
        """
        folium.Marker(
            location=[info['center_lat'], info['center_lon']],
            popup=folium.Popup(popup_hotspot, max_width=220),
            tooltip=f"Hotspot #{cid}: {info['count']} Trees",
            icon=folium.DivIcon(html=f"""
                <div style="
                    background-color: #d84315; 
                    color: white; 
                    border-radius: 50%; 
                    width: 30px; 
                    height: 30px; 
                    display: flex; 
                    align-items: center; 
                    justify-content: center; 
                    font-weight: bold; 
                    border: 2px solid white;
                    box-shadow: 0px 0px 5px rgba(0,0,0,0.5);
                    transform: translate(-15px, -15px);
                ">#{cid}</div>
            """)
        ).add_to(cluster_group)

    # Add features to map
    zones_group.add_to(m)
    isolated_group.add_to(m)
    cluster_group.add_to(m)
    
    # Layer control to let users toggle layers
    folium.LayerControl(collapsed=False).add_to(m)
    
    # Save the map
    m.save(output_path)
    print("  Interactive Leaflet HTML map generated successfully.")

def main():
    parser = argparse.ArgumentParser(description="Find olive tree hotspots (concentrations) in Melbourne nature strips using citizen science databases.")
    parser.add_argument("--lat", type=float, default=DEFAULT_LAT, help="Center latitude (e.g. -37.7167 for Reservoir)")
    parser.add_argument("--lon", type=float, default=DEFAULT_LON, help="Center longitude (e.g. 145.0000 for Reservoir)")
    parser.add_argument("--radius", type=float, default=10.0, help="Search radius in kilometers (default: 10.0)")
    parser.add_argument("--eps", type=float, default=150.0, help="Epsilon distance in meters for DBSCAN clustering (default: 150.0)")
    parser.add_argument("--min-samples", type=int, default=3, help="Minimum trees near each other to flag a hotspot (default: 3)")
    parser.add_argument("--output-dir", type=str, default=".", help="Directory to save generated outputs (default: current dir)")
    
    args = parser.parse_args()
    
    headers = {
        "User-Agent": "OliveTreeForagerApp/1.0 (contact: ross@example.com; urban foraging analysis)"
    }
    
    print(f"=== Starting Olive Tree Mapping Project ===")
    print(f"Search location: Lat {args.lat:.5f}, Lon {args.lon:.5f} (Radius: {args.radius} km)")
    print(f"Clustering config: Epsilon = {args.eps}m, Min Trees = {args.min_samples}")
    
    # Create output directory if it doesn't exist
    os.makedirs(args.output_dir, exist_ok=True)
    
    # Fetch datasets
    inat_data = get_inaturalist_data(args.lat, args.lon, args.radius, headers)
    ala_data = get_ala_data(args.lat, args.lon, args.radius, headers)
    council_data = get_melbourne_council_data(args.lat, args.lon, args.radius, headers)
    
    # Merge & De-duplicate
    df = merge_and_deduplicate(inat_data, ala_data, council_data)
    
    if df.empty:
        print("\n[!] No olive trees found in this area. Try increasing the search radius or choosing a different location.")
        return
        
    # Perform ML Clustering (DBSCAN)
    df, cluster_info = perform_clustering(df, args.eps, args.min_samples)
    
    # Save CSV
    csv_path = os.path.join(args.output_dir, "olive_locations.csv")
    df.to_csv(csv_path, index=False)
    print(f"Saved database to CSV: {csv_path}")
    
    # Save KML (for Google Earth)
    kml_path = os.path.join(args.output_dir, "olive_locations.kml")
    generate_kml(df, cluster_info, kml_path)
    
    # Save HTML Interactive Map
    html_path = os.path.join(args.output_dir, "olive_map.html")
    generate_interactive_map(df, cluster_info, args.lat, args.lon, html_path)
    
    print("\n=== Project Complete! ===")
    print(f"Total olive trees found: {len(df)}")
    print(f"Number of hotspots identified: {len(cluster_info)}")
    print(f"Outputs generated:")
    print(f"  1. CSV database: {csv_path}")
    print(f"  2. Google Earth KML: {kml_path}")
    print(f"  3. Interactive Map (double click to open in browser): {html_path}")
    print("=========================")

if __name__ == "__main__":
    main()
