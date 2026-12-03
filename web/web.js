'use strict';
(function () {
  const STORE = 'siteMonitorWeb.v1';
  const $ = id => document.getElementById(id);
  let conn = null, timer = null, snap = null, lastErr = null;

  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch (e) { return null; } };
  const save = c => { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { /* not saved */ } };
  const forget = () => { try { localStorage.removeItem(STORE); } catch (e) {} };
  const clean = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

  async function fetchSnap(c) {
    const urls = [`https://${c.hub}/wp-json/site-status/v1/snapshot`, `https://${c.hub}/?rest_route=/site-status/v1/snapshot`];
    let msg = 'Could not reach the dashboard site';
    for (const u of urls) {
      try {
        const r = await fetch(u + (u.includes('?') ? '&' : '?') + '_=' + Date.now(), { headers: { 'X-SSR-Key': c.key }, cache: 'no-store', referrerPolicy: 'no-referrer' });
        if (r.status === 401 || r.status === 403) throw Object.assign(new Error('That key was not accepted.'), { fatal: true });
        if (r.status === 404) { msg = 'No results yet. Choose this site as the online dashboard site in the app, or update the plugin to 1.1.'; continue; }
        if (!r.ok) throw new Error('The dashboard site returned error ' + r.status);
        return await r.json();
      } catch (e) { if (e.fatal) throw e; msg = e.message && !/fetch/i.test(e.message) ? e.message : msg; }
    }
    throw new Error(msg);
  }

  function draw() {
    if (!snap) return;
    const t = snap.received || snap.generated;
    const stale = Date.now() - t > 3 * 60 * 1000 * (snap.intervalMin || 5);
    const notices = [];
    if (stale) notices.push({ text: `No update from the Site Monitor app for ${SMDash.ago(t).replace(' ago', '')}. The PC running it may be off or asleep, so this view may be out of date.`, kind: 'info' });
    if (lastErr) notices.push({ text: 'Refresh failed: ' + lastErr, kind: 'info' });
    SMDash.render($('root'), snap, {
      subtitle: SMDash.esc(`Results from the Windows app · sent ${SMDash.ago(t)} · via ${conn.hub}`),
      liveOff: stale, notices,
      actionsHtml: '<div style="display:flex;gap:8px"><button id="rBtn">Refresh</button><button id="oBtn">Sign out</button></div>'
    });
    $('rBtn').onclick = refresh;
    $('oBtn').onclick = () => { forget(); clearInterval(timer); conn = null; snap = null; $('root').innerHTML = ''; showConnect(); };
  }

  async function refresh() {
    try { snap = await fetchSnap(conn); lastErr = null; }
    catch (e) { lastErr = e.message; if (!snap || e.fatal) { forget(); clearInterval(timer); showConnect(e.message); return; } }
    draw();
  }

  function showConnect(err) {
    $('connect').hidden = false;
    $('cerr').textContent = err || '';
    if (conn) $('hub').value = conn.hub;
  }

  $('cform').addEventListener('submit', async e => {
    e.preventDefault();
    const c = { hub: clean($('hub').value), key: $('vkey').value.trim() };
    $('cerr').textContent = 'Connecting…';
    try {
      snap = await fetchSnap(c);
      conn = c; lastErr = null;
      if ($('remember').checked) save(c);
      $('vkey').value = '';
      $('connect').hidden = true; $('cerr').textContent = '';
      draw(); start();
    } catch (err) { $('cerr').textContent = err.message; }
  });

  function start() { clearInterval(timer); timer = setInterval(refresh, 60000); }

  conn = load();
  if (conn && conn.hub && conn.key) { refresh().then(() => { if (snap) start(); }); }
  else showConnect();
})();
