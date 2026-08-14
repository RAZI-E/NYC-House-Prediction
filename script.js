(() => {
  "use strict";

  /* ---------------------------------------------------------
     Config
  --------------------------------------------------------- */
  const CLASS_COLORS = {
    "Entire home/apt": "#5ee7ff",
    "Private room": "#ffb454",
    "Shared room": "#ff6b8b",
  };
  const DEFAULT_COLOR = "#8b96ad";
  const API_BASE_URL = "https://nyc-house-prediction.onrender.com";

  // Rough bounding box for the NYC Airbnb dataset — used only to place
  // the dot on the schematic minimap, not for anything sent to the API.
  const NYC_BOUNDS = { minLat: 40.49, maxLat: 40.92, minLon: -74.26, maxLon: -73.68 };

  /* ---------------------------------------------------------
     Elements
  --------------------------------------------------------- */
  const form = document.getElementById("predictForm");
  const scanBtn = document.getElementById("scanBtn");
  const formError = document.getElementById("formError");

  const statusDot = document.getElementById("statusDot");
  const statusLabel = document.getElementById("statusLabel");

  const latInput = document.getElementById("latitude");
  const lonInput = document.getElementById("longitude");
  const minimapDot = document.getElementById("minimapDot");

  const availabilityInput = document.getElementById("availability_365");
  const availabilityValue = document.getElementById("availabilityValue");

  const skylineSvg = document.getElementById("skylineSvg");
  const scanline = document.getElementById("scanline");
  const skylineCaption = document.getElementById("skylineCaption");

  const resultEmpty = document.getElementById("resultEmpty");
  const resultFull = document.getElementById("resultFull");
  const resultBadge = document.getElementById("resultBadge");
  const resultValue = document.getElementById("resultValue");
  const meters = document.getElementById("meters");

  const rawToggle = document.getElementById("rawToggle");
  const rawJson = document.getElementById("rawJson");

  const apiBaseInput = document.getElementById("apiBase");

  /* ---------------------------------------------------------
     Skyline: build a small random-ish city block once
  --------------------------------------------------------- */
  function buildSkyline() {
    const buildingCount = 11;
    const width = 400, height = 160;
    const gap = 4;
    const bWidth = (width - gap * (buildingCount - 1)) / buildingCount;
    let svg = "";
    const windowRefs = [];

    for (let i = 0; i < buildingCount; i++) {
      const bHeight = 55 + Math.abs(Math.sin(i * 1.7)) * 85 + (i % 3) * 6;
      const x = i * (bWidth + gap);
      const y = height - bHeight;
      svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bWidth.toFixed(1)}" height="${bHeight.toFixed(1)}" />`;

      const cols = Math.max(1, Math.floor(bWidth / 9));
      const rows = Math.max(2, Math.floor(bHeight / 12));
      const wW = (bWidth - 6) / cols;
      const wH = (bHeight - 8) / rows;

      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const wx = x + 3 + c * wW;
          const wy = y + 5 + r * wH;
          const id = `w-${i}-${c}-${r}`;
          svg += `<rect class="window" id="${id}" x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="${(wW * 0.6).toFixed(1)}" height="${(wH * 0.55).toFixed(1)}" />`;
          windowRefs.push(id);
        }
      }
    }
    skylineSvg.innerHTML = svg;
    return windowRefs;
  }

  const windowIds = buildSkyline();
  let flickerTimer = null;

  function randomFlicker() {
    // gently light a few random windows to feel alive, even when idle
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const id = windowIds[Math.floor(Math.random() * windowIds.length)];
      const el = document.getElementById(id);
      if (!el) continue;
      el.classList.add("lit");
      const life = 400 + Math.random() * 900;
      setTimeout(() => el.classList.remove("lit"), life);
    }
  }

  function startFlicker() {
    stopFlicker();
    flickerTimer = setInterval(randomFlicker, 550);
  }
  function stopFlicker() {
    if (flickerTimer) clearInterval(flickerTimer);
    flickerTimer = null;
  }
  startFlicker();

  function litWindowsBurst(color, count = 26) {
    windowIds
      .slice()
      .sort(() => Math.random() - 0.5)
      .slice(0, count)
      .forEach((id, idx) => {
        const el = document.getElementById(id);
        if (!el) return;
        setTimeout(() => {
          el.style.fill = color;
          el.classList.add("lit");
          setTimeout(() => {
            el.classList.remove("lit");
            el.style.fill = "";
          }, 1400);
        }, idx * 18);
      });
  }

  /* ---------------------------------------------------------
     Minimap dot
  --------------------------------------------------------- */
  function updateMinimap() {
    const lat = parseFloat(latInput.value);
    const lon = parseFloat(lonInput.value);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return;

    const xPct = clamp01((lon - NYC_BOUNDS.minLon) / (NYC_BOUNDS.maxLon - NYC_BOUNDS.minLon)) * 100;
    const yPct = (1 - clamp01((lat - NYC_BOUNDS.minLat) / (NYC_BOUNDS.maxLat - NYC_BOUNDS.minLat))) * 100;

    minimapDot.style.left = `${xPct}%`;
    minimapDot.style.top = `${yPct}%`;
  }
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }

  latInput.addEventListener("input", updateMinimap);
  lonInput.addEventListener("input", updateMinimap);
  updateMinimap();

  /* ---------------------------------------------------------
     Availability slider readout
  --------------------------------------------------------- */
  availabilityInput.addEventListener("input", () => {
    availabilityValue.textContent = availabilityInput.value;
  });

  /* ---------------------------------------------------------
     Status pill
  --------------------------------------------------------- */
  function setStatus(mode, label) {
    statusDot.className = "status-dot" + (mode ? ` ${mode}` : "");
    statusLabel.textContent = label;
  }

  /* ---------------------------------------------------------
     Raw JSON toggle
  --------------------------------------------------------- */
  rawToggle.addEventListener("click", () => {
    const expanded = rawToggle.getAttribute("aria-expanded") === "true";
    rawToggle.setAttribute("aria-expanded", String(!expanded));
    rawJson.hidden = expanded;
  });

  /* ---------------------------------------------------------
     Number counting animation
  --------------------------------------------------------- */
  function animateCount(el, toValue, duration = 700) {
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = `${Math.round(toValue * eased)}%`;
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------
     Build the request payload from form fields
  --------------------------------------------------------- */
  function collectPayload() {
    return {
      latitude: parseFloat(document.getElementById("latitude").value),
      longitude: parseFloat(document.getElementById("longitude").value),
      price: parseFloat(document.getElementById("price").value),
      minimum_nights: parseInt(document.getElementById("minimum_nights").value, 10),
      number_of_reviews: parseInt(document.getElementById("number_of_reviews").value, 10),
      reviews_per_month: parseFloat(document.getElementById("reviews_per_month").value),
      calculated_host_listings_count: parseInt(document.getElementById("calculated_host_listings_count").value, 10),
      availability_365: parseInt(document.getElementById("availability_365").value, 10),
      neighbourhood_group: document.getElementById("neighbourhood_group").value,
      neighbourhood: document.getElementById("neighbourhood").value.trim(),
    };
  }

  function validatePayload(p) {
    for (const [key, val] of Object.entries(p)) {
      if (val === "" || val === null || (typeof val === "number" && Number.isNaN(val))) {
        return `Missing or invalid value for "${key.replaceAll("_", " ")}".`;
      }
    }
    return null;
  }

  /* ---------------------------------------------------------
     Render results
  --------------------------------------------------------- */
  function renderResult(data) {
    const predicted = data.predicted_room_type || data.Predict_room_type || "Unknown";
    const probsRaw = data.probabilities || data.Probability;

    let probsObj = {};
    if (Array.isArray(probsRaw)) {
      const order = Object.keys(CLASS_COLORS);
      probsRaw.forEach((p, i) => { if (order[i]) probsObj[order[i]] = p; });
    } else if (probsRaw && typeof probsRaw === "object") {
      probsObj = probsRaw;
    }

    const color = CLASS_COLORS[predicted] || DEFAULT_COLOR;

    resultEmpty.hidden = true;
    resultFull.hidden = false;
    resultValue.textContent = predicted;
    resultValue.style.color = color;
    resultBadge.style.boxShadow = `0 0 0 1px ${color}33, 0 0 32px -12px ${color}88`;

    meters.innerHTML = "";
    Object.entries(probsObj)
      .sort((a, b) => b[1] - a[1])
      .forEach(([label, value]) => {
        const pct = Math.max(0, Math.min(100, value <= 1 ? value * 100 : value));
        const c = CLASS_COLORS[label] || DEFAULT_COLOR;

        const wrap = document.createElement("div");
        wrap.className = "meter";
        wrap.innerHTML = `
          <div class="meter-top">
            <span>${label}</span>
            <span class="meter-value" style="color:${c}">${Math.round(pct)}%</span>
          </div>
          <div class="meter-track">
            <div class="meter-fill" style="background:${c};box-shadow:0 0 10px ${c}55;"></div>
          </div>
        `;
        meters.appendChild(wrap);

        const valueEl = wrap.querySelector(".meter-value");
        const fillEl = wrap.querySelector(".meter-fill");
        requestAnimationFrame(() => { fillEl.style.width = `${pct}%`; });
        animateCount(valueEl, pct);
      });

    rawJson.textContent = JSON.stringify(data, null, 2);
    rawToggle.setAttribute("aria-expanded", "false");
    rawJson.hidden = true;

    litWindowsBurst(color);
    skylineCaption.textContent = predicted.toLowerCase();
  }

  /* ---------------------------------------------------------
     Submit handler
  --------------------------------------------------------- */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    formError.textContent = "";

    if (!form.reportValidity()) return;

    const payload = collectPayload();
    const validationError = validatePayload(payload);
    if (validationError) {
      formError.textContent = validationError;
      return;
    }

    const base = (apiBaseInput.value || "").trim().replace(/\/+$/, "") || API_BASE_URL;
    const url = `${base}/predict`;

    scanBtn.disabled = true;
    scanBtn.classList.add("scanning");
    scanline.classList.add("active");
    skylineCaption.textContent = "scanning…";
    setStatus("live", "scanning");

    const minScanTime = new Promise((res) => setTimeout(res, 900));

    try {
      const [response] = await Promise.all([
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
        minScanTime,
      ]);

      if (!response.ok) {
        let detail = `Request failed with status ${response.status}.`;
        try {
          const errBody = await response.json();
          if (errBody.detail) detail = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
        } catch (_) { /* ignore parse failure */ }
        throw new Error(detail);
      }

      const data = await response.json();
      renderResult(data);
      setStatus("ok", "scan complete");
    } catch (err) {
      formError.textContent = err.message || "Could not reach the prediction API.";
      setStatus("err", "scan failed");
      skylineCaption.textContent = "scan failed";
    } finally {
      scanBtn.disabled = false;
      scanBtn.classList.remove("scanning");
      scanline.classList.remove("active");
    }
  });
})();
