// টং: relay-only chat server. Nothing is written to disk or logged.
const uWS = require('uWebSockets.js');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const { check, minor } = require('./filter');
const STT_URL = process.env.STT_URL || '';             // speech-to-text used to check voice
const VOICE = STT_URL ? 'checked' : process.env.VOICE_UNCHECKED === '1' ? 'open' : 'off';
const PHOTO = process.env.PHOTO !== '0';
const PORT = +process.env.PORT || 3000;
const TRUST_PROXY = process.env.TRUST_PROXY === '1';   // set behind Cloudflare/nginx
const ORIGIN = process.env.ORIGIN || '';               // e.g. https://example.com
const MAX_USERS = +process.env.MAX_USERS || 60000;
const MAX_PER_IP = +process.env.MAX_PER_IP || 300;     // mobile operators share IPs
const salt = crypto.randomBytes(16);

const types = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript', '.woff2':'font/woff2' };
const files = new Map(fs.readdirSync(path.join(__dirname,'public')).map(f =>
  ['/'+f, { body: fs.readFileSync(path.join(__dirname,'public',f)), type: types[path.extname(f)] }]));
files.set('/', files.get('/index.html'));

let online = 0;
const waiting = new Set(), perIp = new Map(), reports = new Map(), blocked = new Map();

const send = (ws, obj) => { if (ws && !ws.closed) ws.send(JSON.stringify(obj)); };
const allow = (ws, key, max, ms) => {
  const now = Date.now(), b = ws.rate[key] || (ws.rate[key] = { n:0, t:now });
  if (now - b.t > ms) { b.n = 0; b.t = now; }
  return ++b.n <= max;
};
function unpair(ws, why) {
  waiting.delete(ws);
  const p = ws.partner; if (!p) return;
  ws.partner = null; p.partner = null;
  ws.media = p.media = false; ws.chat++; p.chat++;
  send(p, { t:'left', why });
}
function find(ws) {
  unpair(ws, 'next');
  let tries = 0;
  for (const other of waiting) {
    if (other.last !== ws.id && ws.last !== other.id) {
      waiting.delete(other);
      ws.partner = other; other.partner = ws;
      ws.last = other.id; other.last = ws.id;
      ws.chat++; other.chat++; ws.mem = {}; other.mem = {};
      send(ws, { t:'matched' }); send(other, { t:'matched' });
      return;
    }
    if (++tries > 20) break;
  }
  waiting.add(ws); send(ws, { t:'waiting' });
}
// Words never ban anyone. Only repeated "under 18" or "threat" reports do.
function report(ws, why) {
  const p = ws.partner; if (!p) return;
  if (why === 'minor' || why === 'threat') {
    const now = Date.now();
    let r = reports.get(p.ip);
    if (!r || now - r.t > 3600e3) reports.set(p.ip, r = { by:new Set(), t:now });
    r.by.add(ws.ip);
    if (r.by.size >= 5) { blocked.set(p.ip, now + 1800e3); reports.delete(p.ip); }
  }
  unpair(ws, 'report');
  if (blocked.has(p.ip)) p.end(4001, 'blocked');
}
function endForAge(ws) {
  const p = ws.partner;
  unpair(ws, 'age'); send(ws, { t:'left', why:'age' });
  return p;
}
function wav(pcm) {   // built here, so only audio samples ever reach the other person
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
let checking = 0;
async function transcribe(audio) {
  const r = await fetch(STT_URL, { method:'POST', headers:{ 'content-type':'audio/wav' }, body:audio, signal:AbortSignal.timeout(15000) });
  const j = await r.json();
  if (!r.ok || typeof j.text !== 'string') throw new Error('stt');
  return j.text;
}
const deliver = (ws, data) => ws.getBufferedAmount() < 900 * 1024 && ws.send(data, true) !== 2;
async function media(ws, data) {
  const b = Buffer.from(data.slice(0));   // copy: uWS reuses the buffer
  const kind = b[0], id = b[1], p = ws.partner, chat = ws.chat;
  const answer = (t, why) => send(ws, { t, id, why });
  if (!p || !ws.media || !p.media || !allow(ws,'media',8,60e3)) return answer('failed');
  if (kind === 1) {
    if (!PHOTO || b.length > 320 * 1024 || b.readUIntBE(2, 3) !== 0xffd8ff) return answer('failed');
    return answer(deliver(p, b) ? 'sent' : 'failed');
  }
  const pcm = b.subarray(2);
  if (kind !== 2 || VOICE === 'off' || pcm.length % 2 || pcm.length < 3200 || pcm.length > 20 * 32000) return answer('failed');
  const audio = wav(pcm);
  if (VOICE === 'checked') {
    if (ws.busy || checking >= 50) return answer('failed');
    ws.busy = true; checking++;
    let text;
    try { text = await transcribe(audio); } catch { text = null; }
    ws.busy = false; checking--;
    if (ws.closed || ws.chat !== chat || ws.partner !== p) return;   // chat is over
    if (text === null) return answer('failed');                      // unchecked voice is never sent
    if (minor(text)) { const other = endForAge(ws); return void other; }
    const why = check(text, ws.mem);
    if (why) return answer('blocked', why);
  }
  answer(deliver(p, Buffer.concat([Buffer.from([2, 0]), audio])) ? 'sent' : 'failed');
}

let nextId = 1;
const app = uWS.App();
app.ws('/ws', {
  maxPayloadLength: 660 * 1024,
  maxBackpressure: 1600 * 1024,
  idleTimeout: 60,
  compression: uWS.DISABLED,
  upgrade(res, req, ctx) {
    let ip = Buffer.from(res.getRemoteAddressAsText()).toString();
    if (TRUST_PROXY) ip = req.getHeader('cf-connecting-ip') || req.getHeader('x-forwarded-for').split(',').pop().trim() || ip;
    ip = crypto.createHash('sha256').update(salt).update(ip).digest('base64');
    if (ORIGIN && req.getHeader('origin') !== ORIGIN) return res.writeStatus('403').end();
    if (online >= MAX_USERS || (perIp.get(ip) || 0) >= MAX_PER_IP) return res.writeStatus('503').end();
    if ((blocked.get(ip) || 0) > Date.now()) return res.writeStatus('403').end();
    res.upgrade({ ip }, req.getHeader('sec-websocket-key'), req.getHeader('sec-websocket-protocol'),
      req.getHeader('sec-websocket-extensions'), ctx);
  },
  open(ws) {
    Object.assign(ws, { id: nextId++, partner:null, last:0, media:false, rate:{}, closed:false, chat:0, mem:{}, busy:false });
    online++; perIp.set(ws.ip, (perIp.get(ws.ip) || 0) + 1);
    ws.subscribe('all'); send(ws, { t:'hello', voice: VOICE !== 'off', photo: PHOTO }); send(ws, { t:'online', n:online });
  },
  message(ws, data, isBinary) {
    const p = ws.partner;
    if (isBinary) return void (data.byteLength > 6 && media(ws, data).catch(() => {}));
    if (data.byteLength > 4096) return;
    let m; try { m = JSON.parse(Buffer.from(data).toString()); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    switch (m.t) {
      case 'next': if (allow(ws,'next',15,30e3)) find(ws); else send(ws,{t:'slow'}); break;
      case 'stop': unpair(ws,'stop'); break;
      case 'msg':
        if (p && typeof m.text === 'string' && m.text.trim()) {
          const text = m.text.slice(0,1000), id = m.id | 0;
          if (!allow(ws,'msg',12,6e3)) return void send(ws, { t:'failed', id });
          if (minor(text)) return void endForAge(ws);
          const why = check(text, ws.mem);
          if (why) return void send(ws, { t:'blocked', id, why });
          send(p, { t:'msg', text }); send(ws, { t:'sent', id });
        }
        break;
      case 'typing': if (p && allow(ws,'typing',5,5e3)) send(p, { t:'typing' }); break;
      case 'media':
        if (p && !ws.media && allow(ws,'consent',3,60e3)) {
          ws.media = true;
          if (p.media) { send(ws,{t:'mediaon'}); send(p,{t:'mediaon'}); }
          else send(p, { t:'mediaask' });
        }
        break;
      case 'report': report(ws, m.why); break;
    }
  },
  close(ws) {
    ws.closed = true; unpair(ws,'gone'); online--;
    const n = perIp.get(ws.ip) - 1; n ? perIp.set(ws.ip, n) : perIp.delete(ws.ip);
  }
}).get('/*', (res, req) => {
  const f = files.get(req.getUrl());
  if (!f) return res.writeStatus('404 Not Found').end('Not found');
  res.writeHeader('Content-Type', f.type)
     .writeHeader('Cache-Control', f.type === 'font/woff2' ? 'public, max-age=31536000, immutable' : 'no-cache')
     .writeHeader('X-Content-Type-Options', 'nosniff')
     .writeHeader('Referrer-Policy', 'no-referrer')
     .writeHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
     .end(f.body);
}).listen(PORT, ok => { if (!ok) process.exit(1); console.log(`টং on ${PORT} (voice: ${VOICE}, photo: ${PHOTO})`); });

setInterval(function () {
  const now = Date.now();
  for (const [k,v] of blocked) if (v < now) blocked.delete(k);
  for (const [k,v] of reports) if (now - v.t > 3600e3) reports.delete(k);
}, 60e3);
let lastN = -1;
setInterval(() => { if (online !== lastN) app.publish('all', JSON.stringify({ t:'online', n:(lastN = online) })); }, 5000);
