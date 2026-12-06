'use strict';
// OpenRouter: sign-in (OAuth PKCE with a localhost callback), key test, and questions about a site's issues.
const http = require('http');
const crypto = require('crypto');

const API = process.env.SM_OPENROUTER_API || 'https://openrouter.ai/api/v1'; // override only for testing
const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let pending = null; // only one sign-in at a time

function page(title, body, ok) {
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
  <body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0F14;color:#E6EAF0;font:16px system-ui,'Segoe UI',sans-serif">
  <div style="text-align:center;max-width:420px;padding:24px"><div style="font-size:44px;color:${ok ? '#3DD68C' : '#FF6B6B'}">${ok ? '✓' : '✕'}</div>
  <h1 style="font-size:22px">${esc(title)}</h1><p style="color:#8B97A6">${esc(body)}</p></div></body>`;
}

/* Opens the browser at OpenRouter, waits for the redirect back, swaps the code for a key. */
function signIn(openUrl) {
  if (pending) pending.cancel('Started a new sign-in.');
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));

  return new Promise((resolve, reject) => {
    let done = false;
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://localhost');
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
      const finish = (code, html, err, key) => {
        res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        cleanup();
        if (err) reject(new Error(err)); else resolve(key);
      };
      if (done) { res.writeHead(410); return res.end(); }
      done = true;
      if (u.searchParams.get('state') !== state) return finish(400, page('Sign-in failed', 'This sign-in link is out of date. Start again from Site Monitor.'), 'Sign-in did not match. Please try again.');
      const code = u.searchParams.get('code');
      if (!code) return finish(400, page('Sign-in cancelled', 'No approval was received. You can close this tab.'), 'Sign-in was cancelled.');
      try {
        const r = await fetch(`${API}/auth/keys`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.key) throw new Error(`OpenRouter refused the sign-in (${r.status})`);
        finish(200, page('Signed in to OpenRouter', 'You can close this tab and go back to Site Monitor.', true), null, j.key);
      } catch (e) {
        finish(500, page('Sign-in failed', e.message), e.message);
      }
    });
    const timer = setTimeout(() => { if (!done) { done = true; cleanup(); reject(new Error('Sign-in timed out after 10 minutes. Please try again.')); } }, 10 * 60 * 1000);
    function cleanup() { clearTimeout(timer); try { server.close(); } catch (e) {} if (pending && pending.server === server) pending = null; }
    pending = { server, cancel: msg => { if (!done) { done = true; cleanup(); reject(new Error(msg)); } } };

    server.on('error', e => { if (!done) { done = true; cleanup(); reject(new Error('Could not start sign-in: ' + e.message)); } });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const cb = `http://localhost:${port}/callback`;
      const url = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(cb)}&code_challenge=${challenge}&code_challenge_method=S256&state=${state}&key_label=${encodeURIComponent('Site Monitor')}`;
      openUrl(url);
    });
  });
}

async function testKey(key) {
  if (!key) return { ok: false, text: 'Not signed in.' };
  try {
    const r = await fetch(`${API}/key`, { headers: { Authorization: `Bearer ${key}` } });
    if (r.status === 401 || r.status === 403) return { ok: false, text: 'OpenRouter rejected this key. Sign in again.' };
    if (!r.ok) return { ok: false, text: `OpenRouter answered with error ${r.status}` };
    const d = (await r.json()).data || {};
    const used = typeof d.usage === 'number' ? `$${d.usage.toFixed(2)} used` : '';
    const lim = d.limit != null ? ` of $${Number(d.limit).toFixed(2)} limit` : '';
    return { ok: true, text: `Connected to OpenRouter${d.label ? ' · ' + d.label : ''}${used ? ' · ' + used + lim : ''}` };
  } catch (e) { return { ok: false, text: 'Could not reach OpenRouter: ' + (e.cause && e.cause.code || e.message) }; }
}

function context({ site, issue, plugins }) {
  const lines = [];
  lines.push(`Site: ${site.name} (${site.domain}) – status ${site.status}${site.error ? ' (' + site.error + ')' : ''}, response ${site.ms ?? '?'} ms, HTTP ${site.code ?? '?'}.`);
  if (site.wp) lines.push(`WordPress ${site.wp.version}, PHP ${site.wp.php}, Wordfence ${site.wp.wordfence ? 'active' : 'not active'}.`);
  if (plugins.length) lines.push(`Installed plugins: ${plugins.join('; ')}.`);
  if (site.wp && site.wp.updates.length) lines.push(`Updates waiting: ${site.wp.updates.map(u => `${u.name} ${u.from} → ${u.to}`).join('; ')}.`);
  if (site.security) lines.push(`Security check (score ${site.security.score}/100): ` + site.security.checks.map(c => `${c.pass ? 'PASS' : 'FAIL'} ${c.label} – ${c.detail}`).join('; ') + '.');
  if (issue) {
    lines.push(`\nThe user is asking about this issue: "${issue.title}" (severity ${issue.sev}). Finding: ${issue.detail || 'n/a'}.`);
    lines.push(`Standard guidance already shown to them: ${issue.steps.join(' ')}${issue.code ? ' Snippet: ' + issue.code : ''}`);
  }
  return lines.join('\n');
}

const SYSTEM = `You are the helper inside "Site Monitor", a desktop app that watches a small business owner's WordPress sites.
The user is not a developer. Explain in plain, friendly Australian English, short paragraphs, numbered steps for anything they need to do,
and name the exact WordPress menus and buttons, using the plugins they actually have installed. Prefer settings in existing plugins over
editing files; when a file edit is needed, say exactly which file, where, and suggest asking their host if they're unsure.
Warn before anything that could break the site and suggest a backup first. Never ask for passwords or keys. Keep answers under about 250 words unless asked for more.`;

async function ask(key, model, ctx, messages) {
  const body = {
    model: model || 'openrouter/auto',
    messages: [{ role: 'system', content: SYSTEM + '\n\nWhat Site Monitor knows about this site:\n' + context(ctx) },
      ...messages.filter(m => m && (m.role === 'user' || m.role === 'assistant')).map(m => ({ role: m.role, content: String(m.content).slice(0, 4000) }))],
    max_tokens: 900
  };
  try {
    const r = await fetch(`${API}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://github.com/chrisgribbs/site-monitor', 'X-Title': 'Site Monitor' },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) return { ok: false, text: 'OpenRouter rejected the key. Sign in again in Settings.' };
    if (r.status === 402) return { ok: false, text: 'Your OpenRouter account is out of credit. Top up at openrouter.ai, then try again.' };
    if (!r.ok) return { ok: false, text: (j.error && j.error.message) || `OpenRouter error ${r.status}` };
    const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return text ? { ok: true, text, model: j.model } : { ok: false, text: 'The AI returned an empty answer. Try again.' };
  } catch (e) { return { ok: false, text: 'Could not reach OpenRouter: ' + (e.cause && e.cause.code || e.message) }; }
}

module.exports = { signIn, testKey, ask };
