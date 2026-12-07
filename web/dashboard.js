/* Shared dashboard renderer: used by the Windows app and the hub site's admin page. */
(function () {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = d => esc(d).replace(/[^a-z0-9.\-]/gi, '');

  function ago(t) {
    if (!t) return 'never';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }
  function dur(ms) {
    const s = Math.round(ms / 1000);
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 86400) return (s / 3600).toFixed(1) + ' h';
    return (s / 86400).toFixed(1) + ' d';
  }
  const speedColor = ms => ms == null ? '#8B97A6' : ms < 800 ? '#3DD68C' : ms < 2000 ? '#F5B94A' : '#FF6B6B';
  const gradeColor = g => ({ A: ['#3DD68C', 'rgba(61,214,140,.15)'], B: ['#5EE6C8', 'rgba(94,230,200,.15)'], C: ['#F5B94A', 'rgba(245,185,74,.15)'], D: ['#FF9F5A', 'rgba(255,159,90,.15)'], F: ['#FF6B6B', 'rgba(255,107,107,.15)'] }[g] || ['#8B97A6', 'rgba(139,151,166,.15)']);

  /* Semicircle response-time meter, 0–3000 ms */
  function gauge(ms, down) {
    const max = 3000, v = down || ms == null ? 0 : Math.min(ms, max) / max;
    const R = 60, cx = 75, cy = 78, a0 = Math.PI, a1 = Math.PI * (1 - v);
    const pt = a => [cx + R * Math.cos(a), cy - R * Math.sin(a)];
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1), [xe, ye] = pt(0);
    const col = down ? '#FF6B6B' : speedColor(ms);
    const label = down ? 'DOWN' : ms == null ? '—' : ms + '';
    return `<svg class="gauge" viewBox="0 0 150 90" role="img" aria-label="Response time ${esc(label)} ms">
      <path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${xe} ${ye}" stroke="#232D39" stroke-width="12" fill="none" stroke-linecap="round"/>
      ${v > 0 ? `<path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="${col}" stroke-width="12" fill="none" stroke-linecap="round"/>` : ''}
      <text x="75" y="72" text-anchor="middle" fill="${col}" font-size="${down ? 20 : 24}" font-weight="700" font-family="Cascadia Mono,Consolas,monospace">${esc(label)}</text>
      <text x="75" y="88" text-anchor="middle" fill="#8B97A6" font-size="10" letter-spacing="1">${down ? 'NO RESPONSE' : 'MS RESPONSE'}</text>
    </svg>`;
  }

  /* 24 h response-time sparkline with red ticks for failed checks */
  /* Time label: "3:12 pm", or "Yesterday 9:40 pm" for an earlier day. */
  function clock(t) {
    const d = new Date(t), now = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return time;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    return (d.toDateString() === y.toDateString() ? 'Yesterday ' : d.toLocaleDateString([], { weekday: 'short' }) + ' ') + time;
  }

  function spark(history) {
    const h = (history || []).filter(p => p[0] > Date.now() - 86400000);
    if (h.length < 2) return `<div class="note">Response-time history appears after a few checks.</div>`;
    const W = 400, H = 46, now = Date.now(), t0 = now - 86400000;
    const ok = h.filter(p => p[1] != null);
    const vals = ok.map(p => p[1]);
    const max = Math.max(500, ...vals) * 1.1;
    const X = t => ((t - t0) / 86400000 * W).toFixed(1), Y = v => (H - 2 - (v / max) * (H - 6)).toFixed(1);
    const pts = ok.map(p => `${X(p[0])},${Y(p[1])}`).join(' ');
    const first = ok[0], last = ok[ok.length - 1];
    const area = pts && first ? `<polygon points="${X(first[0])},${H} ${pts} ${X(last[0])},${H}" fill="#5EE6C8" opacity=".10"/>` : '';
    const downs = h.filter(p => !p[2]).map(p => `<rect x="${X(p[0])}" y="0" width="3" height="${H}" fill="#FF6B6B" opacity=".75"/>`).join('');
    const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    const peak = ok.reduce((m, p) => (!m || p[1] > m[1] ? p : m), null);
    const fails = h.filter(p => !p[2]).length;
    // hour marks every 6 hours, on the hour
    const ticks = [];
    const t = new Date(t0); t.setMinutes(0, 0, 0); t.setHours(t.getHours() + 1);
    for (let x = t.getTime(); x < now - 3600000; x += 3600000) if (new Date(x).getHours() % 6 === 0) ticks.push(x);
    const pct = x => ((x - t0) / 86400000 * 100).toFixed(2);
    const axis = ticks.map(x => `<span style="left:${pct(x)}%">${esc(new Date(x).toLocaleTimeString([], { hour: 'numeric' }))}</span>`).join('') + '<span class="nowlbl" style="left:100%">now</span>';
    const data = esc(JSON.stringify(h.map(p => [p[0], p[1], p[2]])));
    return `<div class="sparkwrap" data-t0="${t0}" data-h="${data}"><div class="k"><span>Last 24 h${fails ? ` · <span style="color:#FF6B6B">${fails} failed check${fails > 1 ? 's' : ''}</span>` : ''}</span><span class="mono">avg ${avg ?? '—'} ms · peak ${peak ? peak[1] + ' ms at ' + esc(clock(peak[0])) : '—'}</span></div>
      <div class="sparkplot"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${area}<polyline points="${pts}" fill="none" stroke="#5EE6C8" stroke-width="1.6" vector-effect="non-scaling-stroke"/>${downs}</svg>
        <div class="sguide" hidden></div><div class="stip" hidden></div></div>
      <div class="saxis">${axis}</div></div>`;
  }

  function pill(s) {
    if (s.status === 'up') return `<span class="pill ok">● Up</span>`;
    if (s.status === 'down') return `<span class="pill bad">● Down</span>`;
    return `<span class="pill unk">● Checking</span>`;
  }

  /* ---------- helpers shared by the overview card and the site view ---------- */
  const SEV = { high: ['High', '#FF6B6B', 'rgba(255,107,107,.14)'], medium: ['Medium', '#F5B94A', 'rgba(245,185,74,.14)'], low: ['Low', '#5EE6C8', 'rgba(94,230,200,.12)'], info: ['Set up', '#8B97A6', 'rgba(139,151,166,.14)'] };

  function adminBase(s) {
    const u = s.wp && s.wp.adminUrl;
    if (u && /^https:\/\/[^\s"'<>]+update-core\.php$/.test(u)) return u.replace(/update-core\.php$/, '');
    return `https://${host(s.domain)}/wp-admin/`;
  }
  function wpLink(s, kind) {
    const b = adminBase(s);
    return { updates: [b + 'update-core.php', 'Open WordPress updates'], admin: [b, 'Open WordPress admin'],
      wordfence: [b + 'admin.php?page=WordfenceOptions', 'Open Wordfence options'], 'wordfence-ls': [b + 'admin.php?page=WFLS', 'Open Wordfence Login Security'] }[kind];
  }

  /* Current issues split by what the user has done with them. */
  function issueGroups(s) {
    const I = window.SMIssues;
    const states = s.issueStates || {};
    const cur = I ? I.forSite(s) : [];
    const curIds = new Set(cur.map(i => i.id));
    const open = [], ignored = [];
    for (const i of cur) { const st = states[i.id]; (st && st.status === 'ignored' ? ignored : open).push({ ...i, state: st || null }); }
    const fixed = Object.entries(states).filter(([id, st]) => st.status === 'fixed' && !curIds.has(id) && I && I.GUIDES[id])
      .map(([id, st]) => ({ id, ...I.GUIDES[id], state: st }));
    return { open, ignored, fixed };
  }

  function hm(t) { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
  function downStrip(s) {
    if (s.status !== 'down') return '';
    return `<div class="downbar" role="alert"><div class="dtitle">● SITE DOWN${s.since ? ` · for ${esc(dur(Date.now() - s.since))}` : ''}</div>
      <div class="dsub">${s.since ? 'Since ' + esc(hm(s.since)) + ' · ' : ''}${esc(s.error || 'No response')}</div></div>`;
  }

  function overview(s) {
    const down = s.status === 'down';
    const sec = s.security;
    const [gc, gbg] = gradeColor(sec && sec.grade);
    const sslTxt = sec && sec.sslDays != null ? `${sec.sslDays} d` : '—';
    const sslCls = sec && sec.sslDays != null && sec.sslDays <= 14 ? 'err' : '';
    const uptime = s.robot && s.robot.uptime30 != null ? { v: s.robot.uptime30.toFixed(2) + '%', k: 'Uptime 30 d (24/7)' } : { v: s.uptime24 != null ? s.uptime24.toFixed(2) + '%' : '—', k: 'Uptime 24 h' };
    return `${downStrip(s)}
      <div class="meter">${gauge(s.ms, down)}
        <div class="stats">
          <div class="stat"><div class="v mono">${esc(uptime.v)}</div><div class="k">${esc(uptime.k)}</div></div>
          <div class="stat"><div class="v"><span class="grade" style="color:${gc};background:${gbg}">${esc(sec ? sec.grade : '–')}</span><span class="mono" style="font-size:13px;color:#8B97A6">${sec ? esc(sec.score) : ''}</span></div><div class="k">Security grade</div></div>
          <div class="stat"><div class="v mono ${sslCls}">${esc(sslTxt)}</div><div class="k">SSL expires in</div></div>
          <div class="stat"><div class="v mono">${s.code ? esc(s.code) : '—'}</div><div class="k">HTTP status</div></div>
        </div></div>
      ${spark(s.history)}`;
  }

  function events(s) {
    return (s.robot && s.robot.outages && s.robot.outages.length)
      ? `<div><h3>Recent outages</h3><ul>${s.robot.outages.map(o => `<li><span>${esc(new Date(o.t).toLocaleString())}</span><span class="ver">${esc(dur(o.dur * 1000))}</span></li>`).join('')}</ul></div>`
      : (s.events && s.events.length ? `<div><h3>Recent events</h3><ul>${s.events.slice(0, 3).map(e => `<li><span>${e.type === 'down' ? '<span class="err">Went down</span>' : '<span class="good">Recovered</span>'}${e.detail ? ' · ' + esc(e.detail) : ''}</span><span class="ver">${esc(new Date(e.t).toLocaleString())}</span></li>`).join('')}</ul></div>` : '');
  }

  /* ---------- overview card ---------- */
  function card(s) {
    const g = issueGroups(s);
    const counts = ['high', 'medium', 'low', 'info'].map(k => [k, g.open.filter(i => i.sev === k).length]).filter(([, n]) => n);
    const reopened = g.open.filter(i => i.state && i.state.status === 'reopened').length;
    const summary = g.open.length
      ? `<div class="isum"><div><h3 style="margin:0 0 6px">${g.open.length} issue${g.open.length > 1 ? 's' : ''} to look at</h3>
          <div class="chips">${counts.map(([k, n]) => `<span class="chip" style="color:${SEV[k][1]};background:${SEV[k][2]}">${n} ${esc(SEV[k][0].toLowerCase())}</span>`).join('')}${reopened ? `<span class="chip" style="color:#FF6B6B;background:rgba(255,107,107,.14)">${reopened} still failing</span>` : ''}</div></div>
          <span class="go">View fixes →</span></div>`
      : `<div class="isum ok-sum"><div class="good">✓ No issues found${g.ignored.length ? ` · ${g.ignored.length} ignored` : ''}</div><span class="go">Details →</span></div>`;
    const updLine = s.wp ? `<div class="note">WordPress ${esc(s.wp.version)} · PHP ${esc(s.wp.php)} · ${s.wp.plugins} plugins · ${s.wp.updates.length ? `<span style="color:#F5B94A">${s.wp.updates.length} update${s.wp.updates.length > 1 ? 's' : ''} waiting</span>` : 'up to date'}</div>` : '';
    return `<article class="card clickable ${s.status === 'down' ? 'down' : ''}" data-open="${host(s.domain)}" tabindex="0" aria-label="Open ${esc(s.name)}"${dragOn ? ' draggable="true"' : ''}>
      <div class="top"><div><div class="name">${esc(s.name)}</div><div class="dom"><a href="https://${host(s.domain)}" target="_blank" rel="noopener" draggable="false">${esc(s.domain)}</a></div></div><div style="display:flex;gap:8px;align-items:center">${pill(s)}${dragOn ? '<span class="grip" title="Drag to reorder" aria-hidden="true">⠿</span>' : ''}</div></div>
      ${overview(s)}${updLine}${summary}
      <div class="foot"><span>${s.busy ? 'Checking now…' : 'Checked ' + esc(ago(s.checkedAt))}</span><a href="${esc(wpLink(s, 'updates')[0])}" target="_blank" rel="noopener">Open WordPress updates →</a></div>
    </article>`;
  }

  /* ---------- issue card ---------- */
  let askOn = false, dragOn = false;
  function issueCard(s, i, can) {
    const [sevName, col, bg] = SEV[i.sev];
    const st = i.state && i.state.status;
    let chip = '';
    if (st === 'resolved') chip = `<span class="chip" style="color:#5EE6C8;background:rgba(94,230,200,.12)">${s.busy ? 'Checking your fix…' : 'Marked resolved · waiting for check'}</span>`;
    if (st === 'reopened') chip = `<span class="chip" style="color:#FF6B6B;background:rgba(255,107,107,.14)">Still failing after your fix</span>`;
    if (st === 'ignored') chip = `<span class="chip" style="color:#8B97A6;background:rgba(139,151,166,.14)">Ignored</span>`;
    const link = i.link ? wpLink(s, i.link) : null;
    const updList = i.id === 'updates' && s.wp ? `<ul class="ulist">${s.wp.updates.map(u => `<li><span>${esc(u.name)}</span><span class="ver mono">${esc(u.from)} → <b>${esc(u.to)}</b></span></li>`).join('')}</ul>` : '';
    let btns = '';
    if (can) {
      if (st === 'ignored') btns = `<button data-act="open" data-issue="${esc(i.id)}">Restore</button>`;
      else btns = `<button class="primary" data-act="resolved" data-issue="${esc(i.id)}" ${s.busy ? 'disabled' : ''}>${st === 'reopened' ? 'I\'ve fixed it – check again' : 'Mark as resolved'}</button>
        <button data-act="ignored" data-issue="${esc(i.id)}">Ignore</button>`;
      btns += `<button data-act="check" ${s.busy ? 'disabled' : ''} title="Run this site's checks again now">${s.busy ? 'Checking…' : 'Check again'}</button>`;
      if (askOn) btns += `<button class="ask" data-act="ask" data-issue="${esc(i.id)}" title="Get advice for this site from AI">✦ Ask AI</button>`;
    }
    return `<article class="icard" style="border-top:3px solid ${col}">
      <div class="ihead"><span class="chip" style="color:${col};background:${bg}">${esc(sevName)}</span>${chip}</div>
      <h4 class="ititle">${esc(i.title)}</h4>
      ${i.detail ? `<div class="idetail">${esc(i.detail)}</div>` : ''}${updList}
      <p class="iwhy"><b>Why it matters:</b> ${esc(i.why)}</p>
      <details ${st === 'ignored' ? '' : 'open'}><summary><h3 style="margin:0">How to fix</h3></summary>
        <ol class="steps">${i.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        ${i.code ? `<div class="code"><pre class="mono">${esc(i.code)}</pre><button data-copy="${esc(i.code)}">Copy</button></div>` : ''}
      </details>
      <div class="iact">${btns}${link ? `<a href="${esc(link[0])}" target="_blank" rel="noopener">${esc(link[1])} →</a>` : ''}</div>
    </article>`;
  }

  /* ---------- site view ---------- */
  function detail(s, can) {
    const g = issueGroups(s);
    const passed = s.security ? s.security.checks.filter(c => c.pass) : [];
    return `<div class="dview">
      <div class="dhead">
        <div style="display:flex;gap:14px;align-items:center"><button data-back aria-label="Back to all sites">← All sites</button>
          <div><div class="name" style="font-size:22px">${esc(s.name)}</div><div class="dom"><a href="https://${host(s.domain)}" target="_blank" rel="noopener">${esc(s.domain)}</a></div></div>${pill(s)}</div>
        ${can ? `<button class="primary" data-act="check" ${s.busy ? 'disabled' : ''}>${s.busy ? 'Checking…' : 'Check this site again'}</button>` : ''}
      </div>
      <div class="dtop card">${overview(s)}
        <div class="foot"><span>${s.busy ? 'Checking now…' : 'Checked ' + esc(ago(s.checkedAt))}${s.security ? ' · security check ' + esc(ago(s.security.at)) : ''}</span>${s.wp ? `<span>WordPress ${esc(s.wp.version)} · PHP ${esc(s.wp.php)} · ${s.wp.plugins} plugins (${s.wp.activePlugins} active)</span>` : ''}</div>
      </div>
      <h2 class="sect">${g.open.length ? `Issues to fix <span class="count">${g.open.length}</span>` : 'Issues to fix'}</h2>
      ${g.open.length ? `<section class="igrid">${g.open.map(i => issueCard(s, i, can)).join('')}</section>` : `<div class="empty good" style="padding:28px">✓ Nothing to fix on this site right now.</div>`}
      ${g.fixed.length ? `<h2 class="sect">Fixed recently</h2><ul class="flist">${g.fixed.map(i => `<li><span><span class="good">✓</span> ${esc(i.title)}</span><span class="ver">confirmed ${esc(ago(i.state.at))}</span></li>`).join('')}</ul>` : ''}
      ${g.ignored.length ? `<details class="more"><summary><h2 class="sect" style="margin:0">Ignored <span class="count">${g.ignored.length}</span></h2></summary><section class="igrid" style="margin-top:12px">${g.ignored.map(i => issueCard(s, i, can)).join('')}</section></details>` : ''}
      ${passed.length ? `<details class="more"><summary><h2 class="sect" style="margin:0">Passed checks <span class="count">${passed.length}</span></h2></summary><ul class="flist" style="margin-top:8px">${passed.map(c => `<li><span><span class="good">✓</span> ${esc(c.label)}</span><span class="ver">${esc(c.detail)}</span></li>`).join('')}</ul></details>` : ''}
      ${events(s)}
    </div>`;
  }

  function tiles(sites) {
    const known = sites.filter(s => s.status !== 'unknown');
    const up = sites.filter(s => s.status === 'up').length;
    const ms = sites.filter(s => s.status === 'up' && s.ms != null).map(s => s.ms);
    const avg = ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : null;
    const connected = sites.filter(s => s.wp);
    const upd = connected.reduce((n, s) => n + s.wp.updates.length, 0);
    const issues = sites.reduce((n, s) => n + issueGroups(s).open.filter(i => i.sev !== 'info').length, 0);
    const secs = sites.filter(s => s.security);
    const avgScore = secs.length ? Math.round(secs.reduce((a, s) => a + s.security.score, 0) / secs.length) : null;
    const ssl = sites.filter(s => s.security && s.security.sslDays != null).map(s => s.security.sslDays);
    const minSsl = ssl.length ? Math.min(...ssl) : null;
    const t = [
      [`${up}<small> / ${sites.length}</small>`, 'Sites up', known.length && up < known.length ? '#FF6B6B' : '#3DD68C'],
      [avg != null ? `${avg}<small> ms</small>` : '—', 'Avg response', speedColor(avg)],
      [String(issues), 'Issues to fix', issues ? '#F5B94A' : '#3DD68C'],
      [connected.length ? String(upd) : '—', connected.length ? (connected.length < sites.length ? `Updates waiting · ${connected.length} of ${sites.length} sites connected` : 'Updates waiting') : 'Updates · no sites connected', !connected.length ? '#8B97A6' : upd ? '#F5B94A' : '#3DD68C'],
      [avgScore != null ? `${avgScore}<small> / 100</small>` : '—', 'Avg security score', avgScore == null ? '#E6EAF0' : avgScore >= 80 ? '#3DD68C' : avgScore >= 65 ? '#F5B94A' : '#FF6B6B'],
      [minSsl != null ? `${minSsl}<small> days</small>` : '—', 'Soonest SSL expiry', minSsl != null && minSsl <= 14 ? '#FF6B6B' : '#E6EAF0']
    ];
    return `<section class="tiles">${t.map(([n, l, c]) => `<div class="tile"><div class="n mono" style="color:${c}">${n}</div><div class="l">${esc(l)}</div></div>`).join('')}</section>`;
  }

  /* opts: { subtitle, actionsHtml, notices:[{text,kind}], liveOff,
             onCheckSite(domain), onSetIssue(domain, id, status) }  – without handlers the view is read-only */
  function render(root, snap, opts = {}) {
    root._sm = { snap, opts };
    if (root._dragging) { root._pending = true; return; } // redraw after the drop
    bind(root);
    const sites = (snap && snap.sites) || [];
    const sel = root.dataset.sel ? sites.find(s => s.domain === root.dataset.sel) : null;
    if (root.dataset.sel && !sel) delete root.dataset.sel;
    const can = !!(opts.onSetIssue && opts.onCheckSite);
    askOn = !!opts.onAskAI;
    dragOn = !!opts.onReorder;
    const down = sites.filter(s => s.status === 'down');
    const notices = (opts.notices || []).slice();
    const downHtml = down.map(s => `<div class="downalert" data-open="${host(s.domain)}" role="alert" tabindex="0">
        <span class="dot"></span><div style="flex:1"><b>${esc(s.name)} is DOWN</b> · ${esc(s.domain)}<div class="dsub">${s.since ? `Down for ${esc(dur(Date.now() - s.since))}, since ${esc(hm(s.since))}` : 'Not responding'} · ${esc(s.error || 'No response')}</div></div><span class="go">View →</span></div>`).join('');
    const recovered = sites.filter(s => s.status === 'up' && s.lastRecovery && Date.now() - s.lastRecovery.t < 3600000)
      .map(s => `<div class="alert ok-alert" role="status">✓ ${esc(s.name)} is back up · recovered at ${esc(hm(s.lastRecovery.t))}${s.lastRecovery.downFor ? ` after ${esc(dur(s.lastRecovery.downFor))} down` : ''}</div>`).join('');
    // keep open/closed state of collapsible sections across refreshes
    const openKeys = new Set([...root.querySelectorAll('details')].map((d, n) => (d.open ? 'o' : 'c') + n));
    const hadDetails = root.querySelectorAll('details').length;
    const wasSel = root._lastSel;
    root.classList.add('smd');
    root.innerHTML = `<div class="wrap">
      <header class="hdr"><div class="brand"><div class="logo"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#5EE6C8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg></div>
        <div><h1>Site Monitor</h1><div class="sub"><span class="live ${opts.liveOff ? 'off' : ''}"></span>${opts.subtitle || ''}</div></div></div>
        <div>${opts.actionsHtml || ''}</div></header>
      ${opts.topHtml || ''}${downHtml}${recovered}
      ${notices.map(n => `<div class="alert ${n.kind === 'bad' ? '' : 'info'}" role="alert">${esc(n.text)}</div>`).join('')}
      ${sel ? detail(sel, can) : `${tiles(sites)}
      ${sites.length ? `<section class="grid">${sites.map(card).join('')}</section>` : `<div class="empty">No sites yet. Add them in Settings.</div>`}`}
    </div>`;
    const ds = root.querySelectorAll('details');
    if (wasSel === (sel && sel.domain) && hadDetails === ds.length) ds.forEach((d, n) => { d.open = openKeys.has('o' + n); });
    if (wasSel !== (sel && sel.domain)) window.scrollTo(0, 0);
    root._lastSel = sel && sel.domain;
  }

  function bind(root) {
    if (root._smBound) return;
    root._smBound = true;
    const rerender = () => render(root, root._sm.snap, root._sm.opts);
    root.addEventListener('click', e => {
      const t = e.target;
      const copy = t.closest('[data-copy]');
      if (copy) { try { navigator.clipboard.writeText(copy.dataset.copy); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); } catch (err) {} return; }
      if (t.closest('[data-back]')) { delete root.dataset.sel; rerender(); return; }
      const act = t.closest('[data-act]');
      if (act) {
        const o = root._sm.opts, d = root.dataset.sel;
        if (act.dataset.act === 'check' && o.onCheckSite) o.onCheckSite(d);
        else if (act.dataset.act === 'ask') { if (o.onAskAI) o.onAskAI(d, act.dataset.issue); }
        else if (o.onSetIssue) o.onSetIssue(d, act.dataset.issue, act.dataset.act);
        return;
      }
      if (t.closest('a,button,summary,input,select,textarea')) return;
      const c = t.closest('[data-open]');
      if (c) { root.dataset.sel = c.dataset.open; rerender(); }
    });
    /* chart hover: exact time and response for the nearest check */
    root.addEventListener('mousemove', e => {
      const plot = e.target.closest && e.target.closest('.sparkplot');
      if (!plot) return;
      const wrap = plot.parentNode;
      if (!wrap._pts) { try { wrap._pts = JSON.parse(wrap.dataset.h); } catch (err) { wrap._pts = []; } }
      const r = plot.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const t0 = +wrap.dataset.t0, at = t0 + frac * 86400000;
      let best = null;
      for (const p of wrap._pts) if (!best || Math.abs(p[0] - at) < Math.abs(best[0] - at)) best = p;
      if (!best) return;
      const x = (best[0] - t0) / 86400000 * r.width;
      const tip = plot.querySelector('.stip'), guide = plot.querySelector('.sguide');
      tip.innerHTML = `<b>${esc(clock(best[0]))}</b> · ${best[2] ? esc(best[1]) + ' ms' : '<span style="color:#FF6B6B">failed – no response</span>'}`;
      tip.hidden = false; guide.hidden = false;
      guide.style.left = x + 'px';
      const w = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(0, x - w / 2), r.width - w) + 'px';
    });
    root.addEventListener('mouseout', e => {
      const plot = e.target.closest && e.target.closest('.sparkplot');
      if (plot && !plot.contains(e.relatedTarget)) { plot.querySelector('.stip').hidden = true; plot.querySelector('.sguide').hidden = true; }
    });

    /* drag to reorder overview cards */
    root.addEventListener('dragstart', e => {
      const c = e.target.closest && e.target.closest('.grid > [data-open][draggable]');
      if (!c) return;
      root._dragging = c; c.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', c.dataset.open); } catch (err) {}
    });
    root.addEventListener('dragover', e => {
      const d = root._dragging; if (!d) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const t = e.target.closest && e.target.closest('.grid > [data-open]');
      if (!t || t === d) return;
      const r = t.getBoundingClientRect();
      const after = (e.clientX - r.left) / r.width + (e.clientY - r.top) / r.height > 1;
      if (after ? t.nextElementSibling !== d : t.previousElementSibling !== d) t.parentNode.insertBefore(d, after ? t.nextElementSibling : t);
    });
    root.addEventListener('drop', e => { if (root._dragging) e.preventDefault(); });
    root.addEventListener('dragend', () => {
      const d = root._dragging; if (!d) return;
      d.classList.remove('dragging');
      root._dragging = null;
      const order = [...root.querySelectorAll('.grid > [data-open]')].map(x => x.dataset.open);
      const o = root._sm.opts, before = ((root._sm.snap && root._sm.snap.sites) || []).map(x => x.domain);
      if (o.onReorder && order.join() !== before.join()) {
        const by = Object.fromEntries(root._sm.snap.sites.map(x => [x.domain, x]));
        root._sm.snap = { ...root._sm.snap, sites: order.map(dm => by[dm]).filter(Boolean) };
        o.onReorder(order);
      }
      if (root._pending || o.onReorder) { root._pending = false; rerender(); }
    });

    root.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('[data-open]')) { root.dataset.sel = e.target.dataset.open; rerender(); }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && root.dataset.sel && !document.querySelector('dialog[open]')) { delete root.dataset.sel; rerender(); }
    });
  }

  window.SMDash = { render, esc, ago };
})();
