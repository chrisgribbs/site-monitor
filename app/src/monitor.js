'use strict';
// All network checks run here, in the main process (no browser CORS limits).
const tls = require('tls');

const UA = 'SiteMonitor/1.0 (+desktop)';

async function timed(url, opts = {}, ms = 20000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  const start = performance.now();
  try {
    const r = await fetch(url, { ...opts, signal: c.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    const elapsed = Math.round(performance.now() - start);
    return { r, ms: elapsed };
  } finally {
    clearTimeout(t);
  }
}

function errText(e) {
  if (!e) return 'Unknown error';
  if (e.name === 'AbortError') return 'Timed out';
  const code = e.cause && e.cause.code;
  const map = {
    ENOTFOUND: 'Domain not found (DNS problem)', EAI_AGAIN: 'DNS lookup failed', ECONNREFUSED: 'Connection refused',
    ECONNRESET: 'Connection was reset', ETIMEDOUT: 'Connection timed out', UND_ERR_CONNECT_TIMEOUT: 'Connection timed out',
    CERT_HAS_EXPIRED: 'SSL certificate has expired', ERR_TLS_CERT_ALTNAME_INVALID: 'SSL certificate does not match the domain',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'SSL certificate is self-signed', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'SSL certificate chain is incomplete',
    UND_ERR_HEADERS_TIMEOUT: 'Server took too long to respond'
  };
  if (code && map[code]) return map[code];
  const c = e.cause && (e.cause.code || e.cause.message);
  return c ? String(c) : String(e.message || e);
}

/* Is this computer online? Two independent hosts, so one outage doesn't fool us. */
async function internetOk() {
  const probes = ['https://www.msftconnecttest.com/connecttest.txt', 'https://1.1.1.1/cdn-cgi/trace'];
  for (const u of probes) {
    try { const { r } = await timed(u, {}, 8000); if (r.status < 500) return true; } catch (e) { /* try next */ }
  }
  return false;
}

/* Up/down + response time. 5xx or no answer = down. */
async function pingSite(domain) {
  try {
    const { r, ms } = await timed(`https://${domain}/`, { redirect: 'follow', cache: 'no-store' });
    const headers = {};
    r.headers.forEach((v, k) => { headers[k] = v; });
    try { await r.arrayBuffer(); } catch (e) { /* body not needed */ }
    return { up: r.status < 500, code: r.status, ms, headers, error: r.status >= 500 ? `Server error ${r.status}` : null };
  } catch (e) {
    return { up: false, code: 0, ms: null, headers: null, error: errText(e) };
  }
}

/* Reads the Site Status Reporter plugin on a WordPress site. */
async function getReport(domain, key) {
  if (!key) return { error: null, data: null, nokey: true };
  const urls = [
    `https://${domain}/wp-json/site-status/v1/report`,
    `https://${domain}/?rest_route=/site-status/v1/report`
  ];
  let last = 'Could not reach site';
  for (const u of urls) {
    try {
      const { r } = await timed(u, { headers: { 'X-SSR-Key': key }, cache: 'no-store' }, 30000);
      if (r.status === 404) { last = 'Reporter plugin not found – is it activated?'; continue; }
      if (r.status === 401 || r.status === 403) return { error: 'Key rejected – copy it again from Tools → Site Status Reporter in WordPress' };
      if (!r.ok) return { error: `Site responded with error ${r.status}` };
      return { data: await r.json(), error: null };
    } catch (e) { last = errText(e); }
  }
  return { error: last };
}

function certInfo(domain) {
  return new Promise(resolve => {
    const sock = tls.connect({ host: domain, port: 443, servername: domain, timeout: 15000 }, () => {
      const c = sock.getPeerCertificate();
      sock.end();
      if (!c || !c.valid_to) return resolve({ error: 'No certificate' });
      const days = Math.floor((new Date(c.valid_to) - Date.now()) / 86400000);
      resolve({ validTo: new Date(c.valid_to).toISOString(), days, issuer: (c.issuer && (c.issuer.O || c.issuer.CN)) || '', authorized: sock.authorized });
    });
    sock.on('timeout', () => { sock.destroy(); resolve({ error: 'Timed out' }); });
    sock.on('error', e => resolve({ error: errText(e) }));
  });
}

/* Daily passive security check: looks only at what any visitor can see. */
async function securityScan(domain, report) {
  const checks = [];
  const add = (id, label, pass, detail, weight) => checks.push({ id, label, pass, detail, weight });

  const cert = await certInfo(domain);
  if (cert.error) add('ssl', 'SSL certificate', false, cert.error, 25);
  else add('ssl', 'SSL certificate', cert.authorized && cert.days > 14,
    `${cert.authorized ? 'Valid' : 'Not trusted'} · expires in ${cert.days} days${cert.issuer ? ' · ' + cert.issuer : ''}`, 25);

  const home = await pingSite(domain);
  const h = home.headers || {};
  const csp = h['content-security-policy'] || '';
  add('hsts', 'HSTS header', !!h['strict-transport-security'], h['strict-transport-security'] ? 'Present' : 'Missing – browsers may load over plain HTTP', 8);
  add('xcto', 'X-Content-Type-Options', /nosniff/i.test(h['x-content-type-options'] || ''), h['x-content-type-options'] ? 'Present' : 'Missing', 5);
  add('frame', 'Clickjacking protection', !!h['x-frame-options'] || /frame-ancestors/i.test(csp), (h['x-frame-options'] || /frame-ancestors/i.test(csp)) ? 'Present' : 'Missing X-Frame-Options / frame-ancestors', 7);
  add('refpol', 'Referrer-Policy', !!h['referrer-policy'], h['referrer-policy'] || 'Missing', 3);
  add('csp', 'Content-Security-Policy', !!csp, csp ? 'Present' : 'Missing (common on WordPress, lower priority)', 2);

  // Usernames listed in the REST API
  try {
    const { r } = await timed(`https://${domain}/wp-json/wp/v2/users`, {}, 15000);
    let n = 0;
    if (r.ok) { try { const j = await r.json(); n = Array.isArray(j) ? j.length : 0; } catch (e) { /* not JSON */ } } else { try { await r.arrayBuffer(); } catch (e) {} }
    add('users', 'Usernames hidden (REST API)', n === 0, n ? `${n} user account${n > 1 ? 's' : ''} listed at /wp-json/wp/v2/users` : 'Not listed', 15);
  } catch (e) { add('users', 'Usernames hidden (REST API)', true, 'Could not check: ' + errText(e), 0); }

  // ?author=1 redirect reveals a username
  try {
    const { r } = await timed(`https://${domain}/?author=1`, { redirect: 'manual' }, 15000);
    const loc = r.headers.get('location') || '';
    try { await r.arrayBuffer(); } catch (e) {}
    const exposed = r.status >= 300 && r.status < 400 && /\/author\/[^/]+/i.test(loc);
    add('author', 'Usernames hidden (?author=)', !exposed, exposed ? 'Redirects to an author page that shows a username' : 'Not exposed', 10);
  } catch (e) { add('author', 'Usernames hidden (?author=)', true, 'Could not check: ' + errText(e), 0); }

  // XML-RPC
  try {
    const body = '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>';
    const { r } = await timed(`https://${domain}/xmlrpc.php`, { method: 'POST', headers: { 'Content-Type': 'text/xml' }, body }, 15000);
    const t = await r.text().catch(() => '');
    const open = r.ok && /<methodResponse>/i.test(t) && !/<fault>/i.test(t);
    // The reporter plugin (1.1.1+) says whether logins over XML-RPC are switched off (e.g. by Wordfence).
    const authOff = report && report.xmlrpc_auth === false;
    add('xmlrpc', 'XML-RPC logins blocked', !open || authOff,
      !open ? 'Blocked or disabled' : authOff ? 'xmlrpc.php answers, but logins through it are switched off' : 'xmlrpc.php accepts login attempts (brute-force target)', 12);
  } catch (e) { add('xmlrpc', 'XML-RPC disabled', true, 'Could not check: ' + errText(e), 0); }

  // Files that should not be public
  for (const [id, path, label, w] of [['readme', '/readme.html', 'readme.html hidden', 3], ['debuglog', '/wp-content/debug.log', 'debug.log hidden', 10]]) {
    try {
      const { r } = await timed(`https://${domain}${path}`, { redirect: 'manual' }, 15000);
      const t = r.status === 200 ? (await r.text().catch(() => '')).slice(0, 4000) : (await r.arrayBuffer().catch(() => null), '');
      const exposed = r.status === 200 && (id === 'readme' ? /wordpress/i.test(t) : /PHP (Notice|Warning|Fatal|Deprecated)|\[\d{2}-\w{3}-\d{4}/i.test(t));
      add(id, label, !exposed, exposed ? `${path} is publicly readable` : 'Not public', w);
    } catch (e) { add(id, label, true, 'Could not check: ' + errText(e), 0); }
  }

  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const lost = checks.filter(c => !c.pass).reduce((s, c) => s + c.weight, 0);
  const score = Math.round(100 * (1 - lost / total));
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
  return { at: Date.now(), score, grade, cert, checks };
}

/* Optional: UptimeRobot 24/7 history (only if a read-only key is set). */
async function uptimeRobot(apiKey) {
  if (!apiKey) return null;
  try {
    const body = new URLSearchParams({ api_key: apiKey, format: 'json', custom_uptime_ratios: '30', logs: '1', logs_limit: '5' });
    const { r } = await timed('https://api.uptimerobot.com/v2/getMonitors', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, 20000);
    const j = await r.json();
    if (j.stat !== 'ok') return { error: (j.error && j.error.message) || 'UptimeRobot error' };
    return { monitors: j.monitors || [] };
  } catch (e) { return { error: errText(e) }; }
}

/* Push a key-free snapshot to the hub WordPress site. */
async function pushSnapshot(domain, key, snapshot) {
  const urls = [`https://${domain}/wp-json/site-status/v1/snapshot`, `https://${domain}/?rest_route=/site-status/v1/snapshot`];
  let last = 'Could not reach hub site';
  for (const u of urls) {
    try {
      const { r } = await timed(u, { method: 'POST', headers: { 'X-SSR-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot) }, 30000);
      if (r.status === 404) { last = 'Hub site needs Site Status Reporter 1.1 or later'; continue; }
      if (r.status === 401 || r.status === 403) return 'Hub key rejected';
      if (!r.ok) return `Hub responded with error ${r.status}`;
      return null;
    } catch (e) { last = errText(e); }
  }
  return last;
}

module.exports = { internetOk, pingSite, getReport, securityScan, uptimeRobot, pushSnapshot };
