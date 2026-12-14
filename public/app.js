"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const fmtDate = (s) => {
  const d = new Date(s);
  return isNaN(d) ? "" : d.toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
};
const flt = { g5: false, nocn: true, fav: false, drop: false };
let R = [];
const PAGE_RES = 8;
let sortKey = "best", limit = PAGE_RES, shownList = [];

// تخزين بسيط في المتصفح (المفضلة وآخر ميزانية). لو التخزين مش متاح بنكمّل عادي من غيره.
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* التخزين غير متاح */ } },
};
const pkey = (x) => [x.brand, x.name, x.ram, x.storage].join("|").toLowerCase();
const favs = new Set((() => { const a = store.get("mf-fav", []); return Array.isArray(a) ? a.filter((k) => typeof k === "string").slice(0, 200) : []; })());
const saveFavs = () => store.set("mf-fav", [...favs]);
function savePrefs() { store.set("mf-prefs", { b: Number($("budget").value) || 0, g5: flt.g5, nocn: flt.nocn, sort: sortKey }); }
function setFav(on) { flt.fav = on; const c = $("favChip"); if (c) c.setAttribute("aria-pressed", String(on)); }
function paintFavChip() {
  const c = $("favChip");
  if (!c) return;
  const n = R.length ? R.filter((x) => favs.has(pkey(x))).length : favs.size;
  c.textContent = "♥ المفضلة" + (n ? " (" + fmt(n) + ")" : "");
}

// ترتيب النتائج
const SORTS = ["best", "gaming", "camera", "value", "price-asc", "price-desc", "ram", "storage", "date"];
// الترتيب حسب الاستخدام: اللي ما عندوش بيان (معالج/كاميرا) بينزل آخر القائمة بدل ما نخمّن له رقم
const num = (v) => (Number.isFinite(v) ? v : -1);
const CMP = {
  best: (a, b) => score(b) - score(a) || b.price - a.price,
  gaming: (a, b) => num(b.cpuScore) - num(a.cpuScore) || b.ram - a.ram || score(b) - score(a),
  camera: (a, b) => num(b.camera) - num(a.camera) || score(b) - score(a),
  value: (a, b) => score(b) / b.price - score(a) / a.price || score(b) - score(a),
  "price-asc": (a, b) => a.price - b.price || score(b) - score(a),
  "price-desc": (a, b) => b.price - a.price || score(b) - score(a),
  ram: (a, b) => b.ram - a.ram || score(b) - score(a),
  storage: (a, b) => b.storage - a.storage || score(b) - score(a),
  date: (a, b) => String(b.priceDate || "").localeCompare(String(a.priceDate || "")) || score(b) - score(a),
};

// «هتستخدمه في إيه؟»: أزرار سريعة بتغيّر الترتيب حسب الاستخدام (ألعاب، تصوير، أحسن قيمة) وبتتزامن مع قائمة الترتيب
const USAGE_KEYS = ["best", "gaming", "camera", "value"];
function paintUsage() {
  document.querySelectorAll("#usage .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.u === sortKey)));
}
const usageBox = document.getElementById("usage");
if (usageBox) usageBox.addEventListener("click", (e) => {
  const b = e.target.closest(".chip[data-u]");
  if (!b || !USAGE_KEYS.includes(b.dataset.u)) return;
  sortKey = b.dataset.u;
  $("sort").value = sortKey;
  render(true);
});

// رسالة صغيرة تظهر لحظات
let toastT = 0;
function toast(msg) {
  const t = $("pubToast");
  if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 2600);
}
const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// صورة الهاتف في الهيرو بتتجلب من الإنترنت. بنجرّب الروابط بالترتيب، وكل رابط ليه مهلة 6 ثواني،
// ولو كلهم فشلوا (أو الإنترنت بطيء/محجوب) بتظهر خلفية SVG مدمجة، فالهاتف عمره ما يبقى فاضي.
// لتغيير الصورة: حط أي رابط https في القائمة (الـ CSP بيسمح بأي https في img-src).
const PHONE_IMAGES = [
  "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=720&q=80",
  "https://picsum.photos/seed/bsaarak-aurora/720/1480",
  "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=720&q=80",
  "https://picsum.photos/seed/bsaarak-city/720/1480",
  "https://loremflickr.com/720/1480/smartphone,technology",
];

// الترتيب (من 100): المعالج 30 + الرام 25 + التخزين 20 + الكاميرا 15 + 5G 10.
// لو المعالج أو الكاميرا مش متسجّلين لموبايل، بنحسب له من باقي المواصفات بس (من غير ما نخمّن رقم).
const camScore = (mp) => Math.min(1, Math.max(0, Math.log(mp / 8) / Math.log(200 / 8)));
const _sc = new WeakMap();
function score(x) {
  let v = _sc.get(x);
  if (v === undefined) { v = calcScore(x); _sc.set(x, v); }
  return v;
}
function calcScore(x) {
  const parts = [
    [25, Math.min(x.ram, 16) / 16],
    [20, Math.sqrt(Math.min(x.storage, 512) / 512)],
    [10, x.g5 ? 1 : 0],
  ];
  if (Number.isFinite(x.cpuScore)) parts.push([30, x.cpuScore / 100]);
  if (Number.isFinite(x.camera)) parts.push([15, camScore(x.camera)]);
  const max = parts.reduce((a, [w]) => a + w, 0);
  return parts.reduce((a, [w, v]) => a + w * v, 0) / max * 100;
}
const TOP_LABEL = { best: "الأفضل", gaming: "الأقوى أداءً", camera: "أعلى كاميرا", value: "أفضل قيمة" };
let valueBest = null; // أحسن قيمة مقابل السعر في النتائج الحالية (بتتحدّد في render)
const cpuTier = (s) => (s >= 85 ? "فلاجشيب" : s >= 65 ? "قوي" : s >= 45 ? "متوسط" : s >= 25 ? "اقتصادي" : "أساسي");

// صور الموبايلات في المقارنات: الأولوية لعمود image في ملف الأسعار، بعده public/images.json
// (بيتولّد بأمر الكونسول من موبايل مصر ويتطابق بالاسم)، وفي الآخر رسمة هاتف مدمجة عشان الصورة تفضل ظاهرة دايمًا.
let IMG_MAP = {};
const BRAND_WORDS = new Set(["samsung","xiaomi","apple","oppo","realme","honor","infinix","vivo","tecno","huawei","oneplus","motorola","nokia","itel","nothing","google","lenovo","sony","poco","redmi","lg","zte","htc","hmd","meizu"]);
const normName = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !BRAND_WORDS.has(w)).join(" ");
function fallbackPhoneSvg(x) {
  const hue = [...String(x.brand || x.name)].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const ch = [...String(x.name)].find((c) => /[A-Za-z0-9]/.test(c)) || "";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + hue + ',75%,55%)"/><stop offset="1" stop-color="hsl(' + ((hue + 60) % 360) + ',70%,38%)"/></linearGradient></defs>' +
    '<rect width="120" height="120" fill="#f4f5fa"/><rect x="38" y="10" width="44" height="100" rx="9" fill="#1b1e2b"/><rect x="42" y="16" width="36" height="88" rx="6" fill="url(#g)"/><rect x="53" y="19" width="14" height="4" rx="2" fill="#000" fill-opacity=".55"/>' +
    '<text x="60" y="68" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="20" fill="#fff">' + ch.toUpperCase() + '</text></svg>';
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const phoneSrc = (x) => (x.image && /^https:\/\//.test(x.image) ? x.image : IMG_MAP[normName(x.name)]) || "";
function phoneImgEl(x, cls) {
  const im = el("img", cls);
  const real = phoneSrc(x), fb = fallbackPhoneSvg(x);
  im.alt = x.name; im.loading = "lazy"; im.decoding = "async"; im.referrerPolicy = "no-referrer";
  im.addEventListener("error", () => { if (im.src !== fb) im.src = fb; }, { once: true });
  im.src = real || fb;
  return im;
}
async function loadImgMap() {
  try { const r = await fetch("/images.json"); if (r.ok) IMG_MAP = await r.json(); } catch { /* نكمّل بالرسمة الاحتياطية */ }
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 5.6a5 5 0 00-7.1 0L12 7.3l-1.7-1.7a5 5 0 10-7.1 7.1L12 21.5l8.8-8.8a5 5 0 000-7.1z"/></svg>';
const SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
function actBtn(cls, svg, label) {
  const b = el("button", "act-btn " + cls);
  b.type = "button";
  b.insertAdjacentHTML("beforeend", svg);
  b.appendChild(el("span", "", label));
  return b;
}

// الضغط على صورة الموبايل يفتحها ملء الشاشة، ومعاها باقي صور النتائج الحالية للتنقّل بينها
function bindZoom(im, x) {
  if (!window.Lightbox) return;
  Lightbox.bind(im, () => {
    const list = shownList.includes(x) ? shownList : [x];
    const items = list.map((p) => ({
      src: phoneSrc(p) || fallbackPhoneSvg(p), fallback: fallbackPhoneSvg(p), alt: p.name, title: p.name,
      sub: [p.brand, fmt(p.price) + " جنيه"].filter(Boolean).join(" · "),
    }));
    return { items, index: list.indexOf(x) };
  }, "تكبير صورة " + x.name);
}

async function shareCard(x) {
  if (window.Features) Features.track("share", x);
  const text = `${x.name} (${x.brand}) — ${fmt(x.price)} جنيه` + (x.url && /^https:\/\//.test(x.url) ? "\nالمصدر: " + x.url : "");
  const url = location.href.split("#")[0];
  if (navigator.share) {
    try { await navigator.share({ title: x.name, text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(text + "\n" + url); toast("تم نسخ بيانات الموبايل"); }
  catch { toast("تعذّر النسخ، انسخ رابط الصفحة من المتصفح"); }
}

function card(x, i, extra, animate, top) {
  const li = el("li", "card" + (top ? " top" : "") + (animate ? " enter" : ""));
  li.style.setProperty("--i", Math.min(i, 9));
  const head = el("div", "head");
  const pic = phoneImgEl(x, "pic");
  bindZoom(pic, x);
  head.appendChild(pic);
  const l = el("div", "hl");
  const h = el("h2", "name");
  h.appendChild(el("span", "nm", x.name)); // الاسم في عنصر لوحده عشان ياخد العرض كله وما ينكسرش على سطور كتير
  if (top) h.appendChild(el("span", "badge", TOP_LABEL[sortKey] || "الأفضل"));
  else if (x === valueBest) h.appendChild(el("span", "badge val", "أفضل قيمة"));
  if (extra) h.appendChild(el("span", "badge warn", "أغلى من ميزانيتك"));
  l.append(h, el("div", "brand", x.brand));
  const chg = window.Features && Features.priceTag(x); // شارة «نزل سعره / زاد»
  if (chg) l.appendChild(chg);
  const cb = window.CommunityBadge && CommunityBadge.el(x, pkey(x)); // تقييم المستخدمين (لو فيه تجارب)
  if (cb) l.appendChild(cb);
  const p = el("div", "price", fmt(x.price) + " "); // الصف ده تحت الاسم، فالاسم ياخد عرض الكارت
  p.appendChild(el("small", "", "جنيه"));
  head.append(l, p);

  const dl = el("dl", "specs");
  const cpuTxt = x.cpu ? (Number.isFinite(x.cpuScore) ? `${x.cpu} · ${cpuTier(x.cpuScore)}` : x.cpu) : "غير محدد";
  const camTxt = Number.isFinite(x.camera) ? fmt(x.camera) + " ميجابكسل" : "غير محددة";
  const specRows = [["المعالج", cpuTxt], ["الرام", fmt(x.ram) + " جيجا"], ["التخزين", fmt(x.storage) + " جيجا"], ["الكاميرا الرئيسية", camTxt]];
  if (Number.isFinite(x.battery)) specRows.push(["البطارية", fmt(x.battery) + " مللي أمبير"]);
  specRows.push(["الشبكة", x.g5 ? "5G" : "4G / غير محدد"]);
  specRows.forEach(([a, b]) => {
    const d = el("div");
    d.append(el("dt", "", a), el("dd", "", b));
    dl.appendChild(d);
  });

  const src = el("div", "src");
  if (x.url && /^https:\/\//.test(x.url)) {
    const a = el("a", "", "المصدر");
    a.href = x.url; a.target = "_blank"; a.rel = "noopener";
    src.appendChild(a);
  }
  if (x.priceDate) src.appendChild(el("span", "", "آخر تحديث للسعر: " + fmtDate(x.priceDate)));
  if (x.cn) src.appendChild(el("span", "badge warn", "نسخة صينية: ممكن ما تدعمش خدمات جوجل"));
  const pts = Math.round(score(x));
  const meter = el("div", "meter");
  const bar = el("u"), fill = el("i");
  fill.style.setProperty("--w", pts + "%");
  bar.appendChild(fill);
  meter.append(el("span", "", "التقييم " + pts + "/100"), bar);
  const acts = el("div", "acts");
  const k = pkey(x);
  const fav = actBtn("fav", HEART, "");
  const paintFav = () => {
    const on = favs.has(k);
    fav.setAttribute("aria-pressed", String(on));
    fav.lastChild.textContent = on ? "في المفضلة" : "حفظ في المفضلة";
  };
  paintFav();
  fav.addEventListener("click", () => {
    if (favs.has(k)) favs.delete(k); else { favs.add(k); if (window.Features) Features.track("fav", x); }
    saveFavs(); paintFavChip();
    if (flt.fav) render(false, true); else paintFav();
  });
  const share = actBtn("share", SHARE, "مشاركة");
  share.addEventListener("click", () => shareCard(x));
  acts.append(fav, share);
  if (window.Features) Features.actions(acts, x); // قارن + بلّغ
  li.append(head, dl, meter, acts, src);
  return li;
}

// كروت الهاتف في الهيرو بتعكس البحث الحالي لحظيًا
function updateFloat(budget, count) {
  $("flBudget").textContent = fmt(budget) + " جنيه";
  $("flCount").textContent = count ? fmt(count) + " موبايل" : "لا يوجد";
  const wb = $("wBudget");
  if (wb) wb.textContent = fmt(budget) + " جنيه";
}

// أفضل 3 نتائج داخل نافذة الهيرو
function renderMini(list) {
  const box = $("miniList");
  if (!box) return;
  box.replaceChildren();
  if (!list.length) { box.appendChild(el("li", "mini empty", "مفيش نتائج في الحدود دي")); return; }
  list.slice(0, 3).forEach((x) => {
    const li = el("li", "mini");
    li.appendChild(phoneImgEl(x, "mp"));
    const t = el("div", "mt");
    t.append(el("b", "", x.name), el("small", "", fmt(x.price)));
    const bar = el("u"), fill = el("i");
    fill.style.setProperty("--w", Math.round(score(x)) + "%");
    bar.appendChild(fill);
    li.append(t, bar);
    box.appendChild(li);
  });
}

// عدّاد متحرك للأرقام
function countUp(node, to) {
  if (!node) return;
  if (reduceMotion || !Number.isFinite(to)) { node.textContent = fmt(to); return; }
  const t0 = performance.now(), dur = 1000;
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    node.textContent = fmt(Math.round(to * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// خلفية SVG مدمجة (بدون شبكة) كخطة أخيرة
function wallpaperSvg() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 1480" preserveAspectRatio="xMidYMid slice">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ee2024"/><stop offset=".55" stop-color="#6e50ff"/><stop offset="1" stop-color="#0096ff"/></linearGradient>' +
    '<radialGradient id="r" cx=".3" cy=".22" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>' +
    '<rect width="720" height="1480" fill="url(#g)"/><rect width="720" height="1480" fill="url(#r)"/>' +
    '<circle cx="560" cy="1120" r="260" fill="#fff" fill-opacity=".08"/><circle cx="130" cy="860" r="170" fill="#fff" fill-opacity=".06"/></svg>';
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function probeImage(url, ms) {
  return new Promise((resolve) => {
    const im = new Image();
    const t = setTimeout(() => resolve(false), ms);
    im.referrerPolicy = "no-referrer";
    im.onload = () => { clearTimeout(t); resolve(true); };
    im.onerror = () => { clearTimeout(t); resolve(false); };
    im.src = url;
  });
}

// طلب /api/site مرة واحدة بس (الصورة والاسم والشريط بيستخدموه)
let _site = null;
const getSite = () => (_site || (_site = fetch("/api/site").then((r) => (r.ok ? r.json() : null)).catch(() => null)));

// أول صورة تتحمّل بنجاح تكسب (بالتوازي) بدل التجربة واحدة ورا التانية
function firstLoaded(urls, ms) {
  return new Promise((resolve) => {
    let left = urls.length, done = false;
    if (!left) return resolve("");
    const fin = (u) => { if (!done) { done = true; resolve(u); } };
    const t = setTimeout(() => fin(""), ms);
    urls.forEach((u) => probeImage(u, ms).then((ok) => {
      if (ok) { clearTimeout(t); fin(u); } else if (--left === 0) { clearTimeout(t); fin(""); }
    }));
  });
}

async function loadPhoneImage() {
  const img = $("phoneImg");
  if (!img) return;
  const screen = img.parentElement;
  screen.classList.add("loading");
  img.referrerPolicy = "no-referrer";
  img.decoding = "async";
  let src = "";
  // الصورة اللي اختارها المدير من لوحة التحكم (لو موجودة) ليها الأولوية
  const o = await getSite();
  let mine = "";
  if (o) {
    if (o.hero === "file") mine = "/api/hero-image?v=" + o.heroV;
    else if (o.hero === "url" && /^https:\/\//.test(o.heroUrl || "")) mine = o.heroUrl;
  }
  if (mine) src = await firstLoaded([mine], 6000);
  if (!src) src = await firstLoaded(PHONE_IMAGES, 6000);
  if (!src) { src = wallpaperSvg(); screen.classList.add("fallback"); }
  img.src = src;
  screen.classList.remove("loading");
  requestAnimationFrame(() => img.classList.add("on"));
}

// ساعة وتاريخ شاشة القفل على الهاتف
function tickLock() {
  const d = new Date();
  const t = $("lkTime"), dt = $("lkDate");
  if (t) t.textContent = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (dt) dt.textContent = d.toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long" });
}

// ظهور العناصر تدريجيًا عند التمرير
function initReveal() {
  if (!("IntersectionObserver" in window) || reduceMotion) return;
  const els = document.querySelectorAll(".sec-head,.panel,.stats-in > div,.feat,.steps li,.weight,.faq details,.owner-card,.cta-card,.fbrand,.fcol");
  const io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
  }), { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  els.forEach((e) => {
    const idx = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
    e.classList.add("reveal");
    e.style.setProperty("--d", Math.min(idx, 6) * 70 + "ms");
    io.observe(e);
  });
}

// إيقاف الحركات المستمرة لما قسمها يبقى برّه الشاشة (نفس الشكل، استهلاك أقل)
function pauseOffscreen() {
  if (!("IntersectionObserver" in window)) return;
  [[".hero", "hero-off"], [".strip", "strip-off"]].forEach(([sel, cls]) => {
    const n = document.querySelector(sel);
    if (n) new IntersectionObserver(([e]) => document.documentElement.classList.toggle(cls, !e.isIntersecting), { rootMargin: "60px" }).observe(n);
  });
}

// اسم وصورة صاحب الموقع (بيتغيروا من لوحة المدير) — في قسم صاحب الموقع والفوتر
async function loadOwner() {
  try {
    const o = await getSite();
    if (!o) return;
    document.querySelectorAll(".ownerName").forEach((n) => { n.textContent = o.name; });
    const bn = $("siteBanner");
    if (bn) { bn.textContent = o.banner || ""; bn.hidden = !o.banner; }
    const init = [...o.name][0] || "م";
    $("footInit").textContent = init; $("secInit").textContent = init;
    if (o.bio !== undefined) $("ownerBio").textContent = o.bio;
    if (window.Features && Features.onSite) Features.onSite(o);
    if (o.hasPhoto) {
      const src = "/api/owner-photo?v=" + o.photoV;
      [["footImg", "footInit"], ["secImg", "secInit"]].forEach(([i]) => {
        const img = $(i);
        img.alt = o.name; img.src = src; img.hidden = false;
        if (window.Lightbox) Lightbox.bind(img, () => ({ items: [{ src, alt: o.name, title: o.name, sub: "صاحب الموقع" }], index: 0 }), "تكبير صورة " + o.name);
        img.addEventListener("error", () => { img.hidden = true; }, { once: true });
      });
    }
  } catch { /* نسيب الاسم الافتراضي */ }
}

// animate: كروت النتائج تدخل بحركة (بنوقفها أثناء سحب الميزانية عشان ما يحصلش وميض)
// keepLimit: «عرض المزيد» والمفضلة بيحافظوا على عدد الكروت الظاهرة
// لون الجزء المختار من شريط الميزانية (النسبة بتتحسب من القيمة الحالية)
function paintSlider() {
  const s = $("slider"), p = ((Number(s.value) - Number(s.min)) / (Number(s.max) - Number(s.min))) * 100;
  s.style.setProperty("--p", Math.min(100, Math.max(0, p)).toFixed(1) + "%");
}
document.addEventListener("community-ready", () => { if (typeof render === "function" && R && R.length) render(false, true); }, { once: true });
function render(animate, keepLimit) {
  paintSlider();
  if (!keepLimit) limit = PAGE_RES;
  const budget = Math.max(0, Number($("budget").value) || 0);
  const floor = budget * Number($("min").value);
  const brand = $("brand").value;
  const ok = (x) => (!brand || x.brand === brand) && (!flt.g5 || x.g5) && (!flt.nocn || !x.cn) && (!flt.drop || (window.Features && Features.isDrop(x)));
  const inBudget = R.filter((x) => ok(x) && x.price <= budget && x.price >= floor).sort(CMP.best);
  const stretch = R.filter((x) => ok(x) && x.price > budget && x.price <= budget * 1.12)
    .sort((a, b) => score(b) - score(a))[0];
  const showStretch = !flt.fav && stretch && (!inBudget[0] || score(stretch) - score(inBudget[0]) >= 8);

  const cmp = CMP[sortKey] || CMP.best;
  const all = (flt.fav ? R.filter((x) => ok(x) && favs.has(pkey(x))) : inBudget).slice().sort(cmp);
  const list = all.slice(0, limit);
  shownList = showStretch ? [...list, stretch] : list.slice();
  window.__resultCount = all.length; // بيستخدمه تتبّع البحث (عدد النتائج الفعلي بعد الفلاتر)

  updateFloat(budget, inBudget.length);
  renderMini(inBudget);
  const sortTxt = sortKey === "best" ? "الأفضل في الأول." : "مرتبة حسب: " + $("sort").selectedOptions[0].textContent + ".";
  let sum = "";
  if (flt.fav) sum = all.length ? `مفضلتك: ${fmt(all.length)} موبايل (من غير التقيّد بالميزانية). ${sortTxt}` : "";
  else if (all.length) sum = `لقينا ${fmt(all.length)} موبايل في حدود ${fmt(budget)} جنيه` + (all.length > list.length ? `، بنعرض أول ${fmt(list.length)}. ` : "، ") + sortTxt;
  $("summary").textContent = sum;
  const ol = $("results");
  ol.replaceChildren();
  if (!list.length) ol.appendChild(el("li", "empty", flt.fav
    ? "لسه ما حفظتش أي موبايل في المفضلة. اضغط «حفظ في المفضلة» على أي كارت وهتلاقيه هنا."
    : "مفيش موبايلات جديدة في الحدود دي. جرّب ترفع الميزانية، أو تختار \"أي سعر أقل\"، أو تشيل الفلاتر."));
  valueBest = null;
  if (inBudget.length >= 3) valueBest = inBudget.slice().sort(CMP.value)[0];
  list.forEach((x, i) => ol.appendChild(card(x, i, false, animate, i === 0 && !!TOP_LABEL[sortKey] && !flt.fav)));
  if (showStretch) {
    ol.appendChild(el("li", "summary", "لو تقدر تزود شوية، ده أحسن بفرق بسيط في السعر:"));
    ol.appendChild(card(stretch, 0, true, animate, false));
  }
  const more = $("moreRes");
  if (more) {
    more.hidden = all.length <= limit;
    more.textContent = "عرض المزيد (" + fmt(all.length - limit) + " متبقي)";
  }
  paintFavChip();
  paintUsage();
  savePrefs();
  if (window.Features && Features.onRender) Features.onRender();
}

async function load() {
  try {
    const res = await fetch("/api/phones");
    if (!res.ok) throw new Error();
    const data = await res.json();
    R = data.phones;
    if (window.Features) Features.onData(R);
    if (R.length) {
      countUp($("stPhones"), R.length);
      countUp($("stBrands"), new Set(R.map((x) => x.brand)).size);
      countUp($("stMin"), Math.min(...R.map((x) => x.price)));
      $("stUpd").textContent = data.updatedAt ? fmtDate(data.updatedAt) : "—";
    }
    [...new Set(R.map((x) => x.brand))].sort((a, b) => a.localeCompare(b, "ar")).forEach((b) => {
      const o = el("option", "", b); o.value = b; $("brand").appendChild(o);
    });
    if (pendingBrand && [...$("brand").options].some((o) => o.value === pendingBrand)) $("brand").value = pendingBrand;
    $("note").textContent =
      (data.updatedAt ? "آخر رفع للأسعار: " + fmtDate(data.updatedAt) + ". " : "") +
      "الأسعار لموبايلات جديدة وتقريبية، وبتتغير باستمرار، فتأكد من السعر الحالي من رابط المصدر قبل الشراء.";
    if (!R.length) { $("summary").textContent = "لسه مفيش أسعار مرفوعة. ارفع ملف الأسعار من لوحة المدير."; updateFloat(Number($("budget").value) || 0, 0); }
    else render(true);
  } catch {
    $("summary").textContent = "تعذّر تحميل الأسعار. حاول تاني بعد شوية.";
    updateFloat(Number($("budget").value) || 0, 0);
  }
}

let _rr = 0;
const renderSoon = () => { if (!_rr) _rr = requestAnimationFrame(() => { _rr = 0; render(false); }); };
$("budget").addEventListener("input", (e) => { $("slider").value = e.target.value; setFav(false); renderSoon(); });
$("slider").addEventListener("input", (e) => { $("budget").value = e.target.value; setFav(false); renderSoon(); });
$("brand").addEventListener("change", () => render(true));
$("min").addEventListener("change", () => { setFav(false); render(true); });
$("sort").addEventListener("change", () => { sortKey = SORTS.includes($("sort").value) ? $("sort").value : "best"; render(true); });
$("moreRes").addEventListener("click", () => { limit += PAGE_RES; render(false, true); });
$("flt").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  const k = b.dataset.k;
  flt[k] = !flt[k];
  b.setAttribute("aria-pressed", flt[k]);
  render(true);
});

// كلمة متغيّرة في العنوان
function rotateWord() {
  const node = $("rot");
  if (!node || reduceMotion) return;
  const W = ["موبايل", "كاميرا", "أداء", "صفقة"];
  let i = 0;
  setInterval(() => {
    if (document.hidden) return;
    node.classList.add("out");
    setTimeout(() => { i = (i + 1) % W.length; node.textContent = W[i]; node.classList.remove("out"); }, 350);
  }, 2600);
}

// شريط تقدّم التمرير
function initProgress() {
  const bar = $("prog");
  if (!bar) return;
  let tick = 0;
  const on = () => {
    if (tick) return;
    tick = requestAnimationFrame(() => {
      tick = 0;
      const h = document.documentElement.scrollHeight - innerHeight;
      bar.style.transform = "scaleX(" + (h > 0 ? Math.min(1, scrollY / h) : 0) + ")";
    });
  };
  addEventListener("scroll", on, { passive: true });
  on();
}

// خلفية فضائية: نجوم متلألئة + بارالاكس + شهب. بتتوقف لو الصفحة مخفية أو الكانفس خارج الشاشة.
function sky(cv, dense) {
  if (!cv || !cv.getContext) return;
  const x = cv.getContext("2d");
  const sm = innerWidth < 700, lite = sm || (navigator.hardwareConcurrency || 4) <= 4;
  const fine = matchMedia("(pointer:fine)").matches;
  let w = 0, h = 0, S = [], sh = [], mx = 0, my = 0, t = 0, last = 0, raf = 0, vis = true;
  const draw = () => {
    x.clearRect(0, 0, w, h);
    for (const s of S) {
      x.globalAlpha = reduceMotion ? 0.7 : 0.35 + 0.65 * Math.abs(Math.sin(t * s.s + s.p));
      x.fillStyle = s.c;
      const px = (s.x + mx * s.z + w) % w, py = (s.y + my * s.z + h) % h;
      if (s.r > 1.1) { x.beginPath(); x.arc(px, py, s.r, 0, 6.28); x.fill(); } else x.fillRect(px - s.r, py - s.r, s.r * 2, s.r * 2);
    }
    x.globalAlpha = 1;
    if (reduceMotion) return;
    if (Math.random() < 0.012 && sh.length < 2) sh.push({ x: Math.random() * w, y: Math.random() * h * 0.5, l: 0 });
    sh = sh.filter((m) => m.l < 30);
    for (const m of sh) {
      m.x -= 28; m.y += 14; m.l++;
      const g = x.createLinearGradient(m.x, m.y, m.x + 90, m.y - 45);
      g.addColorStop(0, "rgba(255,255,255,.9)"); g.addColorStop(1, "rgba(255,255,255,0)");
      x.strokeStyle = g; x.lineWidth = 1.6; x.beginPath(); x.moveTo(m.x, m.y); x.lineTo(m.x + 90, m.y - 45); x.stroke();
    }
    t += 0.033;
  };
  const light = () => document.documentElement.getAttribute("data-theme") === "light"; // الخلفية مخفية في الثيم الفاتح
  let scrolling = false, st = 0;
  const gap = lite ? 40 : 33;
  const loop = (ts) => { raf = requestAnimationFrame(loop); if (ts - last < gap) return; last = ts; draw(); };
  const start = () => { if (!raf && !reduceMotion && vis && !document.hidden && !light() && !scrolling) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const build = () => {
    const nw = cv.clientWidth, nh = cv.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    const d = Math.min(devicePixelRatio || 1, sm ? 1.5 : 2);
    w = nw; h = nh; cv.width = w * d; cv.height = h * d; x.setTransform(d, 0, 0, d, 0, 0);
    S = Array.from({ length: Math.min(lite ? 110 : 260, Math.floor(w * h / dense)) }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.4 + 0.3, p: Math.random() * 6.28,
      s: Math.random() * 1.5 + 0.4, z: Math.random() * 14 + 2, c: Math.random() < 0.12 ? "#ff6e64" : "#ffffff",
    }));
    draw();
  };
  if ("ResizeObserver" in window) new ResizeObserver(build).observe(cv); else { addEventListener("resize", build); build(); }
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { vis = e.isIntersecting; vis ? start() : stop(); }).observe(cv);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  new MutationObserver(() => (light() ? stop() : start())).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (lite) addEventListener("scroll", () => { // على الأجهزة الضعيفة: نوقف التلألؤ لحظة التمرير عشان التمرير يفضل ناعم
    if (!scrolling) { scrolling = true; stop(); }
    clearTimeout(st); st = setTimeout(() => { scrolling = false; start(); }, 160);
  }, { passive: true });
  if (fine && !reduceMotion) addEventListener("mousemove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  start();
}

// ميزانيات سريعة في الهيرو
document.querySelectorAll(".quick .chip[data-b]").forEach((a) => a.addEventListener("click", () => {
  $("budget").value = a.dataset.b; $("slider").value = a.dataset.b; setFav(false); render(true);
}));

// بحث سريع من الهيرو: اكتب الميزانية واضغط، ينقلك للنتائج
(function () {
  const hb = $("heroBudget"), go = $("heroGo");
  if (!hb || !go) return;
  const run = () => {
    const v = Number(hb.value);
    if (!v) { hb.focus(); return; }
    const b = Math.min(150000, Math.max(5000, v));
    hb.value = b; $("budget").value = b; $("slider").value = b;
    setFav(false);
    render(true);
    $("search").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  go.addEventListener("click", run);
  hb.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
})();

// مسح الفلاتر: يرجّع الوضع الافتراضي
const resetBtn = $("resetFlt");
if (resetBtn) resetBtn.addEventListener("click", () => {
  flt.g5 = false; flt.nocn = true; flt.fav = false; flt.drop = false;
  sortKey = "best"; $("sort").value = "best";
  $("flt").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(!!flt[c.dataset.k])));
  $("brand").value = ""; $("min").value = "0.8";
  render(true);
});

// زر العودة لأعلى
(function () {
  const t = $("toTop");
  if (!t) return;
  const sync = () => { t.hidden = window.scrollY < 700; };
  window.addEventListener("scroll", sync, { passive: true });
  sync();
})();

// صورة الهاتف في الهيرو: الضغط عليها (أو على زر التكبير) يفتحها ملء الشاشة
(function () {
  const btn = $("phoneZoom"), im = $("phoneImg");
  if (!btn || !im || !window.Lightbox) return;
  Lightbox.bind(btn, () => {
    const src = im.currentSrc || im.src;
    return src ? { items: [{ src, alt: "صورة الهاتف", title: "" }], index: 0 } : null;
  }, "عرض صورة الهاتف ملء الشاشة");
  im.parentElement.addEventListener("click", (e) => { if (!e.target.closest(".screen-zoom")) btn.click(); });
})();

// آخر ميزانية وفلاتر وترتيب اختارها الزائر
(function restorePrefs() {
  const p = store.get("mf-prefs", null);
  if (!p || typeof p !== "object") return;
  const b = Number(p.b);
  if (Number.isFinite(b) && b >= 5000 && b <= 150000) { $("budget").value = b; $("slider").value = b; }
  if (typeof p.g5 === "boolean") flt.g5 = p.g5;
  if (typeof p.nocn === "boolean") flt.nocn = p.nocn;
  if (SORTS.includes(p.sort)) { sortKey = p.sort; $("sort").value = p.sort; }
  $("flt").querySelectorAll(".chip[data-k]").forEach((c) => c.setAttribute("aria-pressed", String(!!flt[c.dataset.k])));
})();
// رابط بميزانية جاهزة (من صفحات الميزانيات والموبايلات): /?budget=20000
// وبرضه: &sort=gaming&g5=1&brand=سامسونج&cn=1 (الرابط اللي بيطلع من زر «شارك بحثك»)
let pendingBrand = "";
(function budgetFromUrl() {
  const q = new URLSearchParams(location.search);
  const b = Number(q.get("budget"));
  if (Number.isFinite(b) && b >= 5000 && b <= 150000) { $("budget").value = b; $("slider").value = b; }
  const so = q.get("sort");
  if (SORTS.includes(so)) { sortKey = so; $("sort").value = so; }
  if (q.get("g5") === "1") flt.g5 = true;
  if (q.get("cn") === "1") flt.nocn = false;
  pendingBrand = (q.get("brand") || "").slice(0, 40);
  $("flt").querySelectorAll(".chip[data-k]").forEach((c) => c.setAttribute("aria-pressed", String(!!flt[c.dataset.k])));
})();

// نسخ/مشاركة رابط بالبحث الحالي (الميزانية والترتيب والفلاتر)
async function shareSearch() {
  const budget = Math.max(0, Number($("budget").value) || 0);
  const q = new URLSearchParams({ budget: String(budget) });
  if (sortKey !== "best") q.set("sort", sortKey);
  if (flt.g5) q.set("g5", "1");
  if (!flt.nocn) q.set("cn", "1");
  if ($("brand").value) q.set("brand", $("brand").value);
  const url = location.origin + "/?" + q.toString();
  const text = "أفضل موبايلات في حدود " + fmt(budget) + " جنيه";
  if (navigator.share) {
    try { await navigator.share({ title: document.title, text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("تم نسخ رابط البحث"); }
  catch { toast("تعذّر النسخ، انسخ الرابط من شريط المتصفح"); }
}
const shBtn = $("shareSearch");
if (shBtn) shBtn.addEventListener("click", shareSearch);
paintFavChip();

const yr = $("year");
if (yr) yr.textContent = new Date().getFullYear();
loadPhoneImage();
rotateWord();
initProgress();
(window.requestIdleCallback || ((f) => setTimeout(f, 200)))(() => sky($("sky"), innerWidth < 700 ? 16000 : 7000), { timeout: 1500 });
tickLock();
setInterval(tickLock, 30000);
initReveal();
pauseOffscreen();
loadImgMap().then(() => { if (R.length && Object.keys(IMG_MAP).length) render(false); });
load();
loadOwner();
