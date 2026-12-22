'use strict';
const $ = id => document.getElementById(id), all = s => document.querySelectorAll(s);
const log = $('log');
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let lang = store.get('lang') || 'bn';
let ws, state = 'off', want = false, retry = 1000, gen = 0, msgId = 0, can = { voice:false, photo:true };
let media = false, asked = false, urls = [], rec = null, typingT, lastTyping = 0, online = null;
const pending = new Map();
const tr = k => TEXT[lang][k];

// Elements remember their text key, so switching language also updates the open chat.
function label(el, key) { el.dataset.i = key; el.textContent = tr(key); return el; }
function setLang(l) {
  lang = TEXT[l] ? l : 'bn'; store.set('lang', lang); document.documentElement.lang = lang;
  all('[data-i]').forEach(e => e.textContent = tr(e.dataset.i));
  all('[data-label]').forEach(e => { e.ariaLabel = e.title = tr(e.dataset.label); });
  all('[data-lang]').forEach(e => e.setAttribute('aria-pressed', e.dataset.lang === lang));
  showCount(); setState(state);
}
const showCount = () => { if (online !== null) $('count').textContent = online.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en'); };

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { retry = 1000; if (want) next(); };
  ws.onmessage = e => typeof e.data === 'string' ? handle(JSON.parse(e.data)) : receive(e.data);
  ws.onclose = e => {
    if (want) { wipe(); setState('off'); if (e.code === 4001) sys('banned'); }
    if (e.code !== 4001) { setTimeout(connect, retry + Math.random() * 1000); retry = Math.min(retry * 2, 30000); }
  };
}
const out = o => ws.readyState === 1 && ws.send(JSON.stringify(o));

function wipe() {   // every message, photo and voice note leaves this device
  gen++; stopRec(true); pending.clear();
  log.querySelectorAll('audio').forEach(a => a.pause());
  urls.forEach(URL.revokeObjectURL); urls = [];
  log.textContent = ''; $('text').value = ''; $('file').value = '';
  $('ask').hidden = true; if ($('sheet').open) $('sheet').close();
  media = false; asked = false; clearTimeout(typingT);
}
function setState(s) {
  state = s; const on = s === 'chat';
  label($('status'), s);
  $('text').placeholder = tr(on ? 'ph' : 'phWait');
  for (const id of ['text','photo','mic','report']) $(id).disabled = !on;
  $('form').querySelector('button').disabled = !on;
  $('photo').hidden = !can.photo;
  $('mic').classList.toggle('unavailable', !can.voice);
}
function add(cls, child) {
  const d = document.createElement('div'); d.className = cls;
  if (child) typeof child === 'string' ? d.textContent = child : d.append(child);
  log.append(d); log.scrollTop = log.scrollHeight;
  if (log.children.length > 200) log.firstChild.remove();
  return d;
}
const sys = key => label(add('sys'), key);
function next() { wipe(); setState('wait'); sys('searching'); out({ t:'next' }); }

function handle(m) {
  if (m.t === 'online') { online = m.n; showCount(); }
  else if (m.t === 'hello') { can = m; setState(state); }
  else if (!want) return;
  else if (m.t === 'matched') {
    wipe(); setState('chat'); sys('matched');
    const box = add('sys chips');
    for (const k of ['t1','t2','t3','t4']) { const b = label(document.createElement('button'), k); b.onclick = () => say(tr(k)); box.append(b); }
  }
  else if (m.t === 'msg') add('msg', m.text);
  else if (m.t === 'sent' || m.t === 'failed' || m.t === 'blocked') settle(m);
  else if (m.t === 'typing') { label($('status'), 'typing'); clearTimeout(typingT); typingT = setTimeout(() => state === 'chat' && setState('chat'), 2000); }
  else if (m.t === 'mediaask') { if (asked) out({ t:'media' }); else $('ask').hidden = false; }
  else if (m.t === 'mediaon') { media = true; $('ask').hidden = true; sys('on'); }
  else if (m.t === 'left') {
    wipe(); setState('done'); sys(m.why === 'age' ? 'age_end' : 'left');
    const b = label(document.createElement('button'), 'findNew'); b.className = 'again'; b.onclick = next; add('sys', b);
  }
  else if (m.t === 'slow') sys('failed');
}
// Each outgoing item waits for the server's answer.
function track(el, id) {
  const note = document.createElement('small'); el.append(note); pending.set(id, { el, note });
}
function settle(m) {
  const p = pending.get(m.id); if (!p) return;
  pending.delete(m.id); p.el.classList.remove('wait');
  if (m.t === 'sent') p.note.remove();
  else { p.el.classList.add('no'); label(p.note, m.t === 'blocked' ? 'b_' + m.why : 'failed'); }
  log.scrollTop = log.scrollHeight;
}
function say(text) {
  if (state !== 'chat' || !text.trim()) return;
  const id = msgId = msgId % 250 + 1, el = add('msg me', text);
  track(el, id); out({ t:'msg', text, id });
}

function needMedia() {
  if (state !== 'chat') return false;
  if (media) return true;
  if (!asked) { asked = true; out({ t:'media' }); sys('asked'); }
  return false;
}
const icon = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
function player(url, seconds) {
  const box = document.createElement('span'); box.className = 'voice';
  const a = new Audio(url), b = document.createElement('button'), bar = document.createElement('progress'), t = document.createElement('time');
  b.type = 'button'; b.innerHTML = icon('play'); b.ariaLabel = 'Play'; bar.max = 1; bar.value = 0;
  t.textContent = '0:' + String(Math.round(seconds)).padStart(2, '0');
  b.onclick = () => a.paused ? a.play() : a.pause();
  a.onplay = () => b.innerHTML = icon('pause'); a.onpause = () => b.innerHTML = icon('play');
  a.ontimeupdate = () => bar.value = a.currentTime / (a.duration || seconds);
  box.append(b, bar, t, a); return box;
}
function bubble(kind, blob, mine) {
  const url = URL.createObjectURL(blob); urls.push(url);
  if (kind === 2) return add(mine ? 'msg me' : 'msg', player(url, (blob.size - 44) / 32000));
  const img = document.createElement('img'); img.src = url; img.alt = '';
  img.onload = () => log.scrollTop = log.scrollHeight;
  const el = add(mine ? 'msg me pic' : 'msg pic', img);
  if (!mine) {
    const cover = label(document.createElement('button'), 'tap'); cover.className = 'cover';
    el.classList.add('hide'); el.append(cover); cover.onclick = () => { el.classList.remove('hide'); cover.remove(); };
  }
  return el;
}
function receive(buf) {
  if (!want || state !== 'chat' || !media) return;
  const kind = new Uint8Array(buf, 0, 1)[0];
  bubble(kind, new Blob([buf.slice(2)], { type: kind === 1 ? 'image/jpeg' : 'audio/wav' }), false);
}
function sendMedia(kind, data, shown) {
  if (state !== 'chat' || !media) return;
  const id = msgId = msgId % 250 + 1, el = bubble(kind, shown, true);
  el.classList.add('wait'); track(el, id); label(pending.get(id).note, 'checking');
  ws.send(new Blob([new Uint8Array([kind, id]), data]));
}
// Redrawing shrinks the photo and drops location and camera details.
async function sendPhoto(file) {
  const g = gen;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .7));
    if (g === gen) sendMedia(1, blob, blob);
  } catch { sys('badImg'); }
}
// Voice becomes 16 kHz mono samples: exactly what is checked is what gets played.
async function sendVoice(parts, g) {
  try {
    const ctx = new AudioContext(), src = await ctx.decodeAudioData(await new Blob(parts).arrayBuffer()); ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(Math.min(src.duration, 20) * 16000), 16000);
    const node = off.createBufferSource(); node.buffer = src; node.connect(off.destination); node.start();
    const pcm = Int16Array.from((await off.startRendering()).getChannelData(0).subarray(0, 320000), v => Math.max(-1, Math.min(1, v)) * 32767);
    if (g !== gen) return;
    const h = new DataView(new ArrayBuffer(44)), str = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
    str(0,'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); str(8,'WAVEfmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true);
    h.setUint32(24,16000,true); h.setUint32(28,32000,true); h.setUint16(32,2,true); h.setUint16(34,16,true); str(36,'data'); h.setUint32(40, pcm.byteLength, true);
    sendMedia(2, pcm, new Blob([h, pcm], { type:'audio/wav' }));
  } catch { sys('failed'); }
}
function stopRec(drop) {
  if (!rec) return;
  const r = rec; rec = null; r.drop = drop; clearTimeout(r.timer); $('mic').classList.remove('rec');
  if (r.state !== 'inactive') r.stop();
}
async function toggleRec() {
  if (rec) return stopRec(false);
  if (!can.voice) return void sys('voiceOff');
  if (!needMedia()) return;
  const g = gen; let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio:true }); } catch { return void sys('noMic'); }
  const end = () => stream.getTracks().forEach(t => t.stop());
  if (g !== gen || rec) return end();
  const r = rec = new MediaRecorder(stream), parts = [];
  r.ondataavailable = e => parts.push(e.data);
  r.onstop = () => { end(); if (!r.drop) sendVoice(parts, g); };
  r.start(); $('mic').classList.add('rec'); sys('rec');
  r.timer = setTimeout(() => stopRec(false), 19500);
}

$('adult').onchange = e => $('start').disabled = !e.target.checked;
$('start').onclick = () => { want = true; $('home').hidden = true; $('chat').hidden = false; document.body.classList.add('in-chat'); next(); };
$('back').onclick = () => { want = false; out({ t:'stop' }); wipe(); $('chat').hidden = true; $('home').hidden = false; document.body.classList.remove('in-chat'); };
$('next').onclick = next;
$('report').onclick = () => $('sheet').showModal();
$('sheet').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('sheet').close(); if (b.value && state === 'chat') { out({ t:'report', why:b.value }); next(); } };
$('form').onsubmit = e => { e.preventDefault(); say($('text').value); $('text').value = ''; $('text').focus(); };
$('text').oninput = () => { if (Date.now() - lastTyping > 1500) { lastTyping = Date.now(); out({ t:'typing' }); } };
let photoFor;
$('photo').onclick = () => { if (needMedia()) { photoFor = gen; $('file').click(); } };
$('file').onchange = e => { const f = e.target.files[0]; if (f && photoFor === gen) sendPhoto(f); e.target.value = ''; };
$('mic').onclick = toggleRec;
$('accept').onclick = () => { asked = true; $('ask').hidden = true; out({ t:'media' }); };
$('deny').onclick = () => $('ask').hidden = true;
addEventListener('keydown', e => { if (e.key === 'Escape' && want && !$('sheet').open) { e.preventDefault(); next(); } });
all('[data-lang]').forEach(b => b.onclick = () => setLang(b.dataset.lang));
const applyTheme = t => { if (t) document.documentElement.dataset.theme = t; };
$('theme').onclick = () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const t = cur === 'dark' ? 'light' : 'dark'; applyTheme(t); store.set('theme', t);
};
applyTheme(store.get('theme')); setLang(lang); connect();
