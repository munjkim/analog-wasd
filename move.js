// ============================================================================
// Analog WASD — vector-sum movement demo
//
// The same four depth values (0..1) feed two players through the SAME formula:
//   - the analog player gets the raw depths  -> 360° direction, variable speed
//   - the digital ghost gets on(d) = d >= ACTUATION ? 1 : 0
//     -> the formula degenerates to 8 directions at full speed by itself
// The only difference between the two trails is the input representation.
//
// With no analog device connected, keydown/keyup drive the depths as 0/1
// (digital fallback) — both players then move identically, which is itself
// the point of the demo.
// ============================================================================

// --- Tunables (bound to the sliders) ----------------------------------------
const cfg = {
  actuation: 0.40, // ghost on/off threshold (Wooting default 1.5mm / 4mm ≈ 0.375)
  deadzone: 0.05,  // |v| below this is a full stop
  gamma: 1.0,      // response curve applied to |v| (>1 eases low-speed control)
  maxSpeed: 400    // px/s at full deflection
};

// --- Input state -------------------------------------------------------------
// HID scancode -> depth slot (subset of the usual scancode map: WASD only).
const SCANCODE_TO_KEY = { 0x1A: 'w', 0x04: 'a', 0x16: 's', 0x07: 'd' };
const CODE_TO_KEY = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd' };
const KEY_TO_CODE = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD' };

const depths = { w: 0, a: 0, s: 0, d: 0 }; // current key depths, 0..1
let analogDevice = null;                   // non-null -> HID owns `depths`

// --- Movement math -----------------------------------------------------------

// The one formula both players share. Takes four depths, returns a velocity
// direction (unit vector) and a speed factor (0..1).
//   vx = D - A, vy = S - W        (screen coords: +y is down)
//   speed = clamp(|v|, 0, 1)^gamma, 0 inside the deadzone
// A full diagonal has |v| = 1.41, so the clamp caps it at straight-key speed.
function resolveVelocity(dw, da, ds, dd) {
  const vx = dd - da;
  const vy = ds - dw;
  const mag = Math.hypot(vx, vy);
  if (mag < cfg.deadzone || mag === 0) {
    return { dirX: 0, dirY: 0, speed: 0, mag: 0 };
  }
  const speed = Math.min(mag, 1) ** cfg.gamma;
  return { dirX: vx / mag, dirY: vy / mag, speed, mag };
}

// What the digital keyboard would report: on/off at the actuation point.
const on = (d) => (d >= cfg.actuation ? 1 : 0);

function analogVelocity() {
  return resolveVelocity(depths.w, depths.a, depths.s, depths.d);
}

function ghostVelocity() {
  return resolveVelocity(on(depths.w), on(depths.a), on(depths.s), on(depths.d));
}

// --- Players & playfield -----------------------------------------------------
const TRAIL_TTL = 4000; // ms a trail point lives; older points are removed
const TRAIL_MAX = 1500; // hard cap per trail (safety)
const PLAYER_R = 9;     // player radius, px

// Playfield visibility toggles (bound to the legend checkboxes).
const show = { analog: true, ghost: true };

function makePlayer() {
  return { x: 0, y: 0, trail: [] };
}
const analogPlayer = makePlayer();
const ghostPlayer = makePlayer();

let fieldCanvas = null, fieldCtx = null;
let fieldW = 0, fieldH = 0; // CSS-pixel size of the field

function resetPlayers() {
  for (const p of [analogPlayer, ghostPlayer]) {
    p.x = fieldW / 2;
    p.y = fieldH / 2;
    p.trail.length = 0;
  }
}

// Size the canvas backing store to the CSS box * devicePixelRatio, and keep
// the players inside the field when it shrinks.
function resizeField() {
  const rect = fieldCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  fieldW = rect.width;
  fieldH = rect.height;
  fieldCanvas.width = Math.round(rect.width * dpr);
  fieldCanvas.height = Math.round(rect.height * dpr);
  fieldCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const p of [analogPlayer, ghostPlayer]) {
    p.x = Math.min(Math.max(p.x, PLAYER_R), fieldW - PLAYER_R);
    p.y = Math.min(Math.max(p.y, PLAYER_R), fieldH - PLAYER_R);
  }
}

function stepPlayer(p, vel, dt, now) {
  // Expire trail points that have outlived their TTL (front of the array is
  // oldest), whether or not the player is moving.
  while (p.trail.length && now - p.trail[0].t > TRAIL_TTL) p.trail.shift();
  if (vel.speed === 0) return;
  p.x += vel.dirX * vel.speed * cfg.maxSpeed * dt;
  p.y += vel.dirY * vel.speed * cfg.maxSpeed * dt;
  p.x = Math.min(Math.max(p.x, PLAYER_R), fieldW - PLAYER_R);
  p.y = Math.min(Math.max(p.y, PLAYER_R), fieldH - PLAYER_R);
  const last = p.trail[p.trail.length - 1];
  if (!last || last.x !== p.x || last.y !== p.y) {
    p.trail.push({ x: p.x, y: p.y, t: now });
    if (p.trail.length > TRAIL_MAX) p.trail.shift();
  }
}

const ANALOG_COLOR = '#0d6efd';
const GHOST_COLOR = '#868e96';

// Trail fades with age: each segment's alpha follows the remaining lifetime of
// its point, so old trail dissolves smoothly before stepPlayer removes it.
function drawTrail(ctx, trail, color, dashed, now) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  if (dashed) ctx.setLineDash([5, 5]);
  for (let i = 1; i < trail.length; i++) {
    const age = now - trail[i].t;
    ctx.globalAlpha = Math.max(0, 1 - age / TRAIL_TTL) * 0.8;
    ctx.beginPath();
    ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
    ctx.lineTo(trail[i].x, trail[i].y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawField(now) {
  fieldCtx.clearRect(0, 0, fieldW, fieldH);

  if (show.ghost) drawTrail(fieldCtx, ghostPlayer.trail, GHOST_COLOR, true, now);
  if (show.analog) drawTrail(fieldCtx, analogPlayer.trail, ANALOG_COLOR, false, now);

  // Ghost: hollow dashed circle.
  if (show.ghost) {
    fieldCtx.save();
    fieldCtx.strokeStyle = GHOST_COLOR;
    fieldCtx.lineWidth = 2;
    fieldCtx.setLineDash([4, 3]);
    fieldCtx.beginPath();
    fieldCtx.arc(ghostPlayer.x, ghostPlayer.y, PLAYER_R, 0, Math.PI * 2);
    fieldCtx.stroke();
    fieldCtx.restore();
  }

  // Analog player: filled circle.
  if (show.analog) {
    fieldCtx.fillStyle = ANALOG_COLOR;
    fieldCtx.beginPath();
    fieldCtx.arc(analogPlayer.x, analogPlayer.y, PLAYER_R, 0, Math.PI * 2);
    fieldCtx.fill();
  }
}

// --- Vector gauge ------------------------------------------------------------
let gaugeCanvas = null, gaugeCtx = null;
let gaugeSize = 0; // CSS-pixel side length

function resizeGauge() {
  const rect = gaugeCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  gaugeSize = rect.width;
  gaugeCanvas.width = Math.round(rect.width * dpr);
  gaugeCanvas.height = Math.round(rect.height * dpr);
  gaugeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// The gauge is drawn as a thumbstick: a knob that deflects from the center by
// the velocity and rests at the center when released. The ghost is a hollow
// dashed ring knob sitting on its 8-way snap position.
function drawGhostKnob(ctx, cx, cy, vel) {
  const x = cx + vel.dirX * vel.speed * (gaugeSize / 2 - 12);
  const y = cy + vel.dirY * vel.speed * (gaugeSize / 2 - 12);
  ctx.save();
  ctx.strokeStyle = GHOST_COLOR;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(x, y, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawAnalogKnob(ctx, cx, cy, vel) {
  const x = cx + vel.dirX * vel.speed * (gaugeSize / 2 - 12);
  const y = cy + vel.dirY * vel.speed * (gaugeSize / 2 - 12);
  ctx.save();
  // Stick shaft from the pivot to the knob.
  if (vel.speed > 0) {
    ctx.strokeStyle = 'rgba(13, 110, 253, 0.35)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  // Flat knob.
  ctx.fillStyle = ANALOG_COLOR;
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGauge(analogVel, ghostVel) {
  const cx = gaugeSize / 2;
  const cy = gaugeSize / 2;
  const R = gaugeSize / 2 - 12;
  const ctx = gaugeCtx;
  ctx.clearRect(0, 0, gaugeSize, gaugeSize);

  // Outer unit circle.
  ctx.strokeStyle = '#ced4da';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Deadzone circle.
  if (cfg.deadzone > 0) {
    ctx.strokeStyle = '#e9ecef';
    ctx.fillStyle = 'rgba(0,0,0,0.04)';
    ctx.beginPath();
    ctx.arc(cx, cy, cfg.deadzone * R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // The ghost's 8 snap positions on the ring.
  ctx.fillStyle = '#ced4da';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.arc(cx + R * Math.cos(a), cy + R * Math.sin(a), 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Knob deflection = speed (what actually drives motion, post-clamp/gamma).
  if (show.ghost) drawGhostKnob(ctx, cx, cy, ghostVel);
  if (show.analog) drawAnalogKnob(ctx, cx, cy, analogVel);
}

// --- Key DOM coloring --------------------------------------------------------
const keyElements = new Map(); // 'w'|'a'|'s'|'d' -> DOM element

// Depth (0..1) -> color (white -> blue), same ramp as the original demo.
function interpolateColor(value) {
  const startColor = { r: 250, g: 250, b: 250 }; // #fafafa
  const endColor = { r: 13, g: 110, b: 253 };    // #0d6efd
  const r = Math.round(startColor.r + (endColor.r - startColor.r) * value);
  const g = Math.round(startColor.g + (endColor.g - startColor.g) * value);
  const b = Math.round(startColor.b + (endColor.b - startColor.b) * value);
  return `rgb(${r}, ${g}, ${b})`;
}

function updateKeyVisuals() {
  for (const [key, el] of keyElements) {
    const depth = depths[key];
    if (depth > 0.01) {
      el.style.backgroundColor = interpolateColor(depth);
      el.style.color = depth > 0.5 ? 'white' : 'black';
      el.setAttribute('data-depth', depth.toFixed(2));
      el.classList.add('analog-active');
      el.classList.toggle('actuated', depth >= cfg.actuation);
    } else {
      el.style.backgroundColor = '';
      el.style.color = '';
      el.removeAttribute('data-depth');
      el.classList.remove('analog-active', 'actuated');
    }
  }
}

// --- Depth chart (Chart.js streaming) ----------------------------------------
let depthChart = null;
const chartDatasets = {}; // 'w'|'a'|'s'|'d' -> dataset
const KEY_COLORS = { w: '#0d6efd', a: '#2a9d8f', s: '#e76f51', d: '#9b5de5' };
const CHART_DURATION = 3000;

// Samples produced outside the chart's own callback (HID reports, fallback
// key edges) are queued here and drained inside onRefresh. Pushing into
// dataset.data straight from event handlers intermittently races the streaming
// plugin's render/prune cycle ("Cannot read properties of undefined (reading
// 'x')" from inside chart.js) — routing every dataset mutation through the
// plugin's sanctioned onRefresh callback removes that whole class of crash.
const pendingSamples = { w: [], a: [], s: [], d: [] };

function queueSample(slot, x, y) {
  pendingSamples[slot].push({ x, y });
}

// onRefresh: drain queued samples, then add the current depth at the refresh
// cadence (100ms) as a continuous baseline (including exact zeros). Clamping x
// to be non-decreasing keeps the data sorted even when a queued edge landed in
// the same millisecond as a previous baseline sample.
function refreshDepthChart() {
  const now = Date.now();
  for (const key of ['w', 'a', 's', 'd']) {
    const data = chartDatasets[key].data;
    let lastX = data.length ? data[data.length - 1].x : -Infinity;
    for (const p of pendingSamples[key]) {
      const x = Math.max(p.x, lastX);
      data.push({ x, y: p.y });
      lastX = x;
    }
    pendingSamples[key].length = 0;
    data.push({ x: Math.max(now, lastX), y: depths[key] });
  }
}

function initializeChart() {
  Chart.register(ChartStreaming);
  const ctx = document.getElementById('depthChart').getContext('2d');
  const datasets = ['w', 'a', 's', 'd'].map(key => {
    const dataset = {
      label: KEY_TO_CODE[key].slice(-1), // 'W' 'A' 'S' 'D'
      data: [],
      borderColor: KEY_COLORS[key],
      backgroundColor: KEY_COLORS[key] + '20',
      pointRadius: 0,
      fill: false,
      // Straight segments: HID-rate samples are dense enough to look smooth,
      // and bezier tension turns near-vertical fallback edges into NaN paths.
      tension: 0
    };
    chartDatasets[key] = dataset;
    return dataset;
  });

  depthChart = new Chart(ctx, {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: 'index' },
      hover: { mode: null },
      plugins: {
        tooltip: { enabled: false },
        legend: { display: true, position: 'top' }
      },
      scales: {
        x: {
          type: 'realtime',
          realtime: {
            duration: CHART_DURATION,
            refresh: 100,
            frameRate: 60,
            delay: 0,
            onRefresh: refreshDepthChart
          },
          title: { display: true, text: 'Time' }
        },
        y: {
          min: 0,
          max: 1,
          ticks: {
            stepSize: 0.2,
            callback: (value) => (value * 100).toFixed(0) + '%'
          },
          title: { display: true, text: 'Depth (0-1)' }
        }
      }
    }
  });
}

// --- HID report-rate meter ---------------------------------------------------
// Rolling estimate: sum only "active" gaps between consecutive reports (long
// gaps are idle pauses, excluded), finalize once a second. Same accounting as
// the original demo, just periodic instead of per text-input session.
const ACTIVE_GAP_MS = 50;
let lastReportT = 0;
let activeTime = 0;
let activeCount = 0;
let samplingRateEl = null;
let rateTimer = null;

function tickRateMeter() {
  if (activeCount >= 10 && activeTime > 0) {
    const hz = (activeCount * 1000) / activeTime;
    samplingRateEl.textContent = `Sampling: ~${Math.round(hz / 10) * 10} Hz`;
  }
  activeTime = 0;
  activeCount = 0;
}

function startRateMeter() {
  lastReportT = 0;
  activeTime = 0;
  activeCount = 0;
  samplingRateEl.hidden = false;
  samplingRateEl.textContent = 'Sampling: press a key';
  rateTimer = setInterval(tickRateMeter, 1000);
}

function stopRateMeter() {
  if (rateTimer) clearInterval(rateTimer);
  rateTimer = null;
  samplingRateEl.hidden = true;
  samplingRateEl.textContent = '';
}

// --- Analog device (WebHID) --------------------------------------------------

// Fires once per HID input report (device native rate). Updates the four
// depth slots and pushes full-rate samples into the chart.
function handleActiveKeys(activeKeys) {
  const now = performance.timeOrigin + performance.now();
  if (lastReportT) {
    const dt = now - lastReportT;
    if (dt > 0 && dt <= ACTIVE_GAP_MS) {
      activeTime += dt;
      activeCount++;
    }
  }
  lastReportT = now;

  const next = { w: 0, a: 0, s: 0, d: 0 };
  for (const key of activeKeys) {
    const slot = SCANCODE_TO_KEY[key.scancode];
    if (slot) next[slot] = key.value;
  }
  for (const slot of ['w', 'a', 's', 'd']) {
    if (next[slot] !== depths[slot] && next[slot] > 0.01) {
      // Full-rate chart sample on change (zeros are covered by onRefresh).
      queueSample(slot, now, next[slot]);
    }
    depths[slot] = next[slot];
  }
}

let connectBtn = null;
let connectionStatus = null;

const FALLBACK_TEXT = 'Not connected — digital fallback (keys read as 0/1)';

function setConnectedUI(device) {
  connectBtn.textContent = 'Disconnect';
  connectionStatus.textContent = `Connected: ${device.getProductName()}`;
  connectionStatus.className = 'connection-status connected';
}

function setDisconnectedUI() {
  connectBtn.textContent = 'Connect';
  connectionStatus.textContent = FALLBACK_TEXT;
  connectionStatus.className = 'connection-status';
}

// Without an analog device the fallback depths are 0/1, so the analog player
// would just shadow the ghost — lock its toggle off until a device connects.
function setAnalogToggle(enabled) {
  const box = document.getElementById('showAnalog');
  box.disabled = !enabled;
  box.checked = enabled;
  show.analog = enabled;
}

function startDevice(device) {
  analogDevice = device;
  for (const slot of ['w', 'a', 's', 'd']) depths[slot] = 0;
  setConnectedUI(device);
  setAnalogToggle(true);
  startRateMeter();
  device.startListening(handleActiveKeys);
}

function teardownDevice() {
  analogDevice = null;
  setDisconnectedUI();
  setAnalogToggle(false);
  stopRateMeter();
  for (const slot of ['w', 'a', 's', 'd']) depths[slot] = 0;
}

async function connectDevice() {
  try {
    const device = await analogsense.requestDevice();
    if (device) startDevice(device);
  } catch (error) {
    console.error('Connection failed:', error);
    alert('Failed to connect to device.');
  }
}

function disconnectDevice() {
  if (analogDevice) analogDevice.forget();
  teardownDevice();
}

function handleDeviceLost(event) {
  if (analogDevice && event.device === analogDevice.dev) {
    teardownDevice();
  }
}

// --- Digital fallback (keydown/keyup as 0/1 depths) --------------------------

// Set a fallback depth and queue an edge pair (old value 1ms before the new
// value) for the chart. The near-vertical jump keeps the plotted line a step
// function; without it the 100ms onRefresh samples get linearly interpolated
// into triangles.
function setFallbackDepth(slot, value) {
  if (depths[slot] === value) return;
  const now = Date.now();
  queueSample(slot, now - 1, depths[slot]);
  queueSample(slot, now, value);
  depths[slot] = value;
}

function initializeFallbackKeyboard() {
  document.addEventListener('keydown', (event) => {
    if (analogDevice || event.repeat) return;
    const slot = CODE_TO_KEY[event.code];
    if (slot) setFallbackDepth(slot, 1);
  });
  document.addEventListener('keyup', (event) => {
    if (analogDevice) return;
    const slot = CODE_TO_KEY[event.code];
    if (slot) setFallbackDepth(slot, 0);
  });
  // Avoid stuck keys when focus leaves the page mid-press.
  window.addEventListener('blur', () => {
    if (analogDevice) return;
    for (const slot of ['w', 'a', 's', 'd']) setFallbackDepth(slot, 0);
  });
}

// --- Tunables UI -------------------------------------------------------------
function initializeTunables() {
  const bind = (id, key, fmt) => {
    const input = document.getElementById(id);
    const label = document.getElementById(id + 'Val');
    input.addEventListener('input', () => {
      cfg[key] = parseFloat(input.value);
      label.textContent = fmt(cfg[key]);
    });
  };
  bind('actuation', 'actuation', v => v.toFixed(2));
  bind('deadzone', 'deadzone', v => v.toFixed(2));
  bind('gamma', 'gamma', v => v.toFixed(1));
  bind('maxSpeed', 'maxSpeed', v => v.toFixed(0));
}

// --- Main loop ---------------------------------------------------------------
let lastFrameT = 0;

function frame(t) {
  const dt = Math.min((t - lastFrameT) / 1000, 0.05); // clamp pauses/tab-switches
  lastFrameT = t;

  const aVel = analogVelocity();
  const gVel = ghostVelocity();
  stepPlayer(analogPlayer, aVel, dt, t);
  stepPlayer(ghostPlayer, gVel, dt, t);

  drawField(t);
  drawGauge(aVel, gVel);
  updateKeyVisuals();

  requestAnimationFrame(frame);
}

// --- Init --------------------------------------------------------------------
window.addEventListener('load', async () => {
  connectBtn = document.getElementById('connectBtn');
  connectionStatus = document.getElementById('connectionStatus');
  samplingRateEl = document.getElementById('samplingRate');

  fieldCanvas = document.getElementById('fieldCanvas');
  fieldCtx = fieldCanvas.getContext('2d');
  gaugeCanvas = document.getElementById('gaugeCanvas');
  gaugeCtx = gaugeCanvas.getContext('2d');

  for (const [code, slot] of Object.entries(CODE_TO_KEY)) {
    keyElements.set(slot, document.querySelector(`.key[data-code="${code}"]`));
  }

  resizeField();
  resizeGauge();
  resetPlayers();
  window.addEventListener('resize', () => {
    resizeField();
    resizeGauge();
  });

  initializeChart();
  initializeFallbackKeyboard();
  initializeTunables();
  setAnalogToggle(false); // page starts disconnected; auto-attach re-enables

  document.getElementById('clearBtn').addEventListener('click', resetPlayers);

  // Legend toggles: hide rendering only — both players keep simulating, so
  // re-enabling one reveals where it drifted to in the meantime.
  for (const [id, key] of [['showAnalog', 'analog'], ['showGhost', 'ghost']]) {
    const box = document.getElementById(id);
    box.addEventListener('change', () => {
      show[key] = box.checked;
    });
  }
  connectBtn.addEventListener('click', () => {
    if (analogDevice) {
      disconnectDevice();
    } else {
      connectDevice();
    }
  });

  requestAnimationFrame((t) => {
    lastFrameT = t;
    requestAnimationFrame(frame);
  });

  if (!('hid' in navigator)) {
    connectBtn.disabled = true;
    connectionStatus.textContent = 'WebHID not supported — digital fallback only.';
    return;
  }

  navigator.hid.addEventListener('disconnect', handleDeviceLost);

  // Auto-attach a previously authorized device, if present.
  try {
    const devices = await analogsense.getDevices();
    if (devices.length > 0) {
      startDevice(devices[0]);
    }
  } catch (error) {
    console.error('Failed to check existing devices:', error);
  }
});
