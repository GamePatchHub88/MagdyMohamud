"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const fmtDate = (s) => {
  const d = new Date(s);
  return isNaN(d) ? "" : d.toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
};
const flt = { g5: false, nocn: true };
let R = [];
const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// صورة الهاتف في الهيرو بتتجلب من الإنترنت. لو الرابط الأول فشل بنجرّب اللي بعده،
// ولو كلهم فشلوا بتظهر خلفية متدرّجة بدل الصورة.
// لتغيير الصورة: حط أي رابط https هنا، واتأكد إن الدومين مسموح في img-src داخل server.js
// (المسموح حاليًا: picsum.photos و images.unsplash.com).
const PHONE_IMAGES = [
  "https://picsum.photos/seed/bsaarak-aurora/720/1480",
  "https://picsum.photos/seed/bsaarak-city/720/1480",
];

// الترتيب (من 100): المعالج 30 + الرام 25 + التخزين 20 + الكاميرا 15 + 5G 10.
// لو المعالج أو الكاميرا مش متسجّلين لموبايل، بنحسب له من باقي المواصفات بس (من غير ما نخمّن رقم).
const camScore = (mp) => Math.min(1, Math.max(0, Math.log(mp / 8) / Math.log(200 / 8)));
function score(x) {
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
const cpuTier = (s) => (s >= 85 ? "فلاجشيب" : s >= 65 ? "قوي" : s >= 45 ? "متوسط" : s >= 25 ? "اقتصادي" : "أساسي");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function card(x, i, extra, animate) {
  const li = el("li", "card" + (i === 0 && !extra ? " top" : "") + (animate ? " enter" : ""));
  li.style.setProperty("--i", Math.min(i, 9));
  const head = el("div", "head");
  const l = el("div");
  const h = el("h2", "name", x.name);
  if (i === 0 && !extra) h.appendChild(el("span", "badge", "الأفضل"));
  if (extra) h.appendChild(el("span", "badge warn", "أغلى من ميزانيتك"));
  l.append(h, el("div", "brand", x.brand));
  const p = el("div", "price", fmt(x.price) + " ");
  p.appendChild(el("small", "", "جنيه"));
  head.append(l, p);

  const dl = el("dl", "specs");
  const cpuTxt = x.cpu ? (Number.isFinite(x.cpuScore) ? `${x.cpu} · ${cpuTier(x.cpuScore)}` : x.cpu) : "غير محدد";
  const camTxt = Number.isFinite(x.camera) ? fmt(x.camera) + " ميجابكسل" : "غير محددة";
  [["المعالج", cpuTxt], ["الرام", fmt(x.ram) + " جيجا"], ["التخزين", fmt(x.storage) + " جيجا"], ["الكاميرا الرئيسية", camTxt], ["الشبكة", x.g5 ? "5G" : "4G / غير محدد"]].forEach(([a, b]) => {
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
  li.append(head, dl, meter, src);
  return li;
}

// كروت الهاتف في الهيرو بتعكس البحث الحالي لحظيًا
function updateFloat(budget, count) {
  $("flBudget").textContent = fmt(budget) + " جنيه";
  $("flCount").textContent = count ? fmt(count) + " موبايل" : "لا يوجد";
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

// صورة الهاتف من الإنترنت مع بدائل
function loadPhoneImage() {
  const img = $("phoneImg");
  if (!img) return;
  const screen = img.parentElement;
  let i = 0;
  screen.classList.add("loading");
  img.referrerPolicy = "no-referrer";
  img.decoding = "async";
  img.addEventListener("load", () => {
    screen.classList.remove("loading");
    requestAnimationFrame(() => img.classList.add("on"));
  });
  img.addEventListener("error", () => {
    if (i < PHONE_IMAGES.length) img.src = PHONE_IMAGES[i++];
    else { screen.classList.remove("loading"); screen.classList.add("fallback"); }
  });
  img.src = PHONE_IMAGES[i++];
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
  const els = document.querySelectorAll(".sec-head,.panel,.stats-in > div,.feat,.steps li,.weight,.faq details,.owner-card,.cta-in,.fbrand,.fcol");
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

// اسم وصورة صاحب الموقع (بيتغيروا من لوحة المدير) — في قسم صاحب الموقع والفوتر
async function loadOwner() {
  try {
    const res = await fetch("/api/site");
    if (!res.ok) return;
    const o = await res.json();
    document.querySelectorAll(".ownerName").forEach((n) => { n.textContent = o.name; });
    const init = [...o.name][0] || "م";
    $("footInit").textContent = init; $("secInit").textContent = init;
    if (o.bio !== undefined) $("ownerBio").textContent = o.bio;
    if (o.hasPhoto) {
      const src = "/api/owner-photo?v=" + o.photoV;
      [["footImg", "footInit"], ["secImg", "secInit"]].forEach(([i]) => {
        const img = $(i);
        img.alt = o.name; img.src = src; img.hidden = false;
        img.addEventListener("error", () => { img.hidden = true; }, { once: true });
      });
    }
  } catch { /* نسيب الاسم الافتراضي */ }
}

// animate: كروت النتائج تدخل بحركة (بنوقفها أثناء سحب الميزانية عشان ما يحصلش وميض)
function render(animate) {
  const budget = Math.max(0, Number($("budget").value) || 0);
  const floor = budget * Number($("min").value);
  const brand = $("brand").value;
  const ok = (x) => (!brand || x.brand === brand) && (!flt.g5 || x.g5) && (!flt.nocn || !x.cn);
  const list = R.filter((x) => ok(x) && x.price <= budget && x.price >= floor)
    .sort((a, b) => score(b) - score(a) || b.price - a.price).slice(0, 8);
  const stretch = R.filter((x) => ok(x) && x.price > budget && x.price <= budget * 1.12)
    .sort((a, b) => score(b) - score(a))[0];
  const showStretch = stretch && (!list[0] || score(stretch) - score(list[0]) >= 8);

  updateFloat(budget, list.length);
  $("summary").textContent = list.length ? `لقينا ${fmt(list.length)} موبايل في حدود ${fmt(budget)} جنيه، الأفضل في الأول.` : "";
  const ol = $("results");
  ol.replaceChildren();
  if (!list.length) ol.appendChild(el("li", "empty", "مفيش موبايلات جديدة في الحدود دي. جرّب ترفع الميزانية، أو تختار \"أي سعر أقل\"، أو تشيل الفلاتر."));
  list.forEach((x, i) => ol.appendChild(card(x, i, false, animate)));
  if (showStretch) {
    ol.appendChild(el("li", "summary", "لو تقدر تزود شوية، ده أحسن بفرق بسيط في السعر:"));
    ol.appendChild(card(stretch, 0, true, animate));
  }
}

async function load() {
  try {
    const res = await fetch("/api/phones");
    if (!res.ok) throw new Error();
    const data = await res.json();
    R = data.phones;
    if (R.length) {
      countUp($("stPhones"), R.length);
      countUp($("stBrands"), new Set(R.map((x) => x.brand)).size);
      countUp($("stMin"), Math.min(...R.map((x) => x.price)));
      $("stUpd").textContent = data.updatedAt ? fmtDate(data.updatedAt) : "—";
    }
    [...new Set(R.map((x) => x.brand))].sort((a, b) => a.localeCompare(b, "ar")).forEach((b) => {
      const o = el("option", "", b); o.value = b; $("brand").appendChild(o);
    });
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

$("budget").addEventListener("input", (e) => { $("slider").value = e.target.value; render(false); });
$("slider").addEventListener("input", (e) => { $("budget").value = e.target.value; render(false); });
$("brand").addEventListener("change", () => render(true));
$("min").addEventListener("change", () => render(true));
$("flt").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  const k = b.dataset.k;
  flt[k] = !flt[k];
  b.setAttribute("aria-pressed", flt[k]);
  render(true);
});
const yr = $("year");
if (yr) yr.textContent = new Date().getFullYear();
loadPhoneImage();
tickLock();
setInterval(tickLock, 30000);
initReveal();
load();
loadOwner();
