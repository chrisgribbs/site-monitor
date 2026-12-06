'use strict';
const $ = id => document.getElementById(id);
let current = null;

function draw(ps) {
  current = ps;
  const snap = ps.snapshot;
  const notices = [];
  if (!snap.online) notices.push({ text: 'This PC has no internet connection, so checks are paused. Your sites have not been marked down.', kind: 'info' });
  if (ps.syncError) notices.push({ text: 'Online dashboard not updated: ' + ps.syncError, kind: 'info' });
  if (ps.uptimeError) notices.push({ text: ps.uptimeError, kind: 'info' });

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
    actionsHtml: `<div class="actions">${ps.update && ps.update.status === 'ready' ? `<button id="updBtn" class="primary">Restart to update to ${SMDash.esc(ps.update.version)}</button>` : ''}<button id="checkBtn" ${ps.running ? 'disabled' : ''}>${ps.running ? 'Checking…' : 'Check now'}</button><button id="setBtn">Settings</button></div>`
  });
  $('checkBtn').onclick = () => window.sm.checkNow();
  $('setBtn').onclick = openSettings;
  if ($('updBtn')) $('updBtn').onclick = () => window.sm.installUpdate();
}

function addRow(s = {}) {
  const row = $('siteRow').content.firstElementChild.cloneNode(true);
  row.querySelector('.sname').value = s.name || '';
  row.querySelector('.sdomain').value = s.domain || '';
  row.querySelector('.skey').placeholder = s.hasKey ? 'Key saved – leave empty to keep' : 'Reporter key (Tools → Site Status Reporter)';
  row.dataset.orig = s.domain || '';
  row.querySelector('.del').onclick = () => { row.remove(); fillHub(); };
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
  $('settings').showModal();
}

$('addSite').onclick = () => addRow();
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
    uptimeKey: uk || undefined, notify: $('notify').checked, startAtLogin: $('startAtLogin').checked
  });
  draw(ps);
});

window.sm.onState(draw);
window.sm.get().then(ps => {
  draw(ps);
  if (!ps.cfg.sites.some(s => s.hasKey)) setTimeout(openSettings, 500);
});
setInterval(() => { if (current) draw(current); }, 60000); // keep "x min ago" fresh
