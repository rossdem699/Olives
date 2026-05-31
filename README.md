# OliveScout 🌿

OliveScout is an interactive, client-side web application and Python clustering tool designed to help urban foragers locate, analyze, and navigate to harvestable olive tree (*Olea europaea*) concentrations on public nature strips and verges.

By combining crowd-sourced observations with official council tree registries, the application calculates dense hotspots using the **DBSCAN** machine learning algorithm, allowing you to plan walkable foraging routes.

---

## ✨ Features

- **Multi-Source Data Aggregation:** Programmatically queries the **iNaturalist API**, the **Atlas of Living Australia (ALA) API**, and the **City of Melbourne Council Tree Registry** in real-time.
- **Client-Side DBSCAN Clustering:** Automatically groups street trees into high-density "hotspots" based on maximum walk distance (Epsilon) and minimum tree parameters.
- **Dynamic Location Geocoding:** Search for any Australian suburb or address (utilizing OpenStreetMap Nominatim), and the app will pan, fetch coordinates, and re-scan the area on the fly.
- **Verge Verification (Satellite View):** Switch map layers to high-resolution satellite imagery (ESRI World Imagery) to visually verify if trees are on public nature strips (between the road curb and fences) or private property before leaving home.
- **Send to Mobile (Google Maps QR Code):** Click any tree marker or **click anywhere on the map** to generate a QR code. Scan it with your phone's camera to immediately open the exact coordinates in the mobile Google Maps app for navigation.
- **Data Exporting:** Export the filtered tree datasets directly as a spreadsheet **CSV** or a Google Earth **KML** file to view pins plotted over their 3D satellite models.

---

## 🛠️ Tech Stack

### Web Application (Frontend)
- **Structure & Icons:** HTML5, Lucide Icons
- **Styling:** CSS3 (Frosted-glass / Glassmorphism, responsive sidebar layout, dark mode aesthetic)
- **Maps & Logic:** JavaScript (ES6+, Fetch API, Leaflet.js map layers)

### Python Analysis Tool (Backend/CLI)
- **Runtime:** Python 3
- **Data Wrangling:** Pandas, Numpy
- **Clustering ML:** Scikit-learn (DBSCAN)
- **Map Compilation:** Folium
- **Networking:** Requests

---

## 📂 Project Structure

```
Olives/
├── find_olives.py       # Python CLI script (fetches, clusters, & saves CSV/KML/HTML)
├── index.html           # Web app structural entrypoint
├── style.css            # Custom UI stylesheet (glassmorphism & Leaflet overrides)
├── app.js               # Web app frontend engine (fetching, DBSCAN, & QR generation)
├── requirements.txt     # Python libraries needed for find_olives.py
└── .gitignore           # File rules to ignore venv/ and auto-generated data outputs
```

---

## 🚀 Installation & Setup

Follow these steps to set up the project locally on your machine.

### Prerequisites
Make sure you have **Python 3** and **Git** installed on your system.

### 1. Clone the Repository
```bash
git clone https://github.com/your-username/Olives.git
cd Olives
```

### 2. Create a Virtual Environment
It is recommended to use a virtual environment to isolate the project's dependencies:
```bash
# Create the environment named 'venv'
python3 -m venv venv

# Activate the virtual environment
# On Linux/macOS:
source venv/bin/activate
# On Windows (Command Prompt):
venv\Scripts\activate.bat
# On Windows (PowerShell):
venv\Scripts\Activate.ps1
```

### 3. Install Dependencies
Install the required packages listed in `requirements.txt`:
```bash
pip install -r requirements.txt
```

---

## 🏃 How to Run

You can run this project in two ways: as a standalone Python CLI script or as an interactive local web application.

### Method A: The Interactive Web Application (Recommended)
This launches a local web server allowing you to search locations, change sliders, visually inspect canopies on satellite view, and scan QR codes with your phone.

1. Start Python's built-in HTTP server in your terminal:
   ```bash
   python3 -m http.server 8000
   ```
2. Open your web browser and navigate to:
   **[http://localhost:8000](http://localhost:8000)**

### Method B: The Python CLI Script
If you want to run quick batch calculations or generate offline maps directly from the terminal.

Run the script with default options (scans a 10 km radius around Reservoir, VIC):
```bash
python find_olives.py
```

#### CLI Options
You can customize the search by passing optional arguments:
```bash
python find_olives.py --lat <latitude> --lon <longitude> --radius <radius_in_km> --eps <closeness_in_meters> --min-samples <min_trees>
```

- `--lat` / `--lon`: Center coordinates (e.g. `--lat -37.7400 --lon 144.9630` for Coburg).
- `--radius`: The search radius in kilometers (default: `10.0`).
- `--eps`: Maximum distance in meters between trees to count them in a cluster (default: `150.0`).
- `--min-samples`: Minimum trees required to form a harvesting hotspot (default: `3`).
- `--output-dir`: Folder to save the generated outputs (default: `.`).

#### CLI Outputs
The script generates three outputs in your directory:
1. `olive_locations.csv` - Spreadsheet of all compiled tree coordinates and metadata.
2. `olive_locations.kml` - Placemark file to open directly in Google Earth Pro.
3. `olive_map.html` - Leaflet interactive map containing your scanning results.

---

## 🔒 Data Licensing & Attribution
Data sourced dynamically through the API is contributed by communities under:
- **iNaturalist:** Creative Commons (CC) licenses determined by individual observers.
- **Atlas of Living Australia (ALA):** Creative Commons Attribution (CC BY) licenses.
- **City of Melbourne:** Open Data Commons Attribution License.

This project is intended strictly for non-commercial foraging education and urban forestry research. Please forage responsibly, respect private property boundaries, and verify local council rules before harvesting.
