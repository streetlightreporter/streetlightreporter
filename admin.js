// ============================================================================
// ADMIN / REPAIR CREW DASHBOARD LOGIC (admin.js)
// ============================================================================

const isSupabaseConfigured =
  typeof SUPABASE_URL === "string" &&
  SUPABASE_URL.startsWith("http") &&
  typeof SUPABASE_ANON_KEY === "string" &&
  SUPABASE_ANON_KEY !== "YOUR_SUPABASE_ANON_KEY";

const sb = isSupabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const DEMO_ORIGIN = { lat: 12.2958, lng: 76.6394 };
const METERS_PER_PIXEL = 0.5;

let allReports = [];
let adminMapMode = "osm";
let adminMap = null;
let adminMarkersLayer = null;

// DOM Elements
const configBanner = document.getElementById("configBanner");
const adminBanner = document.getElementById("adminBanner");
const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const loginForm = document.getElementById("loginForm");
const btnLogout = document.getElementById("btnLogout");
const adminEmailLabel = document.getElementById("adminEmailLabel");

const statTotal = document.getElementById("statTotal");
const statReported = document.getElementById("statReported");
const statProgress = document.getElementById("statProgress");
const statFixed = document.getElementById("statFixed");

const statusFilter = document.getElementById("statusFilter");
const reportsTableBody = document.getElementById("reportsTableBody");
const btnRefresh = document.getElementById("btnRefresh");
const btnAdminOsm = document.getElementById("btnAdminOsm");
const btnAdminDemo = document.getElementById("btnAdminDemo");
const adminMapEl = document.getElementById("adminMap");
const adminDemoCanvas = document.getElementById("adminDemoCanvas");

const photoModal = document.getElementById("photoModal");
const modalFullPhoto = document.getElementById("modalFullPhoto");
const btnClosePhotoModal = document.getElementById("btnClosePhotoModal");

// ============================================================================
// INITIALIZATION & AUTH
// ============================================================================
document.addEventListener("DOMContentLoaded", async () => {
  if (!isSupabaseConfigured) {
    configBanner.classList.remove("hidden");
    return;
  }

  bindEvents();

  const {
    data: { session },
  } = await sb.auth.getSession();

  if (session) {
    showDashboard(session.user);
  } else {
    showLogin();
  }
});

function bindEvents() {
  loginForm.addEventListener("submit", handleLogin);
  btnLogout.addEventListener("click", handleLogout);
  btnRefresh.addEventListener("click", loadAllReports);
  statusFilter.addEventListener("change", renderTable);

  btnAdminOsm.addEventListener("click", () => switchAdminMap("osm"));
  btnAdminDemo.addEventListener("click", () => switchAdminMap("demo"));
  btnClosePhotoModal.addEventListener("click", () => photoModal.classList.add("hidden"));
  photoModal.addEventListener("click", (e) => {
    if (e.target === photoModal) photoModal.classList.add("hidden");
  });
}

async function handleLogin(e) {
  e.preventDefault();
  hideAdminBanner();

  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  const btnLogin = document.getElementById("btnLogin");

  btnLogin.disabled = true;
  btnLogin.textContent = "Signing in...";

  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    showDashboard(data.user);
  } catch (err) {
    showAdminBanner("Sign-in failed: " + err.message, "error");
  } finally {
    btnLogin.disabled = false;
    btnLogin.textContent = "Sign In";
  }
}

async function handleLogout() {
  await sb.auth.signOut();
  showLogin();
}

function showLogin() {
  loginSection.classList.remove("hidden");
  dashboardSection.classList.add("hidden");
  btnLogout.classList.add("hidden");
  adminEmailLabel.classList.add("hidden");
}

async function showDashboard(user) {
  loginSection.classList.add("hidden");
  dashboardSection.classList.remove("hidden");
  btnLogout.classList.remove("hidden");
  adminEmailLabel.textContent = user.email;
  adminEmailLabel.classList.remove("hidden");

  initAdminMap();
  await loadAllReports();
}

// ============================================================================
// LOAD & RENDER REPORTS
// ============================================================================
async function loadAllReports() {
  const { data, error } = await sb
    .from("reports")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    showAdminBanner("Could not load reports: " + error.message, "error");
    return;
  }

  allReports = data || [];
  updateStats();
  renderTable();
  renderMapMarkers();
  if (adminMapMode === "demo") drawAdminDemoGrid();
}

function updateStats() {
  statTotal.textContent = allReports.length;
  statReported.textContent = allReports.filter((r) => r.status === "Reported").length;
  statProgress.textContent = allReports.filter((r) => r.status === "In Progress").length;
  statFixed.textContent = allReports.filter((r) => r.status === "Fixed").length;
}

function renderTable() {
  const filterVal = statusFilter.value;
  const rows =
    filterVal === "All"
      ? allReports
      : allReports.filter((r) => r.status === filterVal);

  if (rows.length === 0) {
    reportsTableBody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; color: var(--muted);">
          No reports match this filter.
        </td>
      </tr>
    `;
    return;
  }

  reportsTableBody.innerHTML = rows
    .map((rep) => {
      const dateStr = new Date(rep.created_at).toLocaleString();
      const photoCell = rep.photo_url
        ? `<img src="${escapeHtml(rep.photo_url)}" class="thumb" alt="Pole photo" onclick="openPhotoModal('${escapeHtml(rep.photo_url)}')" />`
        : `<span class="hint">No photo</span>`;

      return `
        <tr>
          <td>${photoCell}</td>
          <td>
            <strong>${escapeHtml(rep.fault_type)}</strong><br/>
            <span class="hint">${escapeHtml(rep.landmark || "No landmark")}</span>
          </td>
          <td>
            ${escapeHtml(rep.reporter_name || "Anonymous")}<br/>
            <a href="tel:${escapeHtml(rep.mobile_number)}">${escapeHtml(rep.mobile_number)}</a>
          </td>
          <td>
            <span style="font-size: 0.82rem;">
              ${rep.latitude.toFixed(5)}, ${rep.longitude.toFixed(5)}
            </span><br/>
            <span class="hint">${dateStr}</span>
          </td>
          <td><strong>👍 ${rep.confirmations || 1}</strong></td>
          <td>
            <select
              class="status-select"
              onchange="updateReportStatus('${rep.id}', this.value)"
              style="padding: 6px 8px; font-size: 0.85rem;"
            >
              <option value="Reported" ${rep.status === "Reported" ? "selected" : ""}>Reported</option>
              <option value="In Progress" ${rep.status === "In Progress" ? "selected" : ""}>In Progress</option>
              <option value="Fixed" ${rep.status === "Fixed" ? "selected" : ""}>Fixed</option>
            </select>
          </td>
          <td>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              onclick="deleteReport('${rep.id}')"
            >
              Delete
            </button>
          </td>
        </tr>
      `;
    })
    .join("");
}

window.updateReportStatus = async function (id, newStatus) {
  hideAdminBanner();
  const { error } = await sb
    .from("reports")
    .update({ status: newStatus })
    .eq("id", id);

  if (error) {
    showAdminBanner("Failed to update status: " + error.message, "error");
    await loadAllReports();
    return;
  }

  const target = allReports.find((r) => r.id === id);
  if (target) target.status = newStatus;
  updateStats();
  renderMapMarkers();
  if (adminMapMode === "demo") drawAdminDemoGrid();
  showAdminBanner(`Status updated to "${newStatus}".`, "success");
};

window.deleteReport = async function (id) {
  if (!confirm("Delete this report permanently?")) return;
  hideAdminBanner();

  const { error } = await sb.from("reports").delete().eq("id", id);
  if (error) {
    showAdminBanner("Failed to delete report: " + error.message, "error");
    return;
  }

  allReports = allReports.filter((r) => r.id !== id);
  updateStats();
  renderTable();
  renderMapMarkers();
  if (adminMapMode === "demo") drawAdminDemoGrid();
  showAdminBanner("Report deleted.", "info");
};

window.openPhotoModal = function (url) {
  modalFullPhoto.src = url;
  photoModal.classList.remove("hidden");
};

// ============================================================================
// ADMIN MAP (OSM + DEMO STREET GRID)
// ============================================================================
function initAdminMap() {
  if (adminMap) return;

  adminMap = L.map("adminMap").setView([DEMO_ORIGIN.lat, DEMO_ORIGIN.lng], 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(adminMap);

  adminMarkersLayer = L.layerGroup().addTo(adminMap);
}

function switchAdminMap(mode) {
  adminMapMode = mode;
  if (mode === "osm") {
    btnAdminOsm.classList.add("active");
    btnAdminDemo.classList.remove("active");
    adminMapEl.classList.remove("hidden");
    adminDemoCanvas.classList.add("hidden");
    setTimeout(() => adminMap.invalidateSize(), 100);
  } else {
    btnAdminDemo.classList.add("active");
    btnAdminOsm.classList.remove("active");
    adminMapEl.classList.add("hidden");
    adminDemoCanvas.classList.remove("hidden");
    drawAdminDemoGrid();
  }
}

function renderMapMarkers() {
  if (!adminMarkersLayer) return;
  adminMarkersLayer.clearLayers();

  const bounds = [];
  allReports.forEach((rep) => {
    const color =
      rep.status === "Fixed"
        ? "#16a34a"
        : rep.status === "In Progress"
        ? "#d97706"
        : "#dc2626";

    const marker = L.circleMarker([rep.latitude, rep.longitude], {
      radius: 8,
      fillColor: color,
      color: "#ffffff",
      weight: 2,
      fillOpacity: 0.9,
    });

    marker.bindPopup(
      `<strong>${escapeHtml(rep.fault_type)}</strong> (${escapeHtml(rep.status)})<br/>` +
        `Landmark: ${escapeHtml(rep.landmark || "N/A")}<br/>` +
        `Mobile: ${escapeHtml(rep.mobile_number)}<br/>` +
        `Votes: 👍 ${rep.confirmations || 1}`
    );
    marker.addTo(adminMarkersLayer);
    bounds.push([rep.latitude, rep.longitude]);
  });

  if (bounds.length > 0) {
    adminMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
  }
}

function drawAdminDemoGrid() {
  const ctx = adminDemoCanvas.getContext("2d");
  const w = adminDemoCanvas.width;
  const h = adminDemoCanvas.height;

  ctx.fillStyle = "#eef2f6";
  ctx.fillRect(0, 0, w, h);

  const hStreets = [
    { y: 75, name: "Oak Avenue" },
    { y: 180, name: "Maple Street" },
    { y: 285, name: "Pine Road" },
  ];
  const vStreets = [
    { x: 220, name: "1st Cross" },
    { x: 480, name: "2nd Cross" },
    { x: 740, name: "3rd Cross" },
  ];

  ctx.fillStyle = "#cbd5e1";
  hStreets.forEach((s) => ctx.fillRect(0, s.y - 12, w, 24));
  vStreets.forEach((s) => ctx.fillRect(s.x - 12, 0, 24, h));

  ctx.fillStyle = "#334155";
  ctx.font = "bold 12px sans-serif";
  hStreets.forEach((s) => ctx.fillText(s.name, 14, s.y - 16));
  vStreets.forEach((s) => ctx.fillText(s.name, s.x + 16, 22));

  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((DEMO_ORIGIN.lat * Math.PI) / 180);

  allReports.forEach((rep) => {
    const dx = (rep.longitude - DEMO_ORIGIN.lng) * metersPerDegLng;
    const dy = (rep.latitude - DEMO_ORIGIN.lat) * metersPerDegLat;
    const x = w / 2 + dx / METERS_PER_PIXEL;
    const y = h / 2 - dy / METERS_PER_PIXEL;

    if (x < -10 || x > w + 10 || y < -10 || y > h + 10) return;

    ctx.fillStyle =
      rep.status === "Fixed"
        ? "#16a34a"
        : rep.status === "In Progress"
        ? "#d97706"
        : "#dc2626";
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
  });
}

// ============================================================================
// HELPERS
// ============================================================================
function showAdminBanner(msg, type = "info") {
  adminBanner.textContent = msg;
  adminBanner.className = `banner banner-${type}`;
}

function hideAdminBanner() {
  adminBanner.className = "banner hidden";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
