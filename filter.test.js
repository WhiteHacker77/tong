const { check, minor } = require('./filter');
const bad = ['01712345678','০১৭১২ ৩৪৫ ৬৭৮','0 1 7-1 2 3 4','zero one seven one two three four','শূন্য এক সাত এক দুই তিন চার','ek dui tin char pach choy sat','double zero one seven one two three',
 'add me on fb','fb te asho','f.b id','ig?','insta dao','imo te call dio','whats app','wa te nok dio','ইমোতে আসো','ফেসবুক আইডি দাও','হোয়াটসঅ্যাপ','tg @rahim_22','www.abc.com','abc dot com','a@b.com','your number?','number dao'];
const good = ['ajke 500 taka khoroch holo','2026 sale jabo','আমার বয়স ২৫','ek cup cha khabo','I love you','তোমাকে চুমু দিতে ইচ্ছা করছে','you are sexy','war movie dekhi','emoji pathao','১২০০০ টাকা বেতন','snapper fish','সাত দিন ছুটি'];
let fail = 0;
for (const t of bad) if (!check(t)) { fail++; console.log('MISSED', t); }
for (const t of good) if (check(t)) { fail++; console.log('WRONG BLOCK', t, check(t)); }
const m = {}; if (check('01712', m) || check('345', m) !== 'number') { fail++; console.log('pieces'); }
if (!minor('I am 15') || !minor('আমার বয়স ১৬ বছর') || minor('I am 25') || minor('ami 12 tay ghumai')) { fail++; console.log('minor'); }
console.log(bad.length, 'bad,', good.length, 'good, failures:', fail);
