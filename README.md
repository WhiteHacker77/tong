# টং — অচেনা কারো সাথে আড্ডা

## নিজের কম্পিউটারে চালানো
Node.js 22 আর git লাগবে।

    npm install
    npm start        # http://localhost:3000

## Live করা (Ubuntu VPS)
প্রস্তাবিত শুরু: 4 vCPU, 8 GB RAM, সাথে ডোমেইন আর Cloudflare (বিনামূল্যের plan)।

1. ফাইল /opt/tong এ রেখে `npm install`
2. HTTPS দরকার (না হলে মাইক্রোফোন চলবে না)। Caddy দিলে সহজ:

       yourdomain.com {
           reverse_proxy 127.0.0.1:3000
       }

3. systemd service (/etc/systemd/system/tong.service):

       [Service]
       WorkingDirectory=/opt/tong
       ExecStart=/usr/bin/node server.js
       Environment=TRUST_PROXY=1 ORIGIN=https://yourdomain.com
       LimitNOFILE=200000
       Restart=always
       User=www-data
       [Install]
       WantedBy=multi-user.target

       sudo systemctl enable --now tong

4. Caddy/nginx এর connection limit-ও বাড়াতে হবে (Caddy: LimitNOFILE, nginx: worker_connections)।
5. TRUST_PROXY=1 দিলে port 3000 বাইরে থেকে বন্ধ রাখুন, আর server শুধু Cloudflare থেকে traffic নেবে এমন firewall দিন।

## সীমা
- একটি process-এই চলে। একাধিক server চালাতে হলে matching আলাদা করে লিখতে হবে।
- Restart দিলে চলমান সব চ্যাট বন্ধ হয়।
- ছবি/ভয়েস server হয়ে যায় (disk এ লেখা হয় না), তাই bandwidth এর খরচ নজরে রাখুন।

## Voice (গুরুত্বপূর্ণ)
ডিফল্টভাবে voice **বন্ধ**, কারণ যাচাই ছাড়া নম্বর/সোশ্যাল আইডি আটকানো যায় না।

- `STT_URL=https://...` : speech-to-text service এর adapter। Server ওখানে WAV (16 kHz mono) POST করে,
  উত্তর চায় `{"text":"..."}`। Service কাজ না করলে voice যায় না। এই adapter আলাদা করে বানাতে হবে
  (বাংলা সাপোর্ট করে এমন service বেছে আসল কণ্ঠে পরীক্ষা করুন)। কণ্ঠ ওই service এ যায়, Privacy page এ লিখুন।
- `VOICE_UNCHECKED=1` : voice চালু, কিন্তু কোনো যাচাই ছাড়া।

## ছবি
`PHOTO=0` দিলে বন্ধ। ছবির ভেতরে লেখা নম্বর বা QR code ধরা হয় না।

## Filter
`filter.js` এ নিয়ম, `node filter.test.js` দিয়ে পরীক্ষা। কোনো filter ১০০% না: নতুন বানান বা
কৌশলে কিছু পার হতে পারে, আবার কিছু সাধারণ কথা আটকাতে পারে।

## Safety
- কথার জন্য কেউ ব্যান হয় না। শুধু ১ ঘণ্টায় ৫ জন আলাদা মানুষ "১৮ এর কম" বা "হুমকি" রিপোর্ট করলে ৩০ মিনিট block।
- কেউ নিজের বয়স ১৮ এর কম লিখলে (বা যাচাই করা voice এ বললে) চ্যাট শেষ হয়।
- দুজন রাজি হলে তবেই ছবি/ভয়েস; পাওয়া ছবি ঝাপসা থাকে।
- Public করার আগে Terms/Privacy page আর বাংলাদেশের আইন নিয়ে আইনজীবীর পরামর্শ নিন।
