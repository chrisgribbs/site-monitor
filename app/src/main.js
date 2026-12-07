'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, safeStorage, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const M = require('./monitor');
const AI = require('./ai');
const AL = require('./alerts');
const I = require('./ui/issues');

/* Auto-update from GitHub releases (chrisgribbs/site-monitor). */
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { /* not packaged */ }
let updateInfo = { status: 'idle' };
const RELEASES = 'https://github.com/chrisgribbs/site-monitor/releases/latest';
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

/* Portable copy can't install updates, so just tell the user a new installer is out. */
async function checkPortable() {
  updateInfo = { ...updateInfo, status: 'checking' }; send();
  try {
    const r = await fetch('https://api.github.com/repos/chrisgribbs/site-monitor/releases/latest', { headers: { 'User-Agent': 'SiteMonitor', Accept: 'application/vnd.github+json' } });
    const j = await r.json();
    const v = String(j.tag_name || '').replace(/^v/, '');
    updateInfo = v && newer(v, app.getVersion()) ? { status: 'portable-available', version: v, url: RELEASES, checkedAt: Date.now() } : { status: 'current', checkedAt: Date.now() };
    if (updateInfo.status === 'portable-available') notify('Site Monitor update available', `Version ${v} is out. Download the installer to update.`);
  } catch (e) { updateInfo = { status: 'error', error: 'Could not reach GitHub to check for updates', checkedAt: Date.now() }; }
  send();
}

function checkForUpdates() {
  if (!app.isPackaged) { updateInfo = { status: 'dev', checkedAt: Date.now() }; send(); return; }
  if (process.env.PORTABLE_EXECUTABLE_FILE || !autoUpdater) return checkPortable();
  if (updateInfo.status === 'downloading' || updateInfo.status === 'ready') { send(); return; }
  updateInfo = { ...updateInfo, status: 'checking' }; send();
  autoUpdater.checkForUpdates().catch(e => { updateInfo = { status: 'error', error: String(e && e.message || e).slice(0, 200), checkedAt: Date.now() }; send(); });
}

function setupUpdates() {
  if (autoUpdater && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-available', i => { updateInfo = { status: 'downloading', version: i.version, percent: 0 }; send(); });
    autoUpdater.on('download-progress', p => { if (updateInfo.status === 'downloading') { updateInfo.percent = Math.round(p.percent || 0); send(); } });
    autoUpdater.on('update-not-available', () => { updateInfo = { status: 'current', checkedAt: Date.now() }; send(); });
    autoUpdater.on('update-downloaded', i => {
      updateInfo = { status: 'ready', version: i.version }; send();
      notify('Site Monitor update ready', `Version ${i.version} is ready. Open Site Monitor and click Restart now.`);
    });
    autoUpdater.on('error', e => { updateInfo = { status: 'error', error: String(e && e.message || e).slice(0, 200), checkedAt: Date.now() }; send(); });
  }
  checkForUpdates();
  setInterval(checkForUpdates, 6 * 60 * 60 * 1000);
}

app.setAppUserModelId('au.evolation.sitemonitor');
if (!app.requestSingleInstanceLock()) { app.quit(); }

const DATA = () => app.getPath('userData');
const CFG_FILE = () => path.join(DATA(), 'config.json');
const STATE_FILE = () => path.join(DATA(), 'state.json');

const DEFAULT_SITES = [
  { name: 'Chris Gribble', domain: 'chrisgribble.com' },
  { name: 'Tyndale – Evolation', domain: 'tyndale.evolation.edu.au' },
  { name: 'Evolation', domain: 'evolation.edu.au' },
  { name: 'Evolation Students', domain: 'students.evolation.com.au' }
];

let cfg = { sites: DEFAULT_SITES.map(s => ({ ...s, key: '' })), intervalMin: 5, uptimeKey: '', hub: '', notify: true, startAtLogin: true, aiKey: '', aiModel: 'openrouter/auto', aiVia: '', minimizeToTray: true, trayHintShown: false,
  phone: { waOn: false, waPhone: '', waKey: '', ntfyOn: false, ntfyTopic: '', updates: false } };
let state = { sites: {}, issueStates: {}, online: true, lastCycle: 0, lastSync: 0, syncError: null, uptimeError: null };
let win = null, tray = null, timer = null, running = false, quitting = false;

/* ---------- secrets: encrypted with Windows DPAPI via safeStorage ---------- */
const enc = s => {
  if (!s) return '';
  try { if (safeStorage.isEncryptionAvailable()) return { e: safeStorage.encryptString(s).toString('base64') }; } catch (e) {}
  return s;
};
const dec = v => {
  if (!v) return '';
  if (typeof v === 'string') return v;
  try { return safeStorage.decryptString(Buffer.from(v.e, 'base64')); } catch (e) { return ''; }
};

function loadCfg() {
  try {
    const raw = JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8'));
    cfg = { ...cfg, ...raw, uptimeKey: dec(raw.uptimeKey), aiKey: dec(raw.aiKey), phone: { ...cfg.phone, ...(raw.phone || {}), waKey: dec(raw.phone && raw.phone.waKey) }, sites: (raw.sites || cfg.sites).map(s => ({ ...s, key: dec(s.key) })) };
  } catch (e) { /* first run */ }
}
function saveCfg() {
  const out = { ...cfg, uptimeKey: enc(cfg.uptimeKey), aiKey: enc(cfg.aiKey), phone: { ...cfg.phone, waKey: enc(cfg.phone.waKey) }, sites: cfg.sites.map(s => ({ ...s, key: enc(s.key) })) };
  fs.mkdirSync(DATA(), { recursive: true });
  fs.writeFileSync(CFG_FILE(), JSON.stringify(out, null, 1));
}
function loadState() {
  try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')) }; } catch (e) {}
  state.issueStates = state.issueStates || {};
  for (const st of Object.values(state.sites)) st.busy = false;
}
function saveState() { try { fs.writeFileSync(STATE_FILE(), JSON.stringify(state)); } catch (e) {} }

function siteState(domain) {
  if (!state.sites[domain]) state.sites[domain] = { status: 'unknown', history: [], events: [] };
  return state.sites[domain];
}

/* ---------- notifications & tray ---------- */
/* kind: 'down' | 'up' | 'warn' | 'updates' – decides whether it also goes to your phone. */
function notify(title, body, kind) {
  if (cfg.notify && Notification.isSupported()) {
    const n = new Notification({ title, body, icon: iconPath('icon.png') });
    n.on('click', showWindow);
    n.show();
  }
  const ph = cfg.phone || {};
  if (kind && (kind !== 'updates' || ph.updates)) {
    AL.send(cfg, title, body, kind === 'down' || kind === 'warn').then(rs => {
      const bad = rs.filter(([, r]) => !r.ok);
      state.phoneError = bad.length ? bad.map(([n, r]) => `${n}: ${r.text}`).join(' · ') : null;
      if (rs.length) state.lastPhoneAlert = { t: Date.now(), title, ok: !bad.length };
      send();
    }).catch(() => {});
  }
}
function iconPath(f) { return path.join(__dirname, '..', 'assets', f); }
function updateTray() {
  if (!tray) return;
  const sites = cfg.sites.map(s => siteState(s.domain));
  const down = sites.filter(s => s.status === 'down').length;
  const icon = !state.online ? 'tray-grey.png' : down ? 'tray-red.png' : 'tray-green.png';
  tray.setImage(nativeImage.createFromPath(iconPath(icon)));
  tray.setToolTip(!state.online ? 'Site Monitor – no internet on this PC' : down ? `Site Monitor – ${down} site${down > 1 ? 's' : ''} down` : 'Site Monitor – all sites up');
}
function send() { if (win && !win.isDestroyed()) win.webContents.send('state', publicState()); updateTray(); }

function publicState() {
  return {
    cfg: { ...cfg, uptimeKey: cfg.uptimeKey ? '••••' : '', aiKey: cfg.aiKey ? '••••' : '', ai: !!cfg.aiKey, phone: { ...cfg.phone, waKey: cfg.phone.waKey ? '••••' : '' }, sites: cfg.sites.map(s => ({ name: s.name, domain: s.domain, hasKey: !!s.key })) },
    snapshot: buildSnapshot(), phoneError: state.phoneError, lastPhoneAlert: state.lastPhoneAlert, syncError: state.syncError, lastSync: state.lastSync, uptimeError: state.uptimeError, running, version: app.getVersion(), update: updateInfo
  };
}

/* ---------- the check cycle ---------- */
const REPORT_EVERY = 30 * 60 * 1000;   // plugin/update data
const SCAN_EVERY = 24 * 60 * 60 * 1000; // passive security scan
const HISTORY_MAX = 24 * 60 / 5 * 7;    // about a week at 5-minute checks

/* One site's checks. Shared by the full cycle and "Check again" on a single site. */
async function checkSite(site, opts = {}) {
  const st = siteState(site.domain);
  const started = Date.now();
  st.busy = true; send();
  try {
    let p = await M.pingSite(site.domain);
    if (!p.up && !opts.quick) { await new Promise(r => setTimeout(r, 10000)); p = await M.pingSite(site.domain); } // confirm before alerting
    const now = Date.now();
    const prev = st.status;
    st.status = p.up ? 'up' : 'down';
    st.code = p.code; st.ms = p.ms; st.error = p.error; st.checkedAt = now;
    st.history.push({ t: now, ms: p.ms, up: p.up });
    if (st.history.length > HISTORY_MAX) st.history.splice(0, st.history.length - HISTORY_MAX);
    if (prev !== st.status) {
      const downSince = st.since;
      st.since = now;
      if (prev === 'down' && st.status === 'up') st.lastRecovery = { t: now, downFor: downSince ? now - downSince : null };
      if (st.status === 'down' && win && !win.isDestroyed()) { try { win.flashFrame(true); } catch (e) {} }
      if (prev !== 'down' && st.status === 'down') { st.events.unshift({ t: now, type: 'down', detail: p.error }); notify(`${site.name} is DOWN`, `${site.domain} – ${p.error || 'no response'} (checked ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`, 'down'); }
      if (prev === 'down' && st.status === 'up') { st.events.unshift({ t: now, type: 'up', downFor: st.lastRecovery && st.lastRecovery.downFor }); notify(`${site.name} is back up`, `${site.domain} responded in ${p.ms} ms${st.lastRecovery && st.lastRecovery.downFor ? ` after ${Math.max(1, Math.round(st.lastRecovery.downFor / 60000))} min down` : ''}`, 'up'); }
      st.events = st.events.slice(0, 20);
    }

    if (opts.full || !st.reportAt || now - st.reportAt > REPORT_EVERY) {
      const rep = await M.getReport(site.domain, site.key);
      st.reportAt = now; st.reportError = rep.error || null; st.nokey = !!rep.nokey;
      if (rep.nokey) st.report = null;
      if (rep.data) {
        const before = countUpdates(st.report);
        st.report = rep.data;
        const after = countUpdates(st.report);
        if (before !== null && after > before) notify(`${site.name}: updates waiting`, `${after} update${after > 1 ? 's' : ''} ready to install`, 'updates');
      }
    }
    if (st.status === 'up' && (opts.full || !st.security || now - st.security.at > SCAN_EVERY)) {
      const prevGrade = st.security && st.security.grade;
      st.security = await M.securityScan(site.domain, st.report);
      const c = st.security.cert;
      if (c && c.days != null && c.days <= 14) notify(`${site.name}: SSL expires soon`, `Certificate expires in ${c.days} days`, 'warn');
      if (prevGrade && prevGrade < st.security.grade) notify(`${site.name}: security grade dropped`, `Now ${st.security.grade} (was ${prevGrade})`, 'warn');
    }

    // Confirm or reopen issues the user marked as resolved.
    const states = state.issueStates[site.domain] || (state.issueStates[site.domain] = {});
    I.reconcile(states, I.forSite(siteSnap(site)), started);
  } finally {
    st.busy = false;
  }
}

async function cycle(opts = {}) {
  if (running) return;
  running = true; send();
  try {
    state.online = await M.internetOk();
    if (!state.online) { state.lastCycle = Date.now(); return; }

    await Promise.all(cfg.sites.map(site => siteState(site.domain).busy ? null : checkSite(site, opts)));

    if (cfg.uptimeKey) {
      const ur = await M.uptimeRobot(cfg.uptimeKey);
      state.uptimeError = ur && ur.error ? 'UptimeRobot: ' + ur.error : null;
      if (ur && ur.monitors) {
        for (const site of cfg.sites) {
          const m = ur.monitors.find(x => { try { return new URL(x.url).hostname.replace(/^www\./, '') === site.domain; } catch (e) { return false; } });
          siteState(site.domain).robot = m ? { uptime30: +m.custom_uptime_ratio, outages: (m.logs || []).filter(l => l.type === 1).slice(0, 3).map(l => ({ t: l.datetime * 1000, dur: l.duration })) } : null;
        }
      }
    } else state.uptimeError = null;

    state.lastCycle = Date.now();
    await sync();
  } catch (e) {
    console.error(e);
  } finally {
    running = false; saveState(); send();
  }
}

/* "Check again" for one site: everything re-checked now, ignoring the usual schedules. */
async function checkOne(domain) {
  const site = cfg.sites.find(s => s.domain === domain);
  if (!site || siteState(domain).busy) return;
  try {
    state.online = await M.internetOk();
    if (!state.online) return;
    await checkSite(site, { full: true, quick: true });
    await sync();
  } catch (e) { console.error(e); }
  finally { saveState(); send(); }
}

function countUpdates(d) {
  if (!d) return null;
  return (d.wordpress && d.wordpress.update ? 1 : 0) + (d.plugins || []).filter(p => p.update).length + (d.themes || []).filter(t => t.update).length;
}


function siteSnap(s) {
  const st = siteState(s.domain);
  const day = st.history.filter(h => h.t > Date.now() - 86400000);
  const d = st.report;
  return {
    name: s.name, domain: s.domain, status: st.status, code: st.code, ms: st.ms, error: st.error, checkedAt: st.checkedAt, since: st.since, busy: !!st.busy,
    uptime24: day.length ? +(100 * day.filter(h => h.up).length / day.length).toFixed(2) : null,
    history: day.map(h => [h.t, h.ms, h.up ? 1 : 0]),
    events: (st.events || []).slice(0, 5),
    robot: st.robot || null,
    nokey: !!st.nokey, reportError: st.reportError || null, reportAt: st.reportAt || null,
    lastRecovery: st.lastRecovery || null,
    wp: d ? { version: d.wordpress && d.wordpress.version, php: d.php, wordfence: !!d.wordfence_active, lastChecked: d.last_checked,
      adminUrl: typeof d.admin_url === 'string' && /^https:\/\//.test(d.admin_url) ? d.admin_url : null,
      plugins: (d.plugins || []).length, activePlugins: (d.plugins || []).filter(p => p.active).length,
      updates: [].concat(d.wordpress && d.wordpress.update ? [{ name: 'WordPress core', from: d.wordpress.version, to: d.wordpress.update }] : [],
        (d.plugins || []).filter(p => p.update).map(p => ({ name: p.name + (p.active ? '' : ' (inactive)'), from: p.version, to: p.update })),
        (d.themes || []).filter(t => t.update).map(t => ({ name: 'Theme: ' + t.name, from: t.version, to: t.update }))) } : null,
    security: st.security ? { at: st.security.at, score: st.security.score, grade: st.security.grade, sslDays: st.security.cert && st.security.cert.days,
      checks: st.security.checks.map(c => ({ id: c.id, label: c.label, pass: c.pass, detail: c.detail })) } : null,
    issueStates: state.issueStates[s.domain] || {}
  };
}

function buildSnapshot() {
  return {
    generated: Date.now(), app: app.getVersion(), intervalMin: cfg.intervalMin, online: state.online, lastCycle: state.lastCycle,
    sites: cfg.sites.map(siteSnap)
  };
}

/* Key-free summary pushed to the hub site's private admin page. */
async function sync() {
  const hub = cfg.sites.find(s => s.domain === cfg.hub);
  if (!hub) { state.syncError = null; return; }
  if (!hub.key) { state.syncError = 'Hub site has no reporter key'; return; }
  const snapshot = buildSnapshot();
  state.syncError = await M.pushSnapshot(hub.domain, hub.key, snapshot);
  if (!state.syncError) state.lastSync = Date.now();
}

function schedule() {
  clearInterval(timer);
  const min = Math.max(1, Math.min(60, +cfg.intervalMin || 5));
  timer = setInterval(() => cycle(), min * 60 * 1000);
}

/* ---------- window ---------- */
function createWindow(show) {
  win = new BrowserWindow({
    width: 1320, height: 900, minWidth: 760, minHeight: 560, show: false, backgroundColor: '#0B0F14',
    title: 'Site Monitor', icon: iconPath('icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('focus', () => { try { win.flashFrame(false); } catch (e) {} });
  win.on('minimize', () => { if (cfg.minimizeToTray) { win.hide(); trayHint(); } });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); trayHint(); } });
  if (show) win.once('ready-to-show', () => win.show());
}
function trayHint() {
  if (cfg.trayHintShown || !tray) return;
  cfg.trayHintShown = true; saveCfg();
  const msg = 'Site Monitor is still running and checking your sites. Click its icon in the system tray (bottom right, near the clock) to open it. To stop it, right-click the icon and choose Quit.';
  try { if (process.platform === 'win32') tray.displayBalloon({ title: 'Still running in the tray', content: msg, iconType: 'info' }); else notify('Still running in the tray', msg); } catch (e) {}
}
function showWindow() { if (!win || win.isDestroyed()) createWindow(true); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }

/* ---------- IPC ---------- */
ipcMain.handle('get', () => publicState());
ipcMain.handle('install-update', () => { if (autoUpdater && updateInfo.status === 'ready') { quitting = true; autoUpdater.quitAndInstall(true, true); } });
ipcMain.handle('check-updates', () => { checkForUpdates(); return true; });
ipcMain.handle('open-releases', () => shell.openExternal(RELEASES));
/* Test a reporter key from Settings. Empty key = test the saved one. */
ipcMain.handle('test-key', async (e, domain, key) => {
  const clean = String(domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) return { ok: false, text: 'Enter a domain like example.com first.' };
  const saved = (cfg.sites.find(s => s.domain === clean) || {}).key;
  const k = String(key || '').trim() || saved;
  if (!k) return { ok: false, text: 'No key entered. Copy it from Tools → Site Status Reporter in WordPress.' };
  const rep = await M.getReport(clean, k);
  if (!rep.data) return { ok: false, text: rep.error || 'No answer from the site.' };
  const d = rep.data, u = (d.wordpress && d.wordpress.update ? 1 : 0) + (d.plugins || []).filter(p => p.update).length + (d.themes || []).filter(t => t.update).length;
  return { ok: true, text: `Connected · WordPress ${d.wordpress && d.wordpress.version} · ${(d.plugins || []).length} plugins · ${u ? u + ' update' + (u > 1 ? 's' : '') + ' waiting' : 'all up to date'}${d.reporter ? ' · plugin ' + d.reporter : ''}` };
});
ipcMain.handle('test-uptime', async (e, key) => {
  const k = String(key || '').trim() || cfg.uptimeKey;
  if (!k) return { ok: false, text: 'No key entered.' };
  const r = await M.uptimeRobot(k);
  if (!r || r.error) return { ok: false, text: 'Not accepted: ' + ((r && r.error) || 'no answer') };
  const doms = r.monitors.map(m => { try { return new URL(m.url).hostname.replace(/^www\./, ''); } catch (err) { return ''; } });
  const matched = cfg.sites.filter(s => doms.includes(s.domain)).length;
  return { ok: true, text: `Connected · ${r.monitors.length} monitor${r.monitors.length === 1 ? '' : 's'} · ${matched} of ${cfg.sites.length} of your sites matched` };
});
/* ---------- AI (OpenRouter) ---------- */
ipcMain.handle('ai-signin', async () => {
  try {
    const key = await AI.signIn(url => shell.openExternal(url));
    cfg.aiKey = key; cfg.aiVia = 'signin'; saveCfg(); send();
    showWindow();
    return { ok: true, text: 'Signed in to OpenRouter.' };
  } catch (e) { return { ok: false, text: e.message }; }
});
ipcMain.handle('ai-signout', () => { cfg.aiKey = ''; cfg.aiVia = ''; saveCfg(); send(); return publicState(); });
ipcMain.handle('ai-test', async (e, key) => AI.testKey(String(key || '').trim() || cfg.aiKey));
ipcMain.handle('ai-ask', async (e, domain, issueId, messages) => {
  if (!cfg.aiKey) return { ok: false, text: 'Sign in to OpenRouter in Settings first.' };
  const site = cfg.sites.find(s => s.domain === String(domain));
  if (!site) return { ok: false, text: 'Unknown site.' };
  const snap = siteSnap(site);
  const issue = I.forSite(snap).find(i => i.id === issueId) || (I.GUIDES[issueId] ? { id: issueId, ...I.GUIDES[issueId] } : null);
  const plugins = ((siteState(site.domain).report || {}).plugins || []).map(p => `${p.name} ${p.version}${p.active ? '' : ' (inactive)'}${p.update ? ' → ' + p.update + ' available' : ''}`);
  return AI.ask(cfg.aiKey, cfg.aiModel, { site: snap, issue, plugins }, (messages || []).slice(-20));
});
ipcMain.handle('test-whatsapp', (e, phone, key) => AL.whatsapp(phone, String(key || '').trim() || cfg.phone.waKey, '✅ Site Monitor test: WhatsApp alerts are working. You\'ll get a message here if one of your sites goes down.'));
ipcMain.handle('test-ntfy', (e, topic) => AL.ntfy(String(topic || '').trim() || cfg.phone.ntfyTopic, 'Site Monitor test', 'Phone alerts are working. You will get a notification here if one of your sites goes down.', false));
ipcMain.handle('reorder', (e, order) => {
  if (!Array.isArray(order)) return publicState();
  const pos = new Map(order.map((d, n) => [String(d), n]));
  cfg.sites = cfg.sites.slice().sort((a, b) => (pos.has(a.domain) ? pos.get(a.domain) : 1e6) - (pos.has(b.domain) ? pos.get(b.domain) : 1e6));
  saveCfg(); send();
  if (cfg.hub) sync().then(send).catch(() => {}); // online view follows the same order
  return publicState();
});
ipcMain.handle('check-now', () => { cycle({ full: true }); return true; });
ipcMain.handle('check-site', (e, domain) => { checkOne(String(domain)); return true; });
ipcMain.handle('set-issue', (e, domain, id, status) => {
  domain = String(domain); id = String(id);
  if (!cfg.sites.some(s => s.domain === domain) || !I.GUIDES[id]) return publicState();
  const states = state.issueStates[domain] || (state.issueStates[domain] = {});
  if (status === 'resolved' || status === 'ignored') states[id] = { status, at: Date.now() };
  else delete states[id];
  saveState(); send();
  if (status === 'resolved') checkOne(domain); // confirm straight away
  return publicState();
});
ipcMain.handle('open', (e, url) => { if (/^https:\/\/[^\s]+$/.test(url)) shell.openExternal(url); });
ipcMain.handle('save-settings', (e, s) => {
  const clean = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const old = Object.fromEntries(cfg.sites.map(x => [x.domain, x.key]));
  cfg.sites = (s.sites || []).filter(x => clean(x.domain)).slice(0, 50).map(x => {
    const domain = clean(x.domain);
    return { name: String(x.name || domain).slice(0, 80), domain, key: x.key === undefined ? (old[domain] || '') : String(x.key).trim() };
  });
  if (s.uptimeKey !== undefined) cfg.uptimeKey = String(s.uptimeKey).trim();
  cfg.intervalMin = Math.max(1, Math.min(60, parseInt(s.intervalMin, 10) || 5));
  cfg.hub = clean(s.hub);
  cfg.notify = !!s.notify;
  cfg.minimizeToTray = s.minimizeToTray !== false;
  if (s.phone) {
    const p = s.phone;
    cfg.phone = { ...cfg.phone, waOn: !!p.waOn, waPhone: AL.cleanPhone(p.waPhone), ntfyOn: !!p.ntfyOn, updates: !!p.updates,
      ntfyTopic: /^[A-Za-z0-9_-]{6,64}$/.test(String(p.ntfyTopic || '')) ? String(p.ntfyTopic) : (cfg.phone.ntfyTopic || AL.newTopic()) };
    if (p.waKey) cfg.phone.waKey = String(p.waKey).trim();
  }
  if (s.aiModel !== undefined) cfg.aiModel = String(s.aiModel).trim().slice(0, 100) || 'openrouter/auto';
  if (s.aiKey) { cfg.aiKey = String(s.aiKey).trim(); cfg.aiVia = 'key'; }
  cfg.startAtLogin = !!s.startAtLogin;
  for (const d of Object.keys(state.sites)) if (!cfg.sites.some(x => x.domain === d)) { delete state.sites[d]; delete state.issueStates[d]; }
  saveCfg(); applyLogin(); schedule();
  cycle({ full: true });
  return publicState();
});

function applyLogin() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  const opts = { openAtLogin: cfg.startAtLogin, args: ['--hidden'] };
  if (process.env.PORTABLE_EXECUTABLE_FILE) opts.path = process.env.PORTABLE_EXECUTABLE_FILE;
  app.setLoginItemSettings(opts);
}

/* ---------- start ---------- */
app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', e => { /* keep running in the tray */ });

app.whenReady().then(() => {
  loadCfg(); loadState(); applyLogin();
  if (!cfg.phone.ntfyTopic) { cfg.phone.ntfyTopic = AL.newTopic(); saveCfg(); }
  tray = new Tray(nativeImage.createFromPath(iconPath('tray-grey.png')));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Site Monitor', click: showWindow },
    { label: 'Check now', click: () => cycle({ full: true }) },
    { label: 'Check for updates', click: () => { showWindow(); checkForUpdates(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
  createWindow(!process.argv.includes('--hidden'));
  updateTray();
  schedule();
  cycle();
  setupUpdates();
});
