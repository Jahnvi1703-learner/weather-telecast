/* ---------- Config ---------- */
const DEFAULT_PLACE = { name: "Gwalior", country: "India", lat: 26.2183, lon: 78.1828 };

const OTHER_CITIES = [
  { name: "Delhi", country: "India", lat: 28.6139, lon: 77.209 },
  { name: "Mumbai", country: "India", lat: 19.076, lon: 72.8777 },
  { name: "Bhopal", country: "India", lat: 23.2599, lon: 77.4126 },
  { name: "Kolkata", country: "India", lat: 22.5726, lon: 88.3639 },
  { name: "London", country: "UK", lat: 51.5072, lon: -0.1276 },
  { name: "New York", country: "US", lat: 40.7128, lon: -74.006 },
  { name: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
  { name: "Dubai", country: "UAE", lat: 25.2048, lon: 55.2708 },
  { name: "Sydney", country: "Australia", lat: -33.8688, lon: 151.2093 }
];

// Open-Meteo: free, no API key
const WX_URL = "https://api.open-meteo.com/v1/forecast";
const AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";

/* ---------- Helpers ---------- */
const $ = (s) => document.querySelector(s);
const WMO = {
  0: ["Clear sky", "☀️", "🌙"], 1: ["Mostly clear", "🌤️", "🌙"], 2: ["Partly cloudy", "⛅", "☁️"], 3: ["Overcast", "☁️", "☁️"],
  45: ["Fog", "🌫️", "🌫️"], 48: ["Fog", "🌫️", "🌫️"], 51: ["Light drizzle", "🌦️", "🌧️"], 53: ["Drizzle", "🌦️", "🌧️"], 55: ["Drizzle", "🌧️", "🌧️"],
  61: ["Light rain", "🌦️", "🌧️"], 63: ["Rain", "🌧️", "🌧️"], 65: ["Heavy rain", "🌧️", "🌧️"], 71: ["Light snow", "🌨️", "🌨️"],
  73: ["Snow", "🌨️", "🌨️"], 75: ["Heavy snow", "❄️", "❄️"], 80: ["Showers", "🌦️", "🌧️"], 81: ["Showers", "🌧️", "🌧️"],
  82: ["Heavy showers", "⛈️", "⛈️"], 95: ["Thunderstorm", "⛈️", "⛈️"], 96: ["Thunderstorm", "⛈️", "⛈️"], 99: ["Thunderstorm", "⛈️", "⛈️"]
};
const wmo = (code, day = true) => { const w = WMO[code] || ["—", "🌡️", "🌡️"]; return { label: w[0], icon: day ? w[1] : w[2] }; };
const compass = (d) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(d / 45) % 8];
const hourOf = (iso) => parseInt(iso.slice(11, 13), 10);
const fmtHM = (iso) => { let h = hourOf(iso); const m = iso.slice(14, 16); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${m} ${ap}`; };
const fmtH = (h) => `${h % 12 || 12}${h >= 12 ? "PM" : "AM"}`;
const weekday = (dateStr) => new Date(dateStr + "T12:00").toLocaleDateString("en-US", { weekday: "short" });
const weekdayLong = (dateStr) => new Date(dateStr + "T12:00").toLocaleDateString("en-US", { weekday: "long" });
const isDayHour = (h) => h >= 6 && h < 19;

/* ---------- State ---------- */
const state = { place: DEFAULT_PLACE, wx: null, aq: null, tab: "week", mode: "forecast" };
let map, markers = [], tileLayer, cityData = [];

/* ---------- Fetching ---------- */
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Request failed: " + r.status);
  return r.json();
}

async function loadPlace(place) {
  state.place = place;
  $("#locName").textContent = `${place.name}${place.country ? ", " + place.country : ""}`;
  $("#cards").innerHTML = '<p class="empty">Loading forecast…</p>';
  const q = `latitude=${place.lat}&longitude=${place.lon}&timezone=auto`;
  try {
    const [wx, aq] = await Promise.all([
      getJSON(`${WX_URL}?${q}&forecast_days=7`
        + `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure,is_day`
        + `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure,precipitation_probability`
        + `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max`),
      getJSON(`${AQ_URL}?${q}&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,sulphur_dioxide`).catch(() => null)
    ]);
    state.wx = wx; state.aq = aq;
    render();
    if (map) { map.flyTo([place.lat, place.lon], Math.max(map.getZoom(), 4), { duration: 0.8 }); drawMarkers(); }
  } catch (e) {
    $("#cards").innerHTML = `<p class="empty">Couldn't load the forecast. Check your connection and <button id="retry" style="color:var(--accent)">try again</button>.</p>`;
    $("#retry").onclick = () => loadPlace(place);
  }
}

async function loadCities() {
  const all = [state.place, ...OTHER_CITIES];
  const lats = all.map((c) => c.lat).join(","), lons = all.map((c) => c.lon).join(",");
  try {
    const res = await getJSON(`${WX_URL}?latitude=${lats}&longitude=${lons}&current=temperature_2m,weather_code,is_day&timezone=auto`);
    const arr = Array.isArray(res) ? res : [res];
    cityData = all.map((c, i) => ({ ...c, temp: arr[i].current.temperature_2m, code: arr[i].current.weather_code, day: arr[i].current.is_day }));
    renderCities(); drawMarkers();
  } catch (e) { $("#cityList").innerHTML = '<p class="empty">Cities unavailable.</p>'; }
}

/* ---------- Rendering: forecast cards ---------- */
function slotsFor(tab) {
  const nowIdx = Math.min(hourOf(state.wx.current.time), 23);
  if (tab === "week") return null;
  if (tab === "today") { const s = []; for (let h = nowIdx; h < 24 && s.length < 7; h += 3) s.push(h); return s; }
  return [6, 9, 12, 15, 18, 21];
}

function detailBlock(k, dayIdx, isNow) {
  const w = state.wx, h = w.hourly, c = w.current;
  const src = isNow
    ? { temp: c.temperature_2m, feel: c.apparent_temperature, hum: c.relative_humidity_2m, wind: c.wind_speed_10m, dir: c.wind_direction_10m, press: c.surface_pressure, code: c.weather_code, day: !!c.is_day }
    : { temp: h.temperature_2m[k], feel: h.apparent_temperature[k], hum: h.relative_humidity_2m[k], wind: h.wind_speed_10m[k], dir: h.wind_direction_10m[k], press: h.surface_pressure[k], code: h.weather_code[k], day: isDayHour(k % 24) };
  const t = w.daily.time[dayIdx];
  return `<div class="card big">
      <div class="top"><span>${isNow && dayIdx === 0 ? "Now" : weekdayLong(t)}</span><span>${isNow ? fmtHM(c.time) : fmtH(k % 24)}</span></div>
      <div class="mid"><span class="tmp" style="font-family:var(--display)">${Math.round(src.temp)}°</span><span class="ico" title="${wmo(src.code).label}">${wmo(src.code, src.day).icon}</span></div>
      <div class="det">
        <span>Real feel: ${Math.round(src.feel)}°</span><span>Sunrise: ${fmtHM(w.daily.sunrise[dayIdx])}</span>
        <span>Wind: ${compass(src.dir)}, ${Math.round(src.wind)} km/h</span><span>Sunset: ${fmtHM(w.daily.sunset[dayIdx])}</span>
        <span>Pressure: ${Math.round(src.press)} hPa</span><span>Humidity: ${src.hum}%</span>
      </div>
    </div>`;
}

const smallCard = (label, icon, temp, sub = "") =>
  `<div class="card"><div class="lbl">${label}</div><div class="ico">${icon}</div><div><div class="tmp">${temp}°</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div></div>`;

function renderCards() {
  const w = state.wx, box = $("#cards");
  if (!w) return;

  if (state.mode === "aq") { renderAQ(box); return; }

  let html = "";
  if (state.tab === "week") {
    html += detailBlock(0, 0, true);
    for (let i = 1; i < w.daily.time.length; i++) {
      const d = wmo(w.daily.weather_code[i]);
      html += smallCard(weekday(w.daily.time[i]), d.icon, Math.round(w.daily.temperature_2m_max[i]), `Low ${Math.round(w.daily.temperature_2m_min[i])}°`);
    }
  } else {
    const di = state.tab === "today" ? 0 : 1;
    const slots = slotsFor(state.tab);
    slots.forEach((hr, i) => {
      const k = di * 24 + hr;
      if (i === 0) html += detailBlock(k, di, di === 0);
      else html += smallCard(fmtH(hr), wmo(w.hourly.weather_code[k], isDayHour(hr)).icon, Math.round(w.hourly.temperature_2m[k]), wmo(w.hourly.weather_code[k]).label);
    });
  }
  box.innerHTML = html;
}

function aqiInfo(v) {
  if (v == null) return "No data";
  return v <= 50 ? "Good" : v <= 100 ? "Moderate" : v <= 150 ? "Unhealthy for sensitive groups" : v <= 200 ? "Unhealthy" : v <= 300 ? "Very unhealthy" : "Hazardous";
}
function renderAQ(box) {
  const c = state.aq && state.aq.current;
  if (!c) { box.innerHTML = '<p class="empty">Air-quality data isn\'t available for this location.</p>'; return; }
  const t = (label, v, unit) => `<div class="tile"><span>${label}</span><b>${v == null ? "—" : Math.round(v * 10) / 10}</b><span>${unit}</span></div>`;
  box.innerHTML = `<div class="tiles">
    <div class="tile hero"><span>US AQI</span><b>${c.us_aqi ?? "—"}</b><span>${aqiInfo(c.us_aqi)}</span></div>
    ${t("PM2.5", c.pm2_5, "µg/m³")}${t("PM10", c.pm10, "µg/m³")}${t("Nitrogen dioxide", c.nitrogen_dioxide, "µg/m³")}
    ${t("Ozone", c.ozone, "µg/m³")}${t("Sulphur dioxide", c.sulphur_dioxide, "µg/m³")}${t("Carbon monoxide", c.carbon_monoxide, "µg/m³")}
  </div>`;
}

/* ---------- Rain chart ---------- */
function renderChart() {
  const w = state.wx; if (!w) return;
  let pts = [];
  if (state.tab === "week") {
    pts = w.daily.time.slice(0, 7).map((t, i) => ({ l: weekday(t), v: w.daily.precipitation_probability_max[i] || 0 }));
  } else {
    const di = state.tab === "today" ? 0 : 1;
    const hrs = state.tab === "today" ? (() => { const a = []; for (let h = hourOf(w.current.time); h < 24 && a.length < 6; h += 2) a.push(h); return a; })() : [6, 8, 10, 12, 14, 16, 18, 20];
    pts = hrs.map((h) => ({ l: fmtH(h), v: w.hourly.precipitation_probability[di * 24 + h] || 0 }));
  }
  $("#chart").innerHTML = pts.map((p) => `<div class="bar" title="${p.v}% chance of rain"><b>${p.v}%</b><i style="height:${Math.max(p.v, 3) * 0.78}%"></i><em>${p.l}</em></div>`).join("");
}

/* ---------- Cities + map ---------- */
function renderCities() {
  $("#cityList").innerHTML = cityData.slice(1).map((c, i) => `
    <button class="city" data-i="${i + 1}">
      <div><small>${c.country}</small><b>${c.name}</b><span>${wmo(c.code, c.day).label}</span></div>
      <div class="r"><i>${wmo(c.code, c.day).icon}</i><strong>${Math.round(c.temp)}°</strong></div>
    </button>`).join("");
}

function initMap() {
  map = L.map("map", { zoomControl: true, worldCopyJump: true }).setView([state.place.lat, state.place.lon], 4);
  setTiles();
}
function setTiles() {
  if (tileLayer) map.removeLayer(tileLayer);
  const style = document.documentElement.dataset.theme === "light" ? "light_all" : "dark_all";
  tileLayer = L.tileLayer(`https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png`, { maxZoom: 10, attribution: "" }).addTo(map);
}
function drawMarkers() {
  if (!map || !cityData.length) return;
  markers.forEach((m) => map.removeLayer(m)); markers = [];
  cityData.forEach((c, i) => {
    const icon = L.divIcon({ className: "", html: `<div class="pin ${i === 0 ? "cur" : ""}">${wmo(c.code, c.day).icon}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] });
    const m = L.marker([c.lat, c.lon], { icon }).addTo(map).bindTooltip(`${c.name} ${Math.round(c.temp)}°`, { direction: "top", offset: [0, -14] });
    m.on("click", () => { if (i > 0) loadPlace(c); });
    markers.push(m);
  });
}

/* ---------- Search ---------- */
let searchTimer;
const input = $("#searchInput"), list = $("#suggest");
input.addEventListener("input", () => {
  clearTimeout(searchTimer);
  const q = input.value.trim();
  if (q.length < 2) { list.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    try {
      const r = await getJSON(`${GEO_URL}?name=${encodeURIComponent(q)}&count=5&language=en`);
      const res = r.results || [];
      list.innerHTML = res.length
        ? res.map((p, i) => `<li tabindex="0" data-i="${i}">${p.name}<small>${[p.admin1, p.country].filter(Boolean).join(", ")}</small></li>`).join("")
        : '<li>No matching city</li>';
      list.hidden = false;
      list.onclick = list.onkeydown = (e) => {
        if (e.type === "keydown" && e.key !== "Enter") return;
        const li = e.target.closest("li[data-i]"); if (!li) return;
        const p = res[li.dataset.i];
        list.hidden = true; input.value = "";
        loadPlace({ name: p.name, country: p.country || "", lat: p.latitude, lon: p.longitude }).then(loadCities);
      };
    } catch (e) { list.hidden = true; }
  }, 300);
});
document.addEventListener("click", (e) => { if (!e.target.closest(".search")) list.hidden = true; });

/* ---------- Events ---------- */
function render() { renderCards(); renderChart(); }

$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]"); if (!b) return;
  state.tab = b.dataset.tab; state.mode = "forecast";
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll("#modes button").forEach((x) => x.classList.toggle("on", x.dataset.mode === "forecast"));
  render();
});
$("#modes").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]"); if (!b) return;
  state.mode = b.dataset.mode;
  document.querySelectorAll("#modes button").forEach((x) => x.classList.toggle("on", x === b));
  renderCards();
});
$("#cityList").addEventListener("click", (e) => {
  const b = e.target.closest(".city"); if (!b) return;
  loadPlace(cityData[b.dataset.i]);
});

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $("#lightBtn").classList.toggle("on", t === "light");
  $("#darkBtn").classList.toggle("on", t === "dark");
  try { localStorage.setItem("theme", t); } catch (e) {}
  if (map) setTiles();
}
$("#lightBtn").onclick = () => setTheme("light");
$("#darkBtn").onclick = () => setTheme("dark");

/* ---------- Start ---------- */
(function init() {
  let saved = "dark"; try { saved = localStorage.getItem("theme") || "dark"; } catch (e) {}
  document.documentElement.dataset.theme = saved;
  $("#lightBtn").classList.toggle("on", saved === "light");
  $("#darkBtn").classList.toggle("on", saved === "dark");
  initMap();
  loadPlace(DEFAULT_PLACE).then(loadCities);
  setInterval(() => loadPlace(state.place).then(loadCities), 15 * 60 * 1000); // refresh every 15 min
})();
