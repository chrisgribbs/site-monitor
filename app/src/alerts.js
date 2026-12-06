'use strict';
// Phone alerts: WhatsApp (via the free CallMeBot personal API) and ntfy push notifications.
const crypto = require('crypto');

const CALLMEBOT = process.env.SM_CALLMEBOT_URL || 'https://api.callmebot.com/whatsapp.php'; // override only for testing
const NTFY = process.env.SM_NTFY_URL || 'https://ntfy.sh';

const cleanPhone = p => String(p || '').replace(/[^\d+]/g, '');
const newTopic = () => 'site-monitor-' + crypto.randomBytes(9).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toLowerCase();

async function whatsapp(phone, key, text) {
  phone = cleanPhone(phone);
  if (!/^\+?\d{8,15}$/.test(phone)) return { ok: false, text: 'Enter your WhatsApp number with country code, e.g. +61 412 345 678.' };
  if (!key) return { ok: false, text: 'Enter the API key CallMeBot sent you on WhatsApp.' };
  try {
    const url = `${CALLMEBOT}?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(key)}&source=sitemonitor`;
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 30000);
    const r = await fetch(url, { signal: c.signal }).finally(() => clearTimeout(t));
    const body = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r.ok || /invalid|error|not (yet )?activated|wrong/i.test(body)) return { ok: false, text: 'CallMeBot said: ' + (body.slice(0, 160) || 'error ' + r.status) };
    return { ok: true, text: 'Sent – check WhatsApp (it can take up to a minute).' };
  } catch (e) { return { ok: false, text: 'Could not reach CallMeBot: ' + (e.name === 'AbortError' ? 'timed out' : (e.cause && e.cause.code) || e.message) }; }
}

async function ntfy(topic, title, text, urgent) {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(String(topic || ''))) return { ok: false, text: 'The ntfy topic should be 6–64 letters, numbers, - or _.' };
  try {
    const r = await fetch(`${NTFY}/${topic}`, {
      method: 'POST', body: text,
      headers: { Title: title.replace(/[^\x20-\x7E]/g, ''), Priority: urgent ? '5' : '3', Tags: urgent ? 'rotating_light' : 'white_check_mark' }
    });
    if (!r.ok) return { ok: false, text: `ntfy answered with error ${r.status}` };
    return { ok: true, text: 'Sent – check the ntfy app on your phone.' };
  } catch (e) { return { ok: false, text: 'Could not reach ntfy: ' + ((e.cause && e.cause.code) || e.message) }; }
}

/* Send one alert to every channel that's switched on. Returns per-channel results. */
async function send(cfg, title, body, urgent) {
  const a = cfg.phone || {};
  const jobs = [];
  if (a.waOn && a.waPhone && a.waKey) jobs.push(whatsapp(a.waPhone, a.waKey, `${urgent ? '🔴' : '🟢'} ${title}\n${body}`).then(r => ['WhatsApp', r]));
  if (a.ntfyOn && a.ntfyTopic) jobs.push(ntfy(a.ntfyTopic, title, body, urgent).then(r => ['ntfy', r]));
  return Promise.all(jobs);
}

module.exports = { whatsapp, ntfy, send, newTopic, cleanPhone };
