"use strict";
// محرك السيو: صفحات ثابتة من السيرفر (موبايل / شركة / ميزانية) + JSON-LD + sitemap.
// دوال نقية بدون اتصال بقاعدة البيانات عشان تتجرّب بسهولة (test/seo.test.js).

const SITE_NAME = "أفضل موبايل بسعرك";
const BUDGETS = [5000, 7000, 10000, 12000, 15000, 20000, 25000, 30000, 40000, 50000, 60000, 80000, 100000];

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// JSON-LD جوه <script>: نمنع إغلاق الوسم بالغلط
const ldJson = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const fmt = (n) => Number(n).toLocaleString("en-US");
const cut = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…"; };

const BRAND_EN = {
  "سامسونج": "samsung", "شاومي": "xiaomi", "آبل": "apple", "أوبو": "oppo", "ريلمي": "realme", "هونر": "honor",
  "إنفينكس": "infinix", "فيفو": "vivo", "تكنو": "tecno", "هواوي": "huawei", "ون بلس": "oneplus",
  "موتورولا": "motorola", "نوكيا": "nokia", "آيتل": "itel", "ناثينج": "nothing", "جوجل": "google",
};
const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "-").replace(/^-+|-+$/g, "");
const brandSlug = (b) => BRAND_EN[String(b).trim()] || slugify(b);
const phoneSlug = (p) => slugify(`${brandSlug(p.brand)} ${p.name} ${p.ram}gb ${p.storage}gb`);

// نفس معادلة التقييم في public/app.js (المعالج 30 + الرام 25 + التخزين 20 + الكاميرا 15 + 5G 10)
const camScore = (mp) => Math.min(1, Math.max(0, Math.log(mp / 8) / Math.log(200 / 8)));
function score(x) {
  const parts = [[25, Math.min(x.ram, 16) / 16], [20, Math.sqrt(Math.min(x.storage, 512) / 512)], [10, x.g5 ? 1 : 0]];
  if (Number.isFinite(x.cpuScore)) parts.push([30, x.cpuScore / 100]);
  if (Number.isFinite(x.camera)) parts.push([15, camScore(x.camera)]);
  const max = parts.reduce((a, [w]) => a + w, 0);
  return (parts.reduce((a, [w, v]) => a + w * v, 0) / max) * 100;
}

/* ---------- الصفحة (هيكل مشترك: هيدر + فوتر بنفس ستايل الموقع) ---------- */
const OWNER_NAME = "مجدي محمود مجدي";
function layout({ site, path, title, desc, body, ld = [], image, noindex = false, ogType = "website", extraHead = "", extraFoot = "" }) {
  const url = site + path;
  const img = image || site + "/og-image.png";
  const ownerNode = { "@type": "Person", "@id": site + "/#owner", name: OWNER_NAME, url: site + "/" };
  const graph = { "@context": "https://schema.org", "@graph": ld.length ? [...ld, ownerNode] : ld };
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#06070d">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="author" content="${OWNER_NAME}">
<meta name="robots" content="${noindex ? "noindex,follow" : "index,follow,max-image-preview:large,max-snippet:-1"}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Readex+Pro:wght@500;700&display=swap" media="print" data-fonts>
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Readex+Pro:wght@500;700&display=swap"></noscript>
<link rel="stylesheet" href="/style.css?v=14">
<script src="/theme.js?v=2"></script>
${ld.length ? `<script type="application/ld+json">${ldJson(graph)}</script>` : ""}
<link rel="stylesheet" href="/brand.css">
${extraHead}
</head>
<body class="seo-page">
<header class="hdr" id="hdr">
  <div class="container">
    <div class="hdr-in">
      <a class="logo" href="/" aria-label="${SITE_NAME}"><span class="logo-mark"><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="9" y="3" width="14" height="26" rx="4" stroke="currentColor" stroke-width="2.4"/><path d="M13.5 7h5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M13 20l2.5 2.5L20 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>بسعرك</span></a>
      <nav class="hdr-links" aria-label="التنقل"><a href="/">الرئيسية</a><a href="/#search">البحث بالميزانية</a><a href="/advisor">المستشار الذكي</a><a href="/#faq">الأسئلة</a></nav>
      <div class="hdr-end">
        <button class="icon-btn" id="themeBtn" type="button" aria-label="تبديل الثيم"><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>
        <a class="btn small hdr-cta" href="/#search">ابدأ البحث</a>
        <button class="menu-btn" id="menuBtn" type="button" aria-expanded="false" aria-controls="menuPanel" aria-label="فتح القائمة"><span></span><span></span><span></span></button>
      </div>
    </div>
    <div class="menu-panel" id="menuPanel">
      <nav class="menu-sheet" aria-label="قائمة الموبايل"><a href="/"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8M5 10v10h14V10"/></svg></i><span>الرئيسية</span><b aria-hidden="true">‹</b></a><a href="/#search"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></i><span>البحث بالميزانية</span><b aria-hidden="true">‹</b></a><a href="/#faq"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1-1.5 2M12 17h.01"/></svg></i><span>الأسئلة</span><b aria-hidden="true">‹</b></a><a class="btn menu-cta" href="/#search">ابدأ البحث بميزانيتك</a></nav>
    </div>
  </div>
</header>
<main class="container sp-main">
${body}
</main>
<footer class="ft"><div class="container"><div class="ft-card"><p class="sp-foot">${SITE_NAME} · أسعار الموبايلات الجديدة في السوق المصري بالجنيه. راجع السعر عند التاجر قبل الشراء.</p><p class="devline">جميع الحقوق محفوظة للمطور <strong>محمد أحمد حلمي</strong></p></div></div></footer>
<script src="/nav.js?v=1" defer></script>
${extraFoot}
</body>
</html>`;
}

const crumbsHtml = (items) =>
  `<nav class="sp-crumbs" aria-label="مسار التنقل">${items.map(([n, h], i) => (h && i < items.length - 1 ? `<a href="${esc(h)}">${esc(n)}</a>` : `<span>${esc(n)}</span>`)).join(" ‹ ")}</nav>`;
const crumbsLd = (site, items) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([n, h], i) => ({ "@type": "ListItem", position: i + 1, name: n, ...(h ? { item: site + h } : {}) })),
});

const specRows = (p) => [
  ["الشركة", p.brand], ["السعر", `${fmt(p.price)} جنيه`], ["المعالج", p.cpu || "غير محدد"],
  ["الرام", `${fmt(p.ram)} جيجا`], ["التخزين", `${fmt(p.storage)} جيجا`],
  ["الكاميرا الرئيسية", Number.isFinite(p.camera) ? `${fmt(p.camera)} ميجابكسل` : "غير محددة"],
  ["الشبكة", p.g5 ? "5G" : "4G / غير محدد"],
];

const phoneLink = (p) => `/phone/${phoneSlug(p)}`;
const phoneItem = (p) => `<li><a href="${esc(phoneLink(p))}"><b>${esc(p.brand)} ${esc(p.name)}</b><span>${esc(p.ram)}/${esc(p.storage)} جيجا · ${fmt(p.price)} جنيه</span></a></li>`;

/* ---------- صفحة موبايل ---------- */
function phonePage(site, p, all, hist, cm) {
  const slug = phoneSlug(p);
  const path = `/phone/${slug}`;
  const full = `${p.brand} ${p.name}`;
  const sc = Math.round(score(p));
  const title = cut(`سعر ومواصفات ${full} ${p.ram}/${p.storage} جيجا في مصر`, 70) + " | بسعرك";
  const desc = cut(`سعر ${full} في مصر ${fmt(p.price)} جنيه${p.priceDate ? ` (تحديث ${p.priceDate})` : ""}. رام ${p.ram} جيجا وتخزين ${p.storage} جيجا${p.cpu ? ` ومعالج ${p.cpu}` : ""}${p.g5 ? " ويدعم 5G" : ""}. تقييم بسعرك ${sc}/100 مع موبايلات مشابهة في السعر.`, 158);
  const similar = all.filter((x) => x !== p && !x.cn).sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price)).slice(0, 6);
  const crumbs = [["الرئيسية", "/"], [p.brand, `/brand/${brandSlug(p.brand)}`], [full, path]];
  const image = p.image && /^https:\/\//.test(p.image) ? p.image : undefined;
  const ckey = [p.brand, p.name, p.ram, p.storage].join("|").toLowerCase();
  // تقييم المستخدمين بيدخل في بيانات جوجل بس لو فيه تجارب فعلية موافَق عليها (مش بنخترع تقييم)
  const agg = cm && cm.n >= 1 && Number.isFinite(cm.avg) ? { aggregateRating: { "@type": "AggregateRating", ratingValue: String(cm.avg), reviewCount: String(cm.n), bestRating: "5", worstRating: "1" } } : {};
  const product = {
    ...agg,
    "@type": "Product", "@id": site + path + "#product", name: full, brand: { "@type": "Brand", name: p.brand },
    description: desc, url: site + path, ...(image ? { image: [image] } : {}),
    category: "الموبايلات",
    additionalProperty: specRows(p).slice(2).map(([n, v]) => ({ "@type": "PropertyValue", name: n, value: v })),
    offers: { "@type": "Offer", url: site + path, priceCurrency: "EGP", price: String(p.price), itemCondition: "https://schema.org/NewCondition", ...(p.priceDate ? { priceValidUntil: new Date(new Date(p.priceDate).getTime() + 30 * 864e5).toISOString().slice(0, 10) } : {}) },
  };
  const body = `${crumbsHtml(crumbs)}
<article class="sp-card">
  <h1>${esc(full)} <small>${esc(p.ram)}/${esc(p.storage)} جيجا</small></h1>
  <p class="sp-price"><b>${fmt(p.price)}</b> جنيه مصري${p.priceDate ? ` <span class="sp-date">آخر تحديث للسعر: ${esc(p.priceDate)}</span>` : ""}</p>
  ${image ? `<img class="sp-img" src="${esc(image)}" alt="${esc(full)}" width="220" height="220" loading="eager" referrerpolicy="no-referrer">` : ""}
  <p>${esc(desc)}</p>
  <h2>المواصفات</h2>
  <table class="sp-table"><tbody>${specRows(p).map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td></tr>`).join("")}<tr><th scope="row">تقييم بسعرك</th><td>${sc} / 100</td></tr></tbody></table>
  ${histBlock(hist, full)}
  <div class="sp-cta"><a class="btn" href="/?budget=${Math.round(p.price / 500) * 500}#search">شوف بدائل بنفس الميزانية</a>${p.url && /^https:\/\//.test(p.url) ? ` <a class="btn ghost" href="${esc(p.url)}" target="_blank" rel="nofollow noopener">المصدر</a>` : ""}</div>
  <section id="community" class="cm" data-key="${esc(ckey)}" aria-label="تجارب المستخدمين مع ${esc(full)}">
    <h2>تجارب المستخدمين</h2>
    <p class="cm-static">${cm && cm.n ? `${fmt(cm.n)} تجربة فعلية من مستخدمين، متوسط التقييم ${esc(cm.avg)} من 5${Number.isFinite(cm.recommendPct) ? `، و${esc(cm.recommendPct)}% بينصحوا بشرائه` : ""}.` : "لسه مفيش تجارب مستخدمين للموبايل ده. كن أول من يشارك تجربته."}</p>
    <noscript><p>فعّل JavaScript لقراءة التجارب وكتابة تجربتك.</p></noscript>
  </section>
  ${similar.length ? `<h2>موبايلات مشابهة في السعر</h2><ul class="sp-list">${similar.map(phoneItem).join("")}</ul>` : ""}
</article>`;
  return layout({ site, path, title, desc, body, image, ogType: "product", ld: [product, crumbsLd(site, crumbs)], extraHead: '<link rel="stylesheet" href="/community.css?v=2">', extraFoot: '<script src="/dom.js?v=1"></script>\n<script src="/cm-labels.js?v=1"></script>\n<script src="/community.js?v=2" defer></script>' });
}

/* ---------- تاريخ السعر (رسم inline + أرقام نصية) ---------- */
function histBlock(points, full) {
  const H = require("./history");
  const s = points && points.length >= 2 ? H.stats(points) : null;
  if (!s) return "";
  const d = (t) => new Date(t).toISOString().slice(0, 10);
  const dir = s.change < 0 ? `نزل ${fmt(-s.change)} جنيه (${Math.abs(s.pct)}%)` : s.change > 0 ? `زاد ${fmt(s.change)} جنيه (${s.pct}%)` : "ثابت";
  return `<section class="sp-hist" aria-label="تاريخ سعر ${esc(full)}"><h2>تاريخ سعر ${esc(full)}</h2>
  ${H.sparkSvg(points)}
  <p>من ${d(points[0].t)}: السعر ${dir}. أقل سعر ${fmt(s.min)} جنيه (${d(s.minAt)}) وأعلى سعر ${fmt(s.max)} جنيه (${d(s.maxAt)}).</p></section>`;
}

/* ---------- صفحة شركة ---------- */
function brandPage(site, brand, list) {
  const path = `/brand/${brandSlug(brand)}`;
  const items = [...list].sort((a, b) => score(b) - score(a));
  const min = Math.min(...items.map((x) => x.price)), max = Math.max(...items.map((x) => x.price));
  const title = `موبايلات ${brand} في مصر: الأسعار والمواصفات | بسعرك`;
  const desc = cut(`${items.length} موبايل من ${brand} بأسعار من ${fmt(min)} إلى ${fmt(max)} جنيه في السوق المصري، مرتبة بالتقييم حسب المعالج والرام والتخزين والكاميرا.`, 158);
  const crumbs = [["الرئيسية", "/"], [brand, path]];
  const cheapest = [...items].sort((a, b) => a.price - b.price)[0];
  const strongest = [...items].filter((x) => Number.isFinite(x.cpuScore)).sort((a, b) => b.cpuScore - a.cpuScore)[0];
  const n5g = items.filter((x) => x.g5).length;
  const facts = [
    [`كام أرخص موبايل من ${brand}؟`, `${cheapest.name} بسعر ${fmt(cheapest.price)} جنيه.`],
    [`إيه أفضل موبايل من ${brand} حسب التقييم؟`, `${items[0].name} بتقييم ${Math.round(score(items[0]))}/100 وسعره ${fmt(items[0].price)} جنيه.`],
    ...(strongest ? [[`أقوى معالج في موبايلات ${brand}؟`, `${strongest.name} بمعالج ${strongest.cpu}.`]] : []),
    [`كام موبايل من ${brand} بيدعم 5G؟`, `${n5g} من ${items.length} موبايل.`],
  ];
  const body = `${crumbsHtml(crumbs)}
<article class="sp-card">
  <h1>موبايلات ${esc(brand)} في مصر</h1>
  <p>${esc(desc)}</p>
  <ul class="sp-facts">${facts.map(([q, a]) => `<li><b>${esc(q)}</b> ${esc(a)}</li>`).join("")}</ul>
  <ol class="sp-list">${items.map(phoneItem).join("")}</ol>
  <div class="sp-cta"><a class="btn" href="/#search">ابحث بميزانيتك</a></div>
</article>`;
  const ld = [crumbsLd(site, crumbs), { "@type": "FAQPage", mainEntity: facts.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }, { "@type": "ItemList", name: `موبايلات ${brand}`, numberOfItems: items.length, itemListElement: items.slice(0, 30).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: site + phoneLink(p), name: `${p.brand} ${p.name}` })) }];
  return layout({ site, path, title, desc, body, ld });
}

/* ---------- صفحة ميزانية ---------- */
function budgetPage(site, amount, all) {
  const path = `/budget/${amount}`;
  const pool = all.filter((p) => !p.cn && p.price <= amount);
  const items = pool.sort((a, b) => score(b) - score(a)).slice(0, 12);
  const title = `أفضل موبايل بـ ${fmt(amount)} جنيه في مصر ${new Date().getFullYear()} | بسعرك`;
  const desc = cut(`ترتيب أفضل موبايلات في حدود ${fmt(amount)} جنيه في السوق المصري${items[0] ? `، الأول ${items[0].brand} ${items[0].name}` : ""}. مقارنة بالمعالج والرام والتخزين والكاميرا وأسعار محدّثة.`, 158);
  const crumbs = [["الرئيسية", "/"], [`ميزانية ${fmt(amount)} جنيه`, path]];
  const idx = BUDGETS.indexOf(amount);
  const near = [BUDGETS[idx - 1], BUDGETS[idx + 1]].filter(Boolean);
  const body = `${crumbsHtml(crumbs)}
<article class="sp-card">
  <h1>أفضل موبايل بـ ${fmt(amount)} جنيه</h1>
  <p>${esc(desc)} النسخ الصينية مستبعدة.</p>
  ${items.length ? `<table class="sp-table"><thead><tr><th>#</th><th>الموبايل</th><th>السعر</th><th>رام/تخزين</th><th>التقييم</th></tr></thead><tbody>${items.map((p, i) => `<tr><td>${i + 1}</td><td><a href="${esc(phoneLink(p))}">${esc(p.brand)} ${esc(p.name)}</a></td><td>${fmt(p.price)}</td><td>${esc(p.ram)}/${esc(p.storage)}</td><td>${Math.round(score(p))}</td></tr>`).join("")}</tbody></table>` : `<p>مفيش موبايلات في الحدود دي حاليًا.</p>`}
  <div class="sp-cta"><a class="btn" href="/?budget=${amount}#search">عدّل الميزانية والفلاتر</a></div>
  ${near.length ? `<p class="sp-near">ميزانيات قريبة: ${near.map((b) => `<a href="/budget/${b}">${fmt(b)} جنيه</a>`).join(" · ")}</p>` : ""}
</article>`;
  const ld = [crumbsLd(site, crumbs), { "@type": "ItemList", name: `أفضل موبايل بـ ${fmt(amount)} جنيه`, numberOfItems: items.length, itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: site + phoneLink(p), name: `${p.brand} ${p.name}` })) }];
  return layout({ site, path, title, desc, body, ld });
}

function notFoundPage(site) {
  return layout({ site, path: "/404", title: "الصفحة مش موجودة | بسعرك", desc: "الصفحة المطلوبة مش موجودة.", noindex: true,
    body: `<article class="sp-card"><h1>الصفحة مش موجودة</h1><p>الرابط ده غلط أو الموبايل اتشال من الموقع.</p><div class="sp-cta"><a class="btn" href="/">الرجوع للرئيسية</a></div></article>` });
}

/* ---------- روابط داخلية للصفحة الرئيسية + sitemap ---------- */
function brandsPage(site, all) {
  const path = "/brands";
  const groups = new Map();
  for (const p of all) { const g = groups.get(p.brand) || { n: 0, min: Infinity, max: 0 }; g.n++; g.min = Math.min(g.min, p.price); g.max = Math.max(g.max, p.price); groups.set(p.brand, g); }
  const rows = [...groups.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0], "ar"));
  const title = "كل شركات الموبايلات في مصر: الأسعار والعدد | بسعرك";
  const desc = cut(`${rows.length} شركة موبايلات و${all.length} موبايل بأسعار محدّثة في السوق المصري. اختار الشركة وشوف أرخص وأفضل موبايلاتها.`, 158);
  const crumbs = [["الرئيسية", "/"], ["الشركات", path]];
  const body = `${crumbsHtml(crumbs)}
<article class="sp-card"><h1>شركات الموبايلات في مصر</h1><p>${esc(desc)}</p>
<ul class="sp-list">${rows.map(([b, g]) => `<li><a href="/brand/${brandSlug(b)}"><span>${esc(b)}</span> <small>${g.n} موبايل · من ${fmt(g.min)} إلى ${fmt(g.max)} جنيه</small></a></li>`).join("")}</ul>
<div class="sp-cta"><a class="btn" href="/#search">ابحث بميزانيتك</a></div></article>`;
  return layout({ site, path, title, desc, body, ld: [crumbsLd(site, crumbs)] });
}

function homeLinks(all) {
  const brands = [...new Set(all.map((p) => p.brand))].sort();
  return `<div class="container"><div class="sec-head"><h2>تصفّح حسب الميزانية أو الشركة</h2></div>
<nav class="sp-links" aria-label="تصفح الموبايلات"><ul>${BUDGETS.map((b) => `<li><a href="/budget/${b}">أفضل موبايل بـ ${fmt(b)} جنيه</a></li>`).join("")}</ul>
<ul>${brands.map((b) => `<li><a href="/brand/${brandSlug(b)}">موبايلات ${esc(b)}</a></li>`).join("")}<li><a href="/brands">كل الشركات</a></li></ul></nav></div>`;
}

function sitemap(site, all, lastmod) {
  const lm = lastmod ? `<lastmod>${lastmod}</lastmod>` : "";
  const u = (p, pr, cf) => `  <url><loc>${esc(site + p)}</loc>${lm}<changefreq>${cf}</changefreq><priority>${pr}</priority></url>`;
  const brands = [...new Set(all.map((p) => p.brand))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
    u("/", "1.0", "daily"),
    u("/brands", "0.7", "weekly"),
    u("/advisor", "0.7", "weekly"),
    ...BUDGETS.map((b) => u(`/budget/${b}`, "0.8", "daily")),
    ...brands.map((b) => u(`/brand/${brandSlug(b)}`, "0.7", "weekly")),
    ...all.map((p) => u(phoneLink(p), "0.6", "weekly")),
  ].join("\n")}\n</urlset>\n`;
}

// صفحة «المستشار الذكي»: هيكل من السيرفر (هيدر وفوتر ومحرّكات البحث) والتفاعل كله في public/advisor.js
function advisorPage(site) {
  const path = "/advisor";
  const title = "المستشار الذكي: اختار أنسب موبايل لميزانيتك واحتياجك | بسعرك";
  const desc = cut("جاوب على كام سؤال عن ميزانيتك واستخدامك وأولوياتك، والمستشار بيقيّم موبايلات الموقع ويطلعلك أنسب 3 لـ 5 ترشيحات بنسبة توافق وأسباب واضحة.", 158);
  const crumbs = [["الرئيسية", "/"], ["المستشار الذكي", path]];
  const body = `${crumbsHtml(crumbs)}
<section class="adv" id="advisor" aria-label="المستشار الذكي لاختيار الموبايل">
  <div class="adv-loading" role="status"><span class="adv-spin" aria-hidden="true"></span> جاري تجهيز المستشار...</div>
  <noscript><p class="sp-card">المستشار الذكي محتاج JavaScript. تقدر تستخدم <a href="/#search">البحث بالميزانية</a> بدلًا منه.</p></noscript>
</section>`;
  const app = { "@type": "WebApplication", name: "المستشار الذكي لاختيار الموبايل", url: site + path, applicationCategory: "ShoppingApplication", operatingSystem: "Web", inLanguage: "ar", offers: { "@type": "Offer", price: "0", priceCurrency: "EGP" } };
  return layout({ site, path, title, desc, body, ld: [app, crumbsLd(site, crumbs)], extraHead: '<link rel="stylesheet" href="/advisor.css?v=2">', extraFoot: '<script src="/dom.js?v=1"></script>\n<script src="/cm-labels.js?v=1"></script>\n<script src="/advisor-engine.js?v=1"></script>\n<script src="/advisor.js?v=2" defer></script>'  });
}

module.exports = { advisorPage, BUDGETS, esc, slugify, brandSlug, phoneSlug, score, cut, phonePage, brandPage, brandsPage, budgetPage, notFoundPage, homeLinks, sitemap };
