// Blocks contact sharing only. Adult conversation is not filtered.
const W = {};
[['zero oh shunno sunno শূন্য জিরো',0],['one ek এক ওয়ান',1],['two dui দুই টু',2],['three tin তিন থ্রি',3],['four char চার ফোর',4],
 ['five pach panch পাঁচ পাচ ফাইভ',5],['six choy chhoy ছয় সিক্স',6],['seven sat shat সাত সেভেন',7],['eight aat আট এইট',8],['nine noy নয় নাইন',9]]
  .forEach(([s,d]) => s.split(' ').forEach(w => W[w.normalize('NFKC')] = String(d)));
const DOUBLE = new Set('double ডাবল'.split(' ')), TRIPLE = new Set('triple ট্রিপল'.split(' '));
const norm = s => s.normalize('NFKC').toLowerCase()
  .replace(/[\u200b-\u200f\u2060\ufeff]/g,'')
  .replace(/[০-৯]/g, c => c.charCodeAt(0) - 0x9E6);

// longest run of digits (written or spoken), ignoring spaces and punctuation
function digitRuns(t) {
  let run = '', best = '', times = 1, other = false;
  for (const tok of t.match(/\d+|[\p{L}\p{M}]+/gu) || []) {
    if (DOUBLE.has(tok)) { times = 2; other = true; continue; }
    if (TRIPLE.has(tok)) { times = 3; continue; }
    const d = /^\d+$/.test(tok) ? tok : W[tok];
    if (d !== undefined) { run += d[0].repeat(times - 1) + d; if (run.length > best.length) best = run; }
    else { run = ''; other = true; }
    times = 1;
  }
  return { best, onlyDigits: !other && best };
}
const S = 'facebook fbook insta instagram instragram whatsapp whatsap watsapp telegram telegeram snapchat messenger massenger msngr messengar tiktok discord twitter wechat viber linkedin onlyfans'.split(' ');
const SHORT = /^(fb|ig|wa|tg|sc|imo|wp|insta|inst|snap|tele)(te|ta|ty|er|tay)?$/;
const BN = /ফেসবুক|ফেইসবুক|ফেছবুক|এফবি|ইনস্টা|ইন্সটা|ইনষ্টা|হোয়াটস|হোয়াটস|ওয়াটসঅ্যাপ|টেলিগ্রাম|স্ন্যাপচ্যাট|মেসেঞ্জার|টিকটক|ভাইবার|(^|[^\p{L}\p{M}])ইমো(তে|র|টা)?(?![\p{L}\p{M}])/u;
const ASK = /(^|[^a-z])(id|number|nambar|no)\s*(ta\s*)?(dao|daw|den|din|deo|do|de)(?![a-z])|(আইডি|নম্বর|নাম্বার)(টা)?\s*(দাও|দেন|দিন|দিবা|দিবেন)|(your|ur|my)\s+(phone\s+)?(number|id)(?![a-z])/u;
const LINK = /https?:|www\.|[\w-]\s*(\.|\(dot\)|\sdot\s)\s*(com|net|org|info|xyz|me|io|ly|gg|bd|co)(?![a-z])|[\w.]+@[\w.]+|(^|\s)@[a-z0-9_.]{3,}|ডট\s*কম/u;

// mem: per user, so a number sent in pieces is caught too
function check(text, mem = {}) {
  const t = norm(text);
  if (LINK.test(t)) return 'link';
  const { best, onlyDigits } = digitRuns(t);
  if (best.length >= 7) return 'number';
  const joined = t.replace(/(?<![\p{L}\p{M}])([a-z])[\s.\-_*]+(?=[a-z](?![\p{L}\p{M}]))/gu, '$1');  // f b -> fb
  const words = joined.replace(/what'?s\s+app/g, 'whatsapp').match(/[a-z]+/g) || [];
  if (words.some(w => SHORT.test(w) || S.some(s => w.startsWith(s))) || BN.test(t) || ASK.test(t)) return 'social';
  if (onlyDigits) {
    const now = Date.now();
    if (now - (mem.at || 0) > 120e3) mem.digits = '';
    if ((mem.digits + onlyDigits).length >= 7) return 'number';
    mem.digits += onlyDigits; mem.at = now;
  }
  return null;
}
const minor = text => /(i am|i'm|im|my age is|amar (boyos|age)|আমার বয়স|আমার বয়স|ami)\s*(is\s*)?1[0-7](?!\d)\s*($|years?|yrs?|bochor|বছর|[.!,])/u.test(norm(text));
module.exports = { check, minor };
