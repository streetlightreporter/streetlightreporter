// ============================================================================
// CITIZEN REPORT PAGE LOGIC (app.js)
// ============================================================================

const isSupabaseConfigured =
  typeof SUPABASE_URL === "string" &&
  SUPABASE_URL.startsWith("http") &&
  typeof SUPABASE_ANON_KEY === "string" &&
  SUPABASE_ANON_KEY !== "YOUR_SUPABASE_ANON_KEY";

const sb = isSupabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

// Local fallback key (only used if config.js is not yet filled in)
const LOCAL_STORAGE_KEY = "demo_streetlight_reports";

// Demo Street Grid origin & scale (1 pixel = 0.5 meters)
const DEMO_ORIGIN = { lat: 12.2958, lng: 76.6394 };
const METERS_PER_PIXEL = 0.5;

// App state
let mapMode = "osm"; // "osm" | "demo"
let selectedLat = DEMO_ORIGIN.lat;
let selectedLng = DEMO_ORIGIN.lng;
let selectedFile = null;
let openReports = [];
let pendingReportData = null;
let matchedDuplicate = null;
let tileErrorCount = 0;

// Leaflet instances
let osmMap = null;
let userMarker = null;
let openMarkersLayer = null;

// DOM Elements
const configBanner = document.getElementById("configBanner");
const statusBanner = document.getElementById("statusBanner");
const coordsText = document.getElementById("coordsText");
const mapEl = document.getElementById("map");
const demoCanvas = document.getElementById("demoMapCanvas");
const btnOsmMode = document.getElementById("btnOsmMode");
const btnDemoMode = document.getElementById("btnDemoMode");
const btnGps = document.getElementById("btnGps");

const reportForm = document.getElementById("reportForm");
const btnCamera = document.getElementById("btnCamera");
const btnUpload = document.getElementById("btnUpload");
const cameraInput = document.getElementById("cameraInput");
const fileInput = document.getElementById("fileInput");
const previewBox = document.getElementById("previewBox");
const photoPreview = document.getElementById("photoPreview");
const btnRemovePhoto = document.getElementById("btnRemovePhoto");
const btnSubmit = document.getElementById("btnSubmit");

const duplicateModal = document.getElementById("duplicateModal");
const duplicateDetails = document.getElementById("duplicateDetails");
const btnConfirmSame = document.getElementById("btnConfirmSame");
const btnDifferentPole = document.getElementById("btnDifferentPole");
const btnCancelDup = document.getElementById("btnCancelDup");

// ============================================================================
// INITIALIZATION
// ============================================================================
document.addEventListener("DOMContentLoaded", async () => {
  if (!isSupabaseConfigured) {
    configBanner.classList.remove("hidden");
  }

  initOsmMap();
  await loadOpenReports();
  requestGpsLocation();
  bindEvents();
});

function bindEvents() {
  btnOsmMode.addEventListener("click", () => switchMapMode("osm"));
  btnDemoMode.addEventListener("click", () => switchMapMode("demo"));
  btnGps.addEventListener("click", requestGpsLocation);

  // Demo canvas click
  demoCanvas.addEventListener("click", (e) => {
    const rect = demoCanvas.getBoundingClientRect();
    const scaleX = demoCanvas.width / rect.width;
    const scaleY = demoCanvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const coords = canvasToLatLng(x, y, demoCanvas.width, demoCanvas.height);
    setSelectedLocation(coords.lat, coords.lng);
  });

  // Photo buttons
  btnCamera.addEventListener("click", () => cameraInput.click());
  btnUpload.addEventListener("click", () => fileInput.click());
  cameraInput.addEventListener("change", (e) => handlePhotoSelect(e.target.files[0]));
  fileInput.addEventListener("change", (e) => handlePhotoSelect(e.target.files[0]));
  btnRemovePhoto.addEventListener("click", clearPhoto);

  // Form submit
  reportForm.addEventListener("submit", handleFormSubmit);

  // Duplicate modal actions
  btnConfirmSame.addEventListener("click", handleConfirmDuplicate);
  btnDifferentPole.addEventListener("click", async () => {
    closeDuplicateModal();
    if (pendingReportData) {
      await saveNewReport(pendingReportData);
    }
  });
  btnCancelDup.addEventListener("click", () => {
    closeDuplicateModal();
    pendingReportData = null;
  });
}

// ============================================================================
// MAP & GPS FUNCTIONS
// ============================================================================
function initOsmMap() {
  osmMap = L.map("map").setView([selectedLat, selectedLng], 17);

  const tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  });

  tiles.on("tileerror", () => {
    tileErrorCount += 1;
    if (tileErrorCount === 3 && mapMode === "osm") {
      showBanner(
        "Map tiles could not load (offline or blocked). Switched to Demo Street Grid mode.",
        "info"
      );
      switchMapMode("demo");
    }
  });

  tiles.addTo(osmMap);

  openMarkersLayer = L.layerGroup().addTo(osmMap);

  userMarker = L.marker([selectedLat, selectedLng], { draggable: true }).addTo(osmMap);
  userMarker.bindPopup("Selected Streetlight Location").openPopup();

  userMarker.on("dragend", () => {
    const pos = userMarker.getLatLng();
    setSelectedLocation(pos.lat, pos.lng, false);
  });

  osmMap.on("click", (e) => {
    setSelectedLocation(e.latlng.lat, e.latlng.lng, false);
  });

  updateCoordsDisplay();
}

function switchMapMode(mode) {
  mapMode = mode;
  if (mode === "osm") {
    btnOsmMode.classList.add("active");
    btnDemoMode.classList.remove("active");
    mapEl.classList.remove("hidden");
    demoCanvas.classList.add("hidden");
    setTimeout(() => osmMap.invalidateSize(), 100);
  } else {
    btnDemoMode.classList.add("active");
    btnOsmMode.classList.remove("active");
    mapEl.classList.add("hidden");
    demoCanvas.classList.remove("hidden");

    // If current coordinates are far from demo grid, center on the demo neighborhood
    if (getDistanceMeters(selectedLat, selectedLng, DEMO_ORIGIN.lat, DEMO_ORIGIN.lng) > 140) {
      setSelectedLocation(DEMO_ORIGIN.lat, DEMO_ORIGIN.lng, false);
    } else {
      drawDemoGrid();
    }
  }
}

function requestGpsLocation() {
  if (!navigator.geolocation) {
    showBanner("GPS is not supported by your browser. Click the map or use Demo mode.", "warn");
    updateCoordsDisplay();
    return;
  }

  coordsText.textContent = "Getting GPS fix...";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      setSelectedLocation(pos.coords.latitude, pos.coords.longitude, true);
      if (mapMode === "demo") {
        switchMapMode("osm");
      }
    },
    () => {
      showBanner(
        "Could not get GPS (blocked or indoors). You can click the map or switch to Demo Street Grid.",
        "warn"
      );
      updateCoordsDisplay();
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

function setSelectedLocation(lat, lng, centerMap = true) {
  selectedLat = lat;
  selectedLng = lng;

  if (userMarker && osmMap) {
    userMarker.setLatLng([lat, lng]);
    if (centerMap) {
      osmMap.setView([lat, lng], 18);
    }
  }

  updateCoordsDisplay();
  if (mapMode === "demo") {
    drawDemoGrid();
  }
}

function updateCoordsDisplay() {
  coordsText.textContent = `Lat: ${selectedLat.toFixed(6)}, Lng: ${selectedLng.toFixed(6)}`;
}

// ============================================================================
// DEMO / FAKE STREET GRID MAP (OFFLINE / TESTING)
// ============================================================================
function latLngToCanvas(lat, lng, width, height) {
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((DEMO_ORIGIN.lat * Math.PI) / 180);

  const dxMeters = (lng - DEMO_ORIGIN.lng) * metersPerDegLng;
  const dyMeters = (lat - DEMO_ORIGIN.lat) * metersPerDegLat;

  const x = width / 2 + dxMeters / METERS_PER_PIXEL;
  const y = height / 2 - dyMeters / METERS_PER_PIXEL;
  return { x, y };
}

function canvasToLatLng(x, y, width, height) {
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((DEMO_ORIGIN.lat * Math.PI) / 180);

  const dxMeters = (x - width / 2) * METERS_PER_PIXEL;
  const dyMeters = (height / 2 - y) * METERS_PER_PIXEL;

  return {
    lat: DEMO_ORIGIN.lat + dyMeters / metersPerDegLat,
    lng: DEMO_ORIGIN.lng + dxMeters / metersPerDegLng,
  };
}

function drawDemoGrid() {
  const ctx = demoCanvas.getContext("2d");
  const w = demoCanvas.width;
  const h = demoCanvas.height;

  // Background park/block color
  ctx.fillStyle = "#eef2f6";
  ctx.fillRect(0, 0, w, h);

  // Horizontal & Vertical Streets
  const hStreets = [
    { y: 75, name: "Oak Avenue" },
    { y: 180, name: "Maple Street" },
    { y: 285, name: "Pine Road" },
  ];
  const vStreets = [
    { x: 110, name: "1st Cross" },
    { x: 260, name: "2nd Cross" },
    { x: 410, name: "3rd Cross" },
  ];

  ctx.fillStyle = "#cbd5e1";
  hStreets.forEach((s) => ctx.fillRect(0, s.y - 12, w, 24));
  vStreets.forEach((s) => ctx.fillRect(s.x - 12, 0, 24, h));

  // Street center dashed lines
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 8]);
  hStreets.forEach((s) => {
    ctx.beginPath();
    ctx.moveTo(0, s.y);
    ctx.lineTo(w, s.y);
    ctx.stroke();
  });
  vStreets.forEach((s) => {
    ctx.beginPath();
    ctx.moveTo(s.x, 0);
    ctx.lineTo(s.x, h);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  // Street labels
  ctx.fillStyle = "#334155";
  ctx.font = "bold 11px sans-serif";
  hStreets.forEach((s) => ctx.fillText(s.name, 10, s.y - 16));
  vStreets.forEach((s) => ctx.fillText(s.name, s.x + 16, 20));

  // Simulated streetlight poles at intersections & mid-blocks
  let poleNum = 101;
  hStreets.forEach((hs) => {
    vStreets.forEach((vs) => {
      const px = vs.x - 16;
      const py = hs.y - 16;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#64748b";
      ctx.font = "10px sans-serif";
      ctx.fillText(`P-${poleNum++}`, px - 12, py - 7);
    });
  });

  // Draw existing open reports with a 30m duplicate radius ring
  openReports.forEach((rep) => {
    const pos = latLngToCanvas(rep.latitude, rep.longitude, w, h);
    if (pos.x < -30 || pos.x > w + 30 || pos.y < -30 || pos.y > h + 30) return;

    // 30-meter radius circle (30m / 0.5m per px = 60px)
    ctx.strokeStyle = "rgba(220, 38, 38, 0.35)";
    ctx.fillStyle = "rgba(220, 38, 38, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 30 / METERS_PER_PIXEL, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Report dot
    ctx.fillStyle = rep.status === "In Progress" ? "#d97706" : "#dc2626";
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Draw user's selected location pin
  const pin = latLngToCanvas(selectedLat, selectedLng, w, h);
  ctx.fillStyle = "#2563eb";
  ctx.beginPath();
  ctx.arc(pin.x, pin.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = "#1e293b";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText("Your Pin", pin.x + 12, pin.y + 4);
}

// ============================================================================
// PHOTO HANDLING
// ============================================================================
function handlePhotoSelect(file) {
  if (!file) return;
  selectedFile = file;

  const reader = new FileReader();
  reader.onload = (e) => {
    photoPreview.src = e.target.result;
    previewBox.classList.remove("hidden");
  };
  reader.readAsDataURL(file);
}

function clearPhoto() {
  selectedFile = null;
  cameraInput.value = "";
  fileInput.value = "";
  photoPreview.src = "";
  previewBox.classList.add("hidden");
}

// ============================================================================
// DATA & DUPLICATE PREVENTION
// ============================================================================
async function loadOpenReports() {
  if (sb) {
    const { data, error } = await sb
      .from("reports")
      .select("*")
      .in("status", ["Reported", "In Progress"]);

    if (!error && data) {
      openReports = data;
    }
  } else {
    const saved = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    openReports = saved.filter((r) => r.status === "Reported" || r.status === "In Progress");
  }

  renderOpenReportsOnMap();
  if (mapMode === "demo") drawDemoGrid();
}

function renderOpenReportsOnMap() {
  if (!openMarkersLayer) return;
  openMarkersLayer.clearLayers();

  openReports.forEach((rep) => {
    const color = rep.status === "In Progress" ? "#d97706" : "#dc2626";
    const marker = L.circleMarker([rep.latitude, rep.longitude], {
      radius: 7,
      fillColor: color,
      color: "#ffffff",
      weight: 2,
      fillOpacity: 0.9,
    });

    marker.bindPopup(
      `<strong>${escapeHtml(rep.fault_type)}</strong><br/>` +
        `Status: ${escapeHtml(rep.status)}<br/>` +
        `Landmark: ${escapeHtml(rep.landmark || "N/A")}<br/>` +
        `Confirmations: 👍 ${rep.confirmations || 1}`
    );
    marker.addTo(openMarkersLayer);
  });
}

// Haversine formula to compute distance in meters between two GPS points
function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

async function handleFormSubmit(e) {
  e.preventDefault();
  hideBanner();

  const reporterName = document.getElementById("reporterName").value.trim();
  const rawMobile = document.getElementById("mobileNumber").value.replace(/[\s-]/g, "");
  const faultType = document.getElementById("faultType").value;
  const landmark = document.getElementById("landmark").value.trim();

  // 10-digit mobile validation
  if (!/^\d{10}$/.test(rawMobile)) {
    showBanner("Please enter a valid 10-digit mobile number.", "error");
    document.getElementById("mobileNumber").focus();
    return;
  }

  pendingReportData = {
    reporter_name: reporterName || null,
    mobile_number: rawMobile,
    fault_type: faultType,
    landmark: landmark || null,
    latitude: selectedLat,
    longitude: selectedLng,
  };

  // Refresh open reports to check for duplicates within 30 meters
  await loadOpenReports();

  let closest = null;
  let closestDist = Infinity;
  for (const rep of openReports) {
    const dist = getDistanceMeters(selectedLat, selectedLng, rep.latitude, rep.longitude);
    if (dist <= 30 && dist < closestDist) {
      closest = rep;
      closestDist = dist;
    }
  }

  if (closest) {
    matchedDuplicate = closest;
    showDuplicateModal(closest, closestDist);
    return;
  }

  await saveNewReport(pendingReportData);
}

function showDuplicateModal(rep, distanceMeters) {
  const badgeClass = rep.status === "In Progress" ? "badge-progress" : "badge-reported";
  duplicateDetails.innerHTML = `
    <div><strong>Problem:</strong> ${escapeHtml(rep.fault_type)}</div>
    <div><strong>Status:</strong> <span class="badge ${badgeClass}">${escapeHtml(rep.status)}</span></div>
    <div><strong>Landmark:</strong> ${escapeHtml(rep.landmark || "Not specified")}</div>
    <div><strong>Distance:</strong> ~${Math.round(distanceMeters)} meters away</div>
    <div><strong>Confirmations:</strong> 👍 ${rep.confirmations || 1}</div>
    ${
      rep.photo_url
        ? `<img src="${escapeHtml(rep.photo_url)}" alt="Existing streetlight report" />`
        : ""
    }
  `;
  duplicateModal.classList.remove("hidden");
}

function closeDuplicateModal() {
  duplicateModal.classList.add("hidden");
}

async function handleConfirmDuplicate() {
  if (!matchedDuplicate) return;
  btnConfirmSame.disabled = true;

  try {
    if (sb) {
      const { error } = await sb.rpc("increment_confirmations", {
        report_id: matchedDuplicate.id,
      });
      if (error) throw error;
    } else {
      const all = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
      const idx = all.findIndex((r) => r.id === matchedDuplicate.id);
      if (idx !== -1) {
        all[idx].confirmations = (all[idx].confirmations || 1) + 1;
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(all));
      }
    }

    closeDuplicateModal();
    reportForm.reset();
    clearPhoto();
    pendingReportData = null;
    matchedDuplicate = null;
    await loadOpenReports();
    showBanner("Thanks! Your confirmation (+1) was added to the existing report.", "success");
  } catch (err) {
    showBanner("Failed to confirm existing report: " + err.message, "error");
  } finally {
    btnConfirmSame.disabled = false;
  }
}

async function saveNewReport(reportData) {
  btnSubmit.disabled = true;
  btnSubmit.textContent = "Submitting...";

  try {
    let photoUrl = null;

    if (selectedFile) {
      if (sb) {
        const ext = selectedFile.name.split(".").pop() || "jpg";
        const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { error: uploadError } = await sb.storage
          .from("streetlight-photos")
          .upload(fileName, selectedFile);

        if (uploadError) throw uploadError;

        const { data: urlData } = sb.storage
          .from("streetlight-photos")
          .getPublicUrl(fileName);
        photoUrl = urlData.publicUrl;
      } else {
        // Preview mode: store data URL
        photoUrl = photoPreview.src || null;
      }
    }

    const row = {
      ...reportData,
      photo_url: photoUrl,
      status: "Reported",
      confirmations: 1,
    };

    if (sb) {
      const { error: insertError } = await sb.from("reports").insert([row]);
      if (insertError) throw insertError;
    } else {
      const all = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
      all.unshift({
        ...row,
        id: "local-" + Date.now(),
        created_at: new Date().toISOString(),
      });
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(all));
    }

    reportForm.reset();
    clearPhoto();
    pendingReportData = null;
    await loadOpenReports();
    showBanner("Thank you! Your broken streetlight report has been submitted.", "success");
  } catch (err) {
    showBanner("Error submitting report: " + err.message, "error");
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = "Submit Streetlight Report";
  }
}

// ============================================================================
// HELPERS
// ============================================================================
function showBanner(msg, type = "info") {
  statusBanner.textContent = msg;
  statusBanner.className = `banner banner-${type}`;
}

function hideBanner() {
  statusBanner.className = "banner hidden";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
