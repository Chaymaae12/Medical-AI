/* =========================================================
   Medical IA — Frontend Logic (real backend only)
   ========================================================= */

const STATE = {
  backendUrl: localStorage.getItem('backendUrl') || window.location.origin,
  sessionId: localStorage.getItem('sessionId') || ('sess_' + Math.random().toString(36).slice(2, 12)),
  lang: localStorage.getItem('lang') || 'en',
  history: JSON.parse(localStorage.getItem('history') || '[]'),
  pendingImage: null,
  alerts: 0,
  hospitals: [],
};
localStorage.setItem('sessionId', STATE.sessionId);

/* ---------- Utils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function notify(msg, type = 'info') {
  const box = $('#notifications'); if (!box) return;
  const el = document.createElement('div');
  el.className = `notif ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function isArabic(text) { return /[\u0600-\u06FF]/.test(text || ''); }

function severityBadge(sev) {
  const s = (sev || '').toLowerCase();
  const map = {
    faible: 'Low', low: 'Low',
    moyen: 'Moderate', moderate: 'Moderate', medium: 'Moderate',
    'élevé': 'High', eleve: 'High', high: 'High',
    critique: 'Critical', critical: 'Critical',
  };
  const cls = { low: 'faible', moderate: 'moyen', high: 'eleve', critical: 'critique' };
  const label = map[s];
  if (!label) return '';
  return `<span class="badge ${cls[label.toLowerCase()] || ''}">Severity: ${label}</span>`;
}

function phoneOrNA(phone) {
  if (!phone || String(phone).trim() === '' || /^n\/a$/i.test(phone)) {
    return `<span class="phone-na">Phone number unavailable</span>`;
  }
  return phone;
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString('en-US');
}

/* ---------- Particles background ---------- */
(function particles() {
  const c = document.getElementById('particles');
  if (!c) return;
  const ctx = c.getContext('2d');
  let w, h, pts = [];
  function resize() {
    w = c.width = window.innerWidth;
    h = c.height = window.innerHeight;
    const n = Math.min(70, Math.floor(w * h / 22000));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35,
      r: Math.random() * 1.6 + .6
    }));
  }
  function step() {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
      ctx.fillStyle = 'rgba(176,0,32,0.35)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      for (let j = i + 1; j < pts.length; j++) {
        const q = pts[j];
        const dx = p.x - q.x, dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 14000) {
          ctx.strokeStyle = `rgba(176,0,32,${0.10 * (1 - d2 / 14000)})`;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
      }
    }
    requestAnimationFrame(step);
  }
  window.addEventListener('resize', resize);
  resize(); step();
})();

/* ---------- Routing ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-launch]');
  if (!t) return;
  const target = t.dataset.launch;
  if (target === 'home') {
    window.location.href = './index.html';
  } else {
    window.location.href = `./app.html?page=${target}`;
  }
});

// Auto-navigate to correct page on app.html load
const urlParams = new URLSearchParams(window.location.search);
const currentPage = urlParams.get('page');
if (currentPage && document.getElementById('app')) {
  setTimeout(() => goto(currentPage), 50);
}

/* Animated counters on landing */
function animateCounters() {
  if (!document.getElementById('landing')) return;
  $$('.landing-stats strong[data-count]').forEach(el => {
    const target = +el.dataset.count;
    let cur = 0;
    const step = Math.max(1, target / 40);
    const t = setInterval(() => {
      cur += step;
      if (cur >= target) { cur = target; clearInterval(t); }
      el.textContent = Math.round(cur);
    }, 24);
  });
}
if (document.getElementById('landing')) {
  setTimeout(animateCounters, 400);
}

/* ---------- App Navigation ---------- */
$$('.nav-item').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.page) goto(b.dataset.page);
}));
$$('[data-goto]').forEach(b => b.addEventListener('click', () => goto(b.dataset.goto)));

function goto(name) {
  if (!document.getElementById('app')) return;

  // Update URL if we are in app.html
  const url = new URL(window.location);
  url.searchParams.set('page', name);
  window.history.pushState({}, '', url);

  $$('.nav-item').forEach(n => {
    if (n.dataset.page) {
      n.classList.toggle('active', n.dataset.page === name);
    }
  });
  $$('.page').forEach(p => p.classList.toggle('active', p.dataset.page === name));
  if (name === 'hospitals') setTimeout(() => { initMap(); if (map) map.invalidateSize(); }, 150);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- Backend helpers ---------- */
function apiUrl(path) { return (STATE.backendUrl || '').replace(/\/+$/, '') + path; }

async function callAgent({ message, image_data = null }) {
  const token = localStorage.getItem('access_token');
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  
  const res = await fetch(apiUrl('/agent'), {
    method: 'POST', headers: headers,
    body: JSON.stringify({ message, session_id: STATE.sessionId, image_data }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function tryFetch(path, opts = {}) {
  const token = localStorage.getItem('access_token');
  if (token) {
    opts.headers = opts.headers || {};
    opts.headers['Authorization'] = `Bearer ${token}`;
  }
  try {
    const res = await fetch(apiUrl(path), opts);
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

/* ---------- Backend status ---------- */
async function pingBackend() {
  const dot = $('#status-dot'), label = $('#status-label'), sub = $('#status-sub');
  if (!STATE.backendUrl) {
    dot.className = 'status-dot';
    label.textContent = 'Backend not configured';
    sub.textContent = 'Set the URL in Settings';
    $('#stat-backend').textContent = 'Not configured';
    $('#stat-backend-sub').textContent = '—';
    $('#ecg-badge').textContent = 'Inactive';
    $('#ecg-badge').className = 'badge';
    return false;
  }
  const t0 = performance.now();
  const ok = await tryFetch('/health') || await tryFetch('/');
  const dt = Math.round(performance.now() - t0);
  if (ok !== null) {
    dot.className = 'status-dot online';
    label.textContent = 'Backend online';
    sub.textContent = `Connected (${dt} ms)`;
    $('#stat-backend').textContent = 'Online';
    $('#stat-backend-sub').textContent = `Latency ${dt} ms`;
    $('#stat-backend-sub').className = 'trend up';
    $('#ecg-badge').textContent = 'Active';
    $('#ecg-badge').className = 'badge ok';
    return true;
  } else {
    dot.className = 'status-dot offline';
    label.textContent = 'Backend unreachable';
    sub.textContent = STATE.backendUrl;
    $('#stat-backend').textContent = 'Offline';
    $('#stat-backend-sub').textContent = 'Connection failed';
    $('#stat-backend-sub').className = 'trend down';
    $('#ecg-badge').textContent = 'Offline';
    $('#ecg-badge').className = 'badge';
    return false;
  }
}

/* ---------- Dashboard stats ---------- */
async function loadStats() {
  const stats = STATE.backendUrl ? await tryFetch('/stats') : null;
  if (stats && typeof stats === 'object') {
    if ('conversations' in stats) $('#stat-convos').textContent = stats.conversations;
    if ('hospitals' in stats) $('#stat-hospitals').textContent = stats.hospitals;
    if ('alerts' in stats) $('#stat-alerts').textContent = stats.alerts;
  } else {
    $('#stat-convos').textContent = STATE.history.length || 0;
    $('#stat-convos-sub').textContent = 'Local session';
    $('#stat-hospitals').textContent = STATE.hospitals.length || '—';
  }
  renderRecentConvos();
}

function renderRecentConvos() {
  const ul = $('#recent-convos'); if (!ul) return;
  ul.innerHTML = '';
  if (!STATE.history.length) {
    ul.innerHTML = '<li class="empty">No conversations recorded.</li>';
    return;
  }
  STATE.history.slice(0, 5).forEach(h => {
    const li = document.createElement('li');
    const sev = (h.sev || '').toLowerCase();
    const dotCls = ['critique','critical','élevé','eleve','high'].includes(sev) ? 'red'
                 : ['moyen','moderate','medium'].includes(sev) ? 'yellow'
                 : ['faible','low'].includes(sev) ? 'green' : '';
    li.innerHTML = `<span class="dot ${dotCls}"></span> ${escapeHtml(h.q || '(image)')} <small>${timeAgo(h.ts)}</small>`;
    ul.appendChild(li);
  });
}

if (document.getElementById('app')) {
/* ---------- Chat ---------- */
const chatMessages = $('#chat-messages');
function addMessage(html, who = 'bot', { rtl = false, image = null } = {}) {
  const el = document.createElement('div');
  el.className = `msg ${who}${rtl ? ' rtl' : ''}`;
  el.innerHTML = html;
  if (image) { const im = document.createElement('img'); im.src = image; el.appendChild(im); }
  chatMessages.appendChild(el);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return el;
}
addMessage(`Hello. I am Medical IA, your AI medical assistant. Describe your symptoms or attach an image.`, 'bot');

$('#chat-image').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    STATE.pendingImage = reader.result;
    $('#image-preview').src = reader.result;
    $('#image-preview-bar').style.display = 'flex';
  };
  reader.readAsDataURL(f);
});
$('#remove-image').addEventListener('click', () => {
  STATE.pendingImage = null; $('#chat-image').value = ''; 
  $('#image-preview-bar').style.display = 'none';
});

$('#chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('#chat-text');
  const text = input.value.trim();
  if (!text && !STATE.pendingImage) return;
  const img = STATE.pendingImage;
  addMessage(escapeHtml(text) || '<i>Image sent</i>', 'user', { image: img });
  input.value = ''; STATE.pendingImage = null; 
  $('#image-preview-bar').style.display = 'none'; 
  $('#chat-image').value = '';

  const typing = addMessage(`<div class="typing"><span></span><span></span><span></span></div>`, 'bot');

  try {
    const data = await callAgent({ message: text, image_data: img ? img.split(',')[1] : null });
    typing.remove();
    const rtl = isArabic(data.response);
    const md = window.marked ? marked.parse(data.response || '') : escapeHtml(data.response || '');
    const sevHtml = severityBadge(data.severity);
    addMessage(md + (sevHtml ? '<br>' + sevHtml : ''), 'bot', { rtl });

    const sev = (data.severity || '').toLowerCase();
    const emergency = ['élevé','eleve','high','critique','critical'].includes(sev) || (data.state && data.state.emergency && data.state.emergency !== 'none');
    // Dashboard banner only (removed global red banner based on previous instructions)
    if (emergency) { STATE.alerts++; $('#stat-alerts').textContent = STATE.alerts; }

    if (data.recommended_hospital) focusHospital(data.recommended_hospital);

    STATE.history.unshift({ ts: Date.now(), q: text, sev, response: data.response });
    localStorage.setItem('history', JSON.stringify(STATE.history.slice(0, 50)));
    renderHistory(); renderRecentConvos();
  } catch (err) {
    typing.remove();
    addMessage(`Error: ${escapeHtml(err.message)}`, 'bot');
    notify('Backend error: ' + err.message, 'error');
  }
});

/* ---------- Voice ---------- */
// Voice integration is now handled fully by voice_app.js using WebSockets
// to communicate directly with Gemini Live. The buttons are bound in voice_app.js.

/* ---------- Vision ---------- */
const dz = $('#dropzone'); const vFile = $('#vision-file'); const vPrev = $('#vision-preview');
dz.addEventListener('click', () => vFile.click());
['dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) loadVision(f); });
vFile.addEventListener('change', e => { const f = e.target.files[0]; if (f) loadVision(f); });
let visionData = null;
function loadVision(file) {
  const r = new FileReader();
  r.onload = () => {
    visionData = r.result; vPrev.src = r.result; vPrev.hidden = false;
    const inner = $('.dz-inner', dz); if (inner) inner.style.display = 'none';
    $('#vision-analyze').disabled = false;
  };
  r.readAsDataURL(file);
}
$('#vision-analyze').addEventListener('click', async () => {
  if (!visionData) return;
  const out = $('#vision-result');
  out.className = 'analysis-empty';
  out.innerHTML = `<div class="typing"><span></span><span></span><span></span></div> Analyzing image…`;
  try {
    const data = await callAgent({ message: 'Analyze this medical image.', image_data: visionData.split(',')[1] });
    out.className = 'analysis-result';
    const md = window.marked ? marked.parse(data.response || '') : escapeHtml(data.response || '');
    out.innerHTML = `
      <div class="analysis-row"><small>AI Analysis</small>${md}</div>
      ${data.severity ? `<div class="analysis-row"><small>Severity</small>${severityBadge(data.severity)}</div>` : ''}
      ${data.recommended_hospital ? `<div class="analysis-row"><small>Recommended hospital</small><strong>${escapeHtml(data.recommended_hospital.name || '')}</strong> — ${phoneOrNA(data.recommended_hospital.phone)}</div>` : ''}
    `;
    if (data.recommended_hospital) focusHospital(data.recommended_hospital);
  } catch (e) {
    out.className = 'analysis-empty';
    out.innerHTML = `<p>Error: ${escapeHtml(e.message)}</p>`;
  }
});

/* ---------- Hospitals (Leaflet) ---------- */
let map, markers = {};
async function loadHospitals() {
  const data = await tryFetch('/hospitals');
  STATE.hospitals = Array.isArray(data) ? data : (data && Array.isArray(data.hospitals) ? data.hospitals : []);
  $('#stat-hospitals').textContent = STATE.hospitals.length || '—';
}

function initMap() {
  if (map || !window.L) return;
  map = L.map('map', { zoomControl: true }).setView([33.5731, -7.5898], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap', maxZoom: 19,
  }).addTo(map);
  renderHospitalList();
}

function renderHospitalList() {
  const list = $('#hospital-list'); if (!list) return;
  list.innerHTML = '';
  if (!STATE.hospitals.length) {
    list.innerHTML = '<li class="empty">No hospitals loaded from the backend.</li>';
    return;
  }
  STATE.hospitals.forEach(h => {
    if (map && h.lat && h.lng && !markers[h.name]) {
      const m = L.marker([h.lat, h.lng]).addTo(map)
        .bindPopup(`<strong>${escapeHtml(h.name || '')}</strong><br>${phoneOrNA(h.phone)}${h.distance ? '<br>' + escapeHtml(h.distance) : ''}`);
      markers[h.name] = m;
    }
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="row"><strong>${escapeHtml(h.name || '')}</strong>${h.distance ? `<small>${escapeHtml(h.distance)}</small>` : ''}</div>
      <small>${phoneOrNA(h.phone)}</small>`;
    li.addEventListener('click', () => focusHospital(h));
    list.appendChild(li);
  });
}

function focusHospital(h) {
  if (!STATE.hospitals.find(x => x.name === h.name)) STATE.hospitals.unshift(h);
  goto('hospitals');
  setTimeout(() => {
    if (!map) initMap();
    if (!markers[h.name] && h.lat && h.lng) {
      const m = L.marker([h.lat, h.lng]).addTo(map)
        .bindPopup(`<strong>${escapeHtml(h.name || '')}</strong><br>${phoneOrNA(h.phone)}`);
      markers[h.name] = m;
    }
    if (h.lat && h.lng) {
      map.setView([h.lat, h.lng], 15);
      markers[h.name] && markers[h.name].openPopup();
    }
    renderHospitalList();
    notify(`Recommended hospital: ${h.name}`, 'info');
  }, 200);
}

/* ---------- History ---------- */
function renderHistory() {
  const list = $('#history-list'); if (!list) return;
  const q = ($('#history-search')?.value || '').toLowerCase();
  list.innerHTML = '';
  const items = STATE.history.filter(h =>
    !q || (h.q || '').toLowerCase().includes(q) || (h.response || '').toLowerCase().includes(q)
  );
  if (!items.length) {
    list.innerHTML = '<li class="empty">No history for this session.</li>';
    return;
  }
  items.forEach(h => {
    const li = document.createElement('li');
    const sev = h.sev ? severityBadge(h.sev) : '';
    li.innerHTML = `<div style="flex:1"><strong>${escapeHtml(h.q || '(image)')}</strong><br><small>${new Date(h.ts).toLocaleString('en-US')}</small></div>${sev}`;
    list.appendChild(li);
  });
}
$('#history-search')?.addEventListener('input', renderHistory);
renderHistory();

/* ---------- Settings ---------- */
$('#backend-url').value = STATE.backendUrl;
$('#lang').value = STATE.lang;
if (STATE.lang === 'ar') document.body.classList.add('rtl');

$('#save-settings').addEventListener('click', async () => {
  STATE.backendUrl = $('#backend-url').value.trim().replace(/\/+$/, '');
  STATE.lang = $('#lang').value;
  localStorage.setItem('backendUrl', STATE.backendUrl);
  localStorage.setItem('lang', STATE.lang);
  document.body.classList.toggle('rtl', STATE.lang === 'ar');
  if (typeof recog !== 'undefined' && recog) recog.lang = STATE.lang === 'ar' ? 'ar-MA' : STATE.lang === 'fr' ? 'fr-FR' : 'en-US';
  notify('Settings saved', 'success');
  await refreshAll();
});

$('#test-backend').addEventListener('click', async () => {
  const url = $('#backend-url').value.trim().replace(/\/+$/, '');
  const out = $('#backend-test-result');
  if (!url) { out.textContent = 'Enter a URL.'; return; }
  out.textContent = 'Testing…';
  try {
    const t0 = performance.now();
    const res = await fetch(url + '/health').catch(() => fetch(url + '/'));
    const dt = Math.round(performance.now() - t0);
    out.textContent = res && res.ok ? `Connection OK (${dt} ms)` : `Unexpected response (HTTP ${res ? res.status : '—'})`;
  } catch (e) {
    out.textContent = 'Failed: ' + e.message;
  }
});

$('#refresh-stats').addEventListener('click', refreshAll);

/* ---------- Init ---------- */
async function refreshAll() {
  await pingBackend();
  await loadHospitals();
  renderHospitalList();
  await loadStats();
  
  if (localStorage.getItem('access_token')) {
    $('#login-btn').textContent = 'Log Out';
  }
}
refreshAll();
}

/* ---------- Login System ---------- */
const loginBtn = document.getElementById('login-btn');
const loginModal = document.getElementById('login-modal');
const closeModal = document.getElementById('close-modal');
const submitLoginBtn = document.getElementById('submit-login-btn');
const loginError = document.getElementById('login-error');

if (loginBtn) {
    loginBtn.addEventListener('click', () => {
        if (localStorage.getItem('access_token')) {
            localStorage.removeItem('access_token');
            loginBtn.textContent = 'Log In';
            STATE.history = [];
            localStorage.removeItem('history');
            renderHistory();
            notify('Logged out successfully', 'success');
        } else {
            loginModal.style.display = 'flex';
            loginError.style.display = 'none';
        }
    });
}

if (closeModal) {
    closeModal.addEventListener('click', () => {
        loginModal.style.display = 'none';
    });
}

if (submitLoginBtn) {
    submitLoginBtn.addEventListener('click', async () => {
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        
        try {
            const formData = new URLSearchParams();
            formData.append('username', email); // OAuth2 expects 'username'
            formData.append('password', password);
            
            const response = await fetch(apiUrl('/login'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: formData
            });
            
            if (response.ok) {
                const data = await response.json();
                localStorage.setItem('access_token', data.access_token);
                loginModal.style.display = 'none';
                loginBtn.textContent = 'Log Out';
                notify('Logged in successfully', 'success');
                
                // Reload history from backend
                const convs = await tryFetch('/conversations');
                if (convs && Array.isArray(convs)) {
                    // Just refreshing the history list visualization
                }
                refreshAll();
                
            } else {
                loginError.textContent = "Invalid email or password.";
                loginError.style.display = 'block';
            }
        } catch (err) {
            loginError.textContent = "Connection error.";
            loginError.style.display = 'block';
        }
    });
}
