'use strict';
const $ = id => document.getElementById(id);
let current = null;

function updateBanner(u) {
  const e = SMDash.esc;
  if (!u) return '';
  if (u.status === 'downloading') return `<div class="upd"><div class="t"><b>Downloading Site Monitor ${e(u.version)}…</b><div>You can keep working; you'll be asked to restart when it's ready.</div><div class="bar"><i style="width:${+u.percent || 2}%"></i></div></div></div>`;
  if (u.status === 'ready') return `<div class="upd"><div class="t"><b>Update ready: Site Monitor ${e(u.version)}</b><div>Restart to install it. It takes a few seconds and monitoring carries on afterwards.</div></div><button class="primary" id="updBtn">Restart now</button></div>`;
  if (u.status === 'portable-available') return `<div class="upd"><div class="t"><b>Site Monitor ${e(u.version)} is available</b><div>This portable copy can't update itself. Download and run the installer once, and future updates install automatically.</div></div><button class="primary" id="dlBtn">Download installer</button></div>`;
  return '';
}

function updateText(ps) {
  const u = ps.update || {};
  const when = u.checkedAt ? ' · checked ' + SMDash.ago(u.checkedAt) : '';
  return ({
    checking: 'Checking for updates…',
    current: `You're on the latest version (${ps.version})${when}`,
    downloading: `Downloading version ${u.version}… ${u.percent || 0}%`,
    ready: `Version ${u.version} is ready. Close Settings and click Restart now.`,
    'portable-available': `Version ${u.version} is available. This portable copy can't update itself; download the installer.`,
    error: `Couldn't check for updates: ${u.error || 'unknown error'}${when}`,
    dev: 'Updates are only checked in the installed app.'
  })[u.status] || `Version ${ps.version}`;
}

function draw(ps) {
  current = ps;
  const snap = ps.snapshot;
  const downCount = snap.sites.filter(s => s.status === 'down').length;
  document.title = downCount ? `(${downCount} DOWN) Site Monitor` : 'Site Monitor';
  if ($('updStatus')) { $('updStatus').textContent = updateText(ps); $('updCheck').disabled = ps.update && ps.update.status === 'checking'; }
  const notices = [];
  if (!snap.online) notices.push({ text: 'This PC has no internet connection, so checks are paused. Your sites have not been marked down.', kind: 'info' });
  if (ps.syncError) notices.push({ text: 'Online dashboard not updated: ' + ps.syncError, kind: 'info' });
  if (ps.uptimeError) notices.push({ text: ps.uptimeError, kind: 'info' });
  if (ps.phoneError) notices.push({ text: 'Phone alert not delivered – ' + ps.phoneError, kind: 'info' });

  const bits = [];
  bits.push(ps.running ? 'Checking sites…' : 'Last check ' + (snap.lastCycle ? new Date(snap.lastCycle).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'));
  bits.push(`every ${snap.intervalMin} min`);
  bits.push('v' + ps.version);
  if (ps.cfg.hub) bits.push(ps.lastSync ? `online copy updated ${SMDash.ago(ps.lastSync)}` : 'online copy not sent yet');

  SMDash.render($('root'), snap, {
    subtitle: SMDash.esc(bits.join(' · ')),
    liveOff: !snap.online,
    notices,
    onCheckSite: d => window.sm.checkSite(d),
    onSetIssue: (d, id, status) => window.sm.setIssue(d, id, status).then(draw),
    onAskAI: (d, id) => openAsk(d, id),
    onReorder: order => window.sm.reorder(order),
    topHtml: updateBanner(ps.update),
    actionsHtml: `<div class="actions"><button id="checkBtn" ${ps.running ? 'disabled' : ''}>${ps.running ? 'Checking…' : 'Check now'}</button><button id="setBtn">Settings</button></div>`
  });
  $('checkBtn').onclick = () => window.sm.checkNow();
  $('setBtn').onclick = openSettings;
  if ($('updBtn')) $('updBtn').onclick = () => window.sm.installUpdate();
  if ($('dlBtn')) $('dlBtn').onclick = () => window.sm.openReleases();
}

function showResult(el, r) {
  el.hidden = false;
  el.className = 'tres ' + (r.ok ? 'ok' : 'bad');
  el.textContent = (r.ok ? '✓ ' : '✕ ') + r.text;
}

function addRow(s = {}) {
  const row = $('siteRow').content.firstElementChild.cloneNode(true);
  row.querySelector('.sname').value = s.name || '';
  row.querySelector('.sdomain').value = s.domain || '';
  row.querySelector('.skey').placeholder = s.hasKey ? 'Key saved – leave empty to keep' : 'Reporter key (Tools → Site Status Reporter)';
  row.dataset.orig = s.domain || '';
  row.querySelector('.del').onclick = () => { row.remove(); fillHub(); };
  const res = row.querySelector('.tres');
  row.querySelector('.test').onclick = async ev => {
    const b = ev.currentTarget;
    b.disabled = true; res.hidden = false; res.className = 'tres'; res.textContent = 'Testing…';
    try { showResult(res, await window.sm.testKey(row.querySelector('.sdomain').value, row.querySelector('.skey').value)); }
    catch (err) { showResult(res, { ok: false, text: 'Test failed: ' + err.message }); }
    b.disabled = false;
  };
  row.querySelector('.sdomain').addEventListener('change', fillHub);
  $('siteRows').appendChild(row);
}

function fillHub() {
  const sel = $('hub'), was = sel.value || (current && current.cfg.hub) || '';
  const doms = [...document.querySelectorAll('.sdomain')].map(i => i.value.trim()).filter(Boolean);
  sel.innerHTML = '<option value="">None – this PC only</option>' + doms.map(d => `<option>${SMDash.esc(d)}</option>`).join('');
  sel.value = doms.includes(was) ? was : '';
}

function openSettings() {
  const c = current.cfg;
  $('siteRows').innerHTML = '';
  c.sites.forEach(addRow);
  if (!c.sites.length) addRow();
  $('interval').value = c.intervalMin;
  $('hub').value = '';
  fillHub(); $('hub').value = c.hub || '';
  $('uptimeKey').value = '';
  $('uptimeKey').placeholder = c.uptimeKey ? 'Key saved – leave empty to keep' : 'Optional';
  $('notify').checked = c.notify;
  $('startAtLogin').checked = c.startAtLogin;
  $('uptRes').hidden = true;
  aiSettings();
  const ph = c.phone || {};
  $('minTray').checked = c.minimizeToTray !== false;
  $('waOn').checked = !!ph.waOn; $('waPhone').value = ph.waPhone || ''; $('waKey').value = '';
  $('waKey').placeholder = ph.waKey ? 'Key saved – leave empty to keep' : 'CallMeBot API key';
  $('ntfyOn').checked = !!ph.ntfyOn; $('ntfyTopic').value = ph.ntfyTopic || '';
  $('phUpdates').checked = !!ph.updates;
  ['waRes', 'ntfyRes'].forEach(id => { $(id).hidden = true; });
  phoneBoxes();
  $('updStatus').textContent = updateText(current);
  $('settings').showModal();
}

$('addSite').onclick = () => addRow();
$('updCheck').onclick = () => window.sm.checkUpdates();
$('uptTest').onclick = async () => {
  $('uptTest').disabled = true; $('uptRes').hidden = false; $('uptRes').className = 'tres'; $('uptRes').textContent = 'Testing…';
  try { showResult($('uptRes'), await window.sm.testUptime($('uptimeKey').value)); } catch (err) { showResult($('uptRes'), { ok: false, text: err.message }); }
  $('uptTest').disabled = false;
};
$('settingsForm').addEventListener('submit', async e => {
  if (!e.submitter || e.submitter.value !== 'save') return;
  const sites = [...document.querySelectorAll('.siterow')].map(r => {
    const domain = r.querySelector('.sdomain').value.trim();
    const key = r.querySelector('.skey').value.trim();
    const sameSite = r.dataset.orig && r.dataset.orig.toLowerCase() === domain.toLowerCase();
    return { name: r.querySelector('.sname').value.trim(), domain, key: key || (sameSite ? undefined : '') };
  }).filter(s => s.domain);
  const uk = $('uptimeKey').value.trim();
  const ps = await window.sm.saveSettings({
    sites, intervalMin: $('interval').value, hub: $('hub').value,
    minimizeToTray: $('minTray').checked,
    phone: { waOn: $('waOn').checked, waPhone: $('waPhone').value, waKey: $('waKey').value.trim() || undefined, ntfyOn: $('ntfyOn').checked, ntfyTopic: $('ntfyTopic').value.trim(), updates: $('phUpdates').checked },
    uptimeKey: uk || undefined, aiKey: $('aiKey').value.trim() || undefined, aiModel: $('aiModel').value, notify: $('notify').checked, startAtLogin: $('startAtLogin').checked
  });
  draw(ps);
});

window.sm.onState(draw);
window.sm.get().then(ps => {
  draw(ps);
  if (!ps.cfg.sites.some(s => s.hasKey)) setTimeout(openSettings, 500);
});
setInterval(() => { if (current) draw(current); }, 60000); // keep "x min ago" fresh

/* ---------- AI settings ---------- */
function aiSettings() {
  const c = current.cfg;
  $('aiOn').hidden = !c.ai; $('aiOff').hidden = !!c.ai;
  $('aiStatus').textContent = c.ai ? (c.aiVia === 'key' ? '✓ Using a pasted OpenRouter API key' : '✓ Signed in to OpenRouter') : '';
  $('aiKey').value = '';
  $('aiModel').value = c.aiModel || 'openrouter/auto';
  $('aiRes').hidden = true;
}
$('aiSignIn').onclick = async () => {
  $('aiSignIn').disabled = true;
  $('aiRes').hidden = false; $('aiRes').className = 'tres'; $('aiRes').textContent = 'Your browser has opened OpenRouter. Sign in and click Authorize, then come back here…';
  const r = await window.sm.aiSignIn();
  $('aiSignIn').disabled = false;
  current = await window.sm.get();
  aiSettings();
  showResult($('aiRes'), r);
};
$('aiSignOut').onclick = async () => { current = await window.sm.aiSignOut(); aiSettings(); };
const aiTest = async key => {
  $('aiRes').hidden = false; $('aiRes').className = 'tres'; $('aiRes').textContent = 'Testing…';
  showResult($('aiRes'), await window.sm.aiTest(key));
};
$('aiTestBtn').onclick = () => aiTest($('aiKey').value);
$('aiTestOn').onclick = () => aiTest('');

/* ---------- Ask AI chat ---------- */
let chat = null;

function md(text) {
  const e = SMDash.esc;
  const blocks = String(text).split(/```[a-z]*\n?/);
  return blocks.map((b, n) => {
    if (n % 2) return `<pre>${e(b.replace(/\n$/, ''))}</pre>`;
    const inline = t => e(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    const out = []; let list = null;
    for (const line of b.split('\n')) {
      const ol = line.match(/^\s*\d+[.)]\s+(.*)/), ul = line.match(/^\s*[-*•]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
      if (ol || ul) {
        const tag = ol ? 'ol' : 'ul';
        if (!list || list.tag !== tag) { if (list) out.push(`</${list.tag}>`); out.push(`<${tag}>`); list = { tag }; }
        out.push(`<li>${inline((ol || ul)[1])}</li>`);
        continue;
      }
      if (list) { out.push(`</${list.tag}>`); list = null; }
      if (h) out.push(`<p><b>${inline(h[1])}</b></p>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push(`</${list.tag}>`);
    return out.join('');
  }).join('');
}

function drawChat(thinking) {
  $('aiLog').innerHTML = chat.messages.map((m, n) => n === 0 ? '' : `<div class="msg ${m.role}">${m.role === 'assistant' ? md(m.content) + (m.model ? `<div class="model">${SMDash.esc(m.model)}</div>` : '') : SMDash.esc(m.content)}</div>`).join('')
    + (chat.error ? `<div class="msg err">${SMDash.esc(chat.error)}</div>` : '')
    + (thinking ? '<div class="typing">Thinking…</div>' : '');
  $('aiLog').scrollTop = $('aiLog').scrollHeight;
  $('aiSend').disabled = !!thinking;
}

async function sendChat() {
  chat.error = null;
  drawChat(true);
  const r = await window.sm.aiAsk(chat.domain, chat.issue, chat.messages.map(({ role, content }) => ({ role, content })));
  if (r.ok) chat.messages.push({ role: 'assistant', content: r.text, model: r.model });
  else chat.error = r.text;
  drawChat(false);
}

function openAsk(domain, issueId) {
  if (!current.cfg.ai) { openSettings(); setTimeout(() => { $('aiSignIn').scrollIntoView({ block: 'center' }); $('aiSignIn').focus(); }, 100); return; }
  const site = current.snapshot.sites.find(s => s.domain === domain);
  const issue = site && SMIssues.forSite(site).find(i => i.id === issueId);
  const title = issue ? issue.title : issueId;
  chat = { domain, issue: issueId, messages: [{ role: 'user', content: `Help me fix "${title}" on ${domain}.${issue && issue.detail ? ' What Site Monitor found: ' + issue.detail + '.' : ''} Give me the exact steps for my site.` }] };
  $('aiTitle').textContent = 'Ask AI: ' + title;
  $('aiSub').textContent = site ? `${site.name} · ${domain}` : domain;
  $('aiInput').value = '';
  $('ai').showModal();
  sendChat();
}
$('aiClose').onclick = () => $('ai').close();
$('aiForm').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('aiInput').value.trim();
  if (!q || !chat || $('aiSend').disabled) return;
  chat.messages.push({ role: 'user', content: q });
  $('aiInput').value = '';
  sendChat();
});
$('aiInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('aiForm').requestSubmit(); } });

/* ---------- phone alerts ---------- */
function phoneBoxes() { $('waBox').hidden = !$('waOn').checked; $('ntfyBox').hidden = !$('ntfyOn').checked; }
$('waOn').onchange = phoneBoxes; $('ntfyOn').onchange = phoneBoxes;
async function runTest(btn, res, fn) {
  btn.disabled = true; res.hidden = false; res.className = 'tres'; res.textContent = 'Sending a test message…';
  try { showResult(res, await fn()); } catch (e) { showResult(res, { ok: false, text: e.message }); }
  btn.disabled = false;
}
$('waTest').onclick = () => runTest($('waTest'), $('waRes'), () => window.sm.testWhatsapp($('waPhone').value, $('waKey').value));
$('ntfyTest').onclick = () => runTest($('ntfyTest'), $('ntfyRes'), () => window.sm.testNtfy($('ntfyTopic').value));
$('ntfyCopy').onclick = () => { try { navigator.clipboard.writeText($('ntfyTopic').value); $('ntfyCopy').textContent = 'Copied'; setTimeout(() => { $('ntfyCopy').textContent = 'Copy'; }, 1500); } catch (e) {} };
