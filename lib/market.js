"use strict";
// مركز استخبارات السوق: تحليل بيانات الموقع الفعلية (الموبايلات، سجل الأسعار، إحصائيات الزوار، فحص الروابط).
// كل الدوال نقية (بدون قاعدة بيانات) عشان تتختبر (test/market.test.js). مفيش أي رقم بيتخمّن:
// لو البيانات مش كفاية الدالة بترجّع sample صغير والواجهة بتقول «بيانات قليلة».

const { BUCKETS, phoneHash } = require("./analytics");
const { score, brandSlug } = require("./seo");

const MIN_DEMAND = 10;      // أقل عدد أحداث عشان نعتبر الفئة «عليها طلب» (تحت كده الأرقام ضوضاء)
const STALE_DAYS = 30;
const BIG_CHANGE_PCT = 10;
const WEIGHT = { view: 1, share: 2, fav: 2, cmp: 3, alert: 3 }; // وزن الاهتمام بالموبايل
const PH_EVENTS = ["view", "cmp", "fav", "share", "alert"];
const fmt = (n) => Number(n).toLocaleString("en-US");
const fin = Number.isFinite;
const dayMs = 864e5;
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (r) => `${r.brand}|${r.name}|${r.ram}|${r.storage}`.toLowerCase();
const median = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

/* ---------- فئات الأسعار (نفس حدود إحصائيات الزوار) ---------- */
const BANDS = BUCKETS.map((hi, i) => ({ lo: i ? BUCKETS[i - 1] : 0, hi, label: i ? `${fmt(BUCKETS[i - 1])} – ${fmt(hi)}` : `حتى ${fmt(hi)}` }));
const bandOf = (price) => BANDS.find((b) => price <= b.hi) || BANDS[BANDS.length - 1];
// فئة بتتحسب لو مدى الفلتر (min/max) بيلمسها
const bandInRange = (b, f) => (!f.min || b.hi >= f.min) && (!f.max || b.lo < f.max);

// نمو بين فترتين. بنرجّع dir=new لو الفترة اللي قبلها صفر، و na لو العينة صغيرة جدًا
function growth(cur, prev, minSample = 5) {
  if (cur + prev < minSample) return { pct: null, dir: "na" };
  if (!prev) return { pct: null, dir: "new" };
  const p = pct(cur, prev);
  return { pct: p, dir: p > 5 ? "up" : p < -5 ? "down" : "flat" };
}

/* ---------- تجميع إحصائيات الأيام ---------- */
const blank = () => ({ totals: { visits: 0, uv: 0, searches: 0, adv: 0, view: 0, cmp: 0, fav: 0, share: 0, alert: 0 }, bk: {}, bz: {}, bl: {}, us: {}, ab: {}, al: {}, au: {}, ap: {}, apl: {}, phones: {}, brands: {}, hours: Array(24).fill(0), daily: [], days: 0, withData: 0 });
const add = (o, k, v) => { if (fin(v) && v) o[k] = (o[k] || 0) + v; };

// docs: مستندات الأيام. بنحسب فترتين: الحالية (آخر n يوم) والسابقة (n يوم قبلها).
function aggregate(docs, days, now = new Date()) {
  const by = new Map((docs || []).map((d) => [String(d._id), d]));
  const mk = (from) => {
    const a = blank();
    a.days = days;
    for (let i = days - 1; i >= 0; i--) {
      const day = dayKey(new Date(now).getTime() - (from + i) * dayMs);
      const d = by.get(day);
      const row = { day, visits: 0, searches: 0, view: 0, cmp: 0, fav: 0, share: 0, adv: 0, _ph: d ? d.ph : null };
      if (d) {
        a.withData++;
        for (const k of Object.keys(a.totals)) { a.totals[k] += d[k] || 0; if (k in row) row[k] = d[k] || 0; }
        for (const g of ["bk", "bz", "bl", "us", "ab", "al", "au", "ap", "apl"]) for (const [k, v] of Object.entries(d[g] || {})) add(a[g], k, v);
        for (const [h, v] of Object.entries(d.hr || {})) if (a.hours[h] !== undefined) a.hours[h] += v;
        for (const [h, ev] of Object.entries(d.ph || {})) {
          const p = a.phones[h] || (a.phones[h] = { name: "", view: 0, cmp: 0, fav: 0, share: 0, alert: 0 });
          p.name = (d.pn && d.pn[h]) || p.name;
          for (const e of PH_EVENTS) p[e] += ev[e] || 0;
        }
        for (const [h, n] of Object.entries(d.bn || {})) {
          const b = a.brands[h] || (a.brands[h] = { name: "", n: 0, z: 0 });
          b.name = (d.bnn && d.bnn[h]) || b.name; b.n += n; b.z += (d.bnz && d.bnz[h]) || 0;
        }
      }
      a.daily.push(row);
    }
    return a;
  };
  return { cur: mk(0), prev: mk(days) };
}

// فلاتر: { brand, min, max }. بنربط هاش الموبايل بالموبايل الحالي.
function normFilters(f) {
  f = f || {};
  const n = (v) => { v = Number(v); return fin(v) && v > 0 ? v : 0; };
  return { brand: String(f.brand || "").slice(0, 40), min: n(f.min), max: n(f.max) };
}
const filtering = (f) => !!(f.brand || f.min || f.max);
const phoneOk = (p, f) => (!f.brand || p.brand === f.brand) && (!f.min || p.price >= f.min) && (!f.max || p.price <= f.max);
const hashMap = (phones) => new Map(phones.map((p) => [phoneHash(p.key || keyOf(p)), p]));
const interest = (e) => PH_EVENTS.reduce((a, k) => a + (e[k] || 0) * WEIGHT[k], 0);

// نفس حساب الاهتمام لفترتين، بعد تطبيق الفلتر. بيرجّع قائمة موبايلات (حاليًا موجودة بس لو فيه فلتر)
function phoneInterest(agg, hm, f) {
  const out = [];
  for (const [h, c] of Object.entries(agg.cur.phones)) {
    const p = hm.get(h);
    if (p ? !phoneOk(p, f) : filtering(f)) continue;
    const pv = agg.prev.phones[h] || {};
    out.push({ hash: h, key: p ? p.key : null, id: p ? p.id : null, name: p ? `${p.brand} ${p.name}` : c.name || "(موبايل محذوف)", brand: p ? p.brand : "", price: p ? p.price : null, removed: !p, ...Object.fromEntries(PH_EVENTS.map((e) => [e, c[e] || 0])), score: interest(c), prevScore: interest(pv) });
  }
  return out;
}

/* ---------- 1) تحليل الطلب ---------- */
function demand(phones, agg, filters) {
  const f = normFilters(filters);
  const hm = hashMap(phones);
  const list = phoneInterest(agg, hm, f);
  const top = (ev, n = 8) => list.filter((x) => x[ev] > 0).sort((a, b) => b[ev] - a[ev]).slice(0, n)
    .map((x) => ({ name: x.name, id: x.id, price: x.price, count: x[ev], prev: (agg.prev.phones[x.hash] || {})[ev] || 0, growth: growth(x[ev], (agg.prev.phones[x.hash] || {})[ev] || 0) }));
  const bands = BANDS.filter((b) => bandInRange(b, f)).map((b) => {
    const s = agg.cur.bk[b.hi] || 0, ps = agg.prev.bk[b.hi] || 0, a = agg.cur.ab[b.hi] || 0;
    return { band: b.label, hi: b.hi, searches: s, adv: a, demand: s + 2 * a, prev: ps + 2 * (agg.prev.ab[b.hi] || 0), growth: growth(s + 2 * a, ps + 2 * (agg.prev.ab[b.hi] || 0)) };
  });
  const bsum = bands.reduce((a, b) => a + b.demand, 0);
  bands.forEach((b) => { b.share = bsum ? Math.round((b.demand / bsum) * 100) : 0; });
  // الشركات: بحث مباشر بالشركة + اهتمام بموبايلاتها (بعد الفلتر)
  const perBrand = new Map();
  const bump = (name, k, v) => { if (!name) return; const o = perBrand.get(name) || { name, searches: 0, interest: 0 }; o[k] += v; perBrand.set(name, o); };
  for (const [h, b] of Object.entries(agg.cur.brands)) if (!f.brand || b.name === f.brand) bump(b.name, "searches", b.n);
  for (const x of list) if (x.brand) bump(x.brand, "interest", x.score);
  const brands = [...perBrand.values()].sort((a, b) => b.searches * 3 + b.interest - (a.searches * 3 + a.interest)).slice(0, 10);
  const sample = list.reduce((a, x) => a + x.view + x.cmp + x.fav + x.share + x.alert, 0) + bsum;
  return {
    sample, note: "الموقع بيبحث بالميزانية مش بكتابة اسم موبايل، فـ«الأكتر اهتمامًا» مبني على المشاهدة والمقارنة والمفضلة والمشاركة والتنبيه.",
    interested: list.sort((a, b) => b.score - a.score).slice(0, 10).map((x) => ({ name: x.name, id: x.id, price: x.price, score: x.score, view: x.view, cmp: x.cmp, fav: x.fav, share: x.share, alert: x.alert, growth: growth(x.score, x.prevScore) })),
    viewed: top("view"), favorited: top("fav"), compared: top("cmp"), bands, brands,
    brandSearchNote: filtering(f) && !f.brand ? "فلتر السعر مش بيأثر على بحث الشركات." : "",
  };
}

/* ---------- 2) فرص السوق ---------- */
function opportunities(phones, agg, filters) {
  const f = normFilters(filters);
  const pool = phones.filter((p) => !p.cn);
  const supplyBy = (b) => pool.filter((p) => p.price > b.lo && p.price <= b.hi && (!f.brand || p.brand === f.brand)).length;
  const bands = BANDS.filter((b) => bandInRange(b, f)).map((b) => {
    const s = agg.cur.bk[b.hi] || 0, a = agg.cur.ab[b.hi] || 0, z = agg.cur.bz[b.hi] || 0, l = agg.cur.bl[b.hi] || 0;
    const ps = (agg.prev.bk[b.hi] || 0) + 2 * (agg.prev.ab[b.hi] || 0);
    return { band: b.label, hi: b.hi, supply: supplyBy(b), searches: s, adv: a, demand: s + 2 * a, zero: z, low: l, unmetPct: s ? Math.round(((z + l) / s) * 100) : 0, advLow: agg.cur.al[b.hi] || 0, growth: growth(s + 2 * a, ps) };
  });
  const totD = bands.reduce((a, b) => a + b.demand, 0), totS = bands.reduce((a, b) => a + b.supply, 0);
  const med = median(bands.map((b) => b.supply)) || 0;
  bands.forEach((b) => {
    b.demandShare = totD ? Math.round((b.demand / totD) * 100) : 0;
    b.supplyShare = totS ? Math.round((b.supply / totS) * 100) : 0;
    b.ratio = totD && totS ? Math.round(((b.demand / totD) / Math.max(b.supply / totS, 0.02)) * 10) / 10 : null;
    // فجوة: عرض قليل (أقل من نص الوسيط أو 3) وطلب كافي، أو طلب أكبر بكتير من نصيبها في العرض
    b.gap = b.demand >= MIN_DEMAND && (b.supply <= Math.max(3, Math.floor(med * 0.5)) || (b.ratio !== null && b.ratio >= 1.8));
    b.thin = b.supply < 3;
  });
  // تغطية الشركات
  const supplyBrand = new Map(); pool.forEach((p) => supplyBrand.set(p.brand, (supplyBrand.get(p.brand) || 0) + 1));
  const hm = hashMap(phones);
  const li = phoneInterest(agg, hm, { brand: "", min: f.min, max: f.max });
  const intBrand = new Map();
  for (const x of li) if (x.brand) intBrand.set(x.brand, (intBrand.get(x.brand) || 0) + x.score);
  for (const b of Object.values(agg.cur.brands)) if (b.name) intBrand.set(b.name, (intBrand.get(b.name) || 0) + b.n * 3);
  const totI = [...intBrand.values()].reduce((a, b) => a + b, 0), totSB = pool.length;
  const brands = [...new Set([...supplyBrand.keys(), ...intBrand.keys()])].map((name) => {
    const sup = supplyBrand.get(name) || 0, it = intBrand.get(name) || 0;
    const is = totI ? it / totI : 0, ss = totSB ? sup / totSB : 0;
    return { name, supply: sup, interest: it, interestShare: Math.round(is * 100), supplyShare: Math.round(ss * 100), ratio: ss ? Math.round((is / ss) * 10) / 10 : (it ? null : 0), need: it >= MIN_DEMAND && (sup < 3 || is >= 1.5 * ss) };
  }).sort((a, b) => b.interest - a.interest).slice(0, 15);
  // موبايلات عليها اهتمام وبدائلها قليلة: بدائل = نفس السعر (±15%) وتقييم قريب أو أعلى
  const noAlt = [];
  for (const x of li.sort((a, b) => b.score - a.score).slice(0, 15)) {
    const p = hm.get(x.hash);
    if (!p || x.score < MIN_DEMAND) continue;
    const s = score(p);
    const alts = pool.filter((o) => o !== p && Math.abs(o.price - p.price) <= p.price * 0.15 && score(o) >= s - 3);
    if (alts.length < 2) noAlt.push({ name: x.name, id: x.id, price: p.price, interest: x.score, alternatives: alts.length, score: Math.round(s) });
  }
  // فجوات من سلوك المستشار: الأولويات اللي ترشيحاتها ضعيفة
  const advGaps = Object.entries(agg.cur.ap).map(([c, n]) => ({ criterion: c, runs: n, weak: agg.cur.apl[c] || 0, weakPct: n ? Math.round(((agg.cur.apl[c] || 0) / n) * 100) : 0 })).filter((x) => x.runs >= 5).sort((a, b) => b.weakPct - a.weakPct);
  const brandZero = Object.values(agg.cur.brands).filter((b) => b.z > 0).map((b) => ({ name: b.name, searches: b.n, zero: b.z })).sort((a, b) => b.zero - a.zero).slice(0, 8);
  return { bands, brands, noAlternatives: noAlt, advisorGaps: advGaps, brandZero, sample: totD };
}

/* ---------- 3) مراقبة الأسعار ---------- */
function priceMonitor(phones, rows, now = Date.now(), opts = {}) {
  const f = normFilters(opts);
  const th = { stale: opts.staleDays || STALE_DAYS, change: opts.changePct || BIG_CHANGE_PCT, days: opts.days || 30 };
  const by = new Map(phones.map((p) => [p.key || keyOf(p), p]));
  const since = now - th.days * dayMs;
  const histCount = new Map();
  (rows || []).forEach((r) => histCount.set(r.key, (histCount.get(r.key) || 0) + 1));
  const changes = (rows || []).filter((r) => r.prev != null && r.prev > 0 && new Date(r.at).getTime() >= since).map((r) => {
    const p = by.get(r.key);
    return { key: r.key, id: p ? p.id : null, name: p ? `${p.brand} ${p.name}` : r.key.split("|").slice(0, 2).join(" "), brand: p ? p.brand : "", at: r.at, from: r.prev, to: r.price, pct: pct(r.price, r.prev), src: r.src || "", removed: !p, hist: histCount.get(r.key) || 0 };
  }).filter((c) => Math.abs(c.pct) >= th.change && (!f.brand || c.brand === f.brand) && (!f.min || c.to >= f.min) && (!f.max || c.to <= f.max)).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));

  const list = phones.filter((p) => phoneOk(p, f));
  const anomalies = [];
  // (أ) نسخة أكبر (رام وتخزين أكتر) سعرها أقل من النسخة الأصغر من نفس الموديل
  const groups = new Map();
  for (const p of list) { const g = `${p.brand}|${p.name}`.toLowerCase(); (groups.get(g) || groups.set(g, []).get(g)).push(p); }
  for (const g of groups.values()) for (const a of g) for (const b of g) {
    if (a !== b && a.ram >= b.ram && a.storage >= b.storage && (a.ram > b.ram || a.storage > b.storage) && a.price < b.price * 0.95)
      anomalies.push({ type: "variant", id: a.id, name: `${a.brand} ${a.name} ${a.ram}/${a.storage}`, price: a.price, detail: `أرخص من نسخة أصغر (${b.ram}/${b.storage}) سعرها ${fmt(b.price)}`, ref: b.price, severity: "high" });
  }
  // (ب) سعر بعيد جدًا عن وسيط موبايلات بتقييم قريب (±6) ونفس النوع (صيني/عادي)، بشرط 5 موبايلات على الأقل للمقارنة
  for (const p of list) {
    const s = score(p);
    const peers = phones.filter((o) => o !== p && o.cn === p.cn && Math.abs(score(o) - s) <= 6).map((o) => o.price);
    if (peers.length < 5) continue;
    const m = median(peers), r = p.price / m;
    if (r < 0.5) anomalies.push({ type: "low", id: p.id, name: `${p.brand} ${p.name} ${p.ram}/${p.storage}`, price: p.price, detail: `أقل من نص وسيط الموبايلات المشابهة (${fmt(m)}، ${peers.length} موبايل)`, ref: Math.round(m), ratio: Math.round(r * 100) / 100, severity: "high" });
    else if (r > 2.5) anomalies.push({ type: "high", id: p.id, name: `${p.brand} ${p.name} ${p.ram}/${p.storage}`, price: p.price, detail: `أكتر من ضعف ونص وسيط المشابهين (${fmt(m)}، ${peers.length} موبايل). ممكن يكون سعر بريميوم مقصود`, ref: Math.round(m), ratio: Math.round(r * 100) / 100, severity: "low" });
  }
  const stale = list.map((p) => ({ p, d: p.priceDate ? (now - new Date(p.priceDate).getTime()) / dayMs : Infinity }))
    .filter((x) => x.d > th.stale).sort((a, b) => b.d - a.d)
    .map(({ p, d }) => ({ id: p.id, key: p.key, base: `${p.brand} ${p.name}`, name: `${p.brand} ${p.name} ${p.ram}/${p.storage}`, brand: p.brand, price: p.price, priceDate: p.priceDate || null, days: d === Infinity ? null : Math.round(d) }));
  const withHistory = list.filter((p) => (histCount.get(p.key || keyOf(p)) || 0) >= 2).length;
  return { thresholds: th, changes, anomalies, stale, withHistory, total: list.length };
}

/* ---------- 4) جودة قاعدة البيانات ---------- */
const sig = (p) => `${brandSlug(p.brand)}|${String(p.name).toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "")}|${p.ram}|${p.storage}`;
const CPU_BRAND = [[/snapdragon|qualcomm/i, null], [/dimensity|helio|mediatek/i, null], [/exynos/i, ["samsung", "سامسونج"]], [/\bkirin\b/i, ["huawei", "honor", "هواوي", "هونر"]], [/tensor/i, ["google", "جوجل"]], [/^(apple\s*)?a\d{2}( pro| bionic)?$/i, ["apple", "آبل", "iphone"]]];
function quality(phones, links) {
  const lk = links || new Map();
  const issues = { duplicates: [], missingSpecs: [], missingPrice: [], conflicts: [], links: [] };
  const sigs = new Map();
  for (const p of phones) (sigs.get(sig(p)) || sigs.set(sig(p), []).get(sig(p))).push(p);
  for (const g of sigs.values()) if (g.length > 1) issues.duplicates.push({ name: `${g[0].brand} ${g[0].name} ${g[0].ram}/${g[0].storage}`, count: g.length, ids: g.map((p) => p.id), prices: g.map((p) => p.price) });
  const FIELDS = [["cpu", "المعالج", (p) => !!p.cpu], ["camera", "الكاميرا", (p) => fin(p.camera)], ["battery", "البطارية", (p) => fin(p.battery)], ["screen", "الشاشة", (p) => fin(p.refreshRate) || !!p.panel || fin(p.screenSize)], ["image", "الصورة", (p) => /^https:\/\//.test(p.image || "")], ["url", "رابط المصدر", (p) => /^https:\/\//.test(p.url || "")]];
  const fieldStats = FIELDS.map(([k, label, ok]) => ({ field: k, label, missing: phones.filter((p) => !ok(p)).length }));
  for (const p of phones) {
    const miss = FIELDS.filter(([, , ok]) => !ok(p)).map(([k, l]) => l);
    if (miss.length) issues.missingSpecs.push({ id: p.id, name: `${p.brand} ${p.name} ${p.ram}/${p.storage}`, missing: miss, completeness: Math.round(((FIELDS.length - miss.length) / FIELDS.length) * 100) });
    if (!fin(p.price) || p.price <= 0) issues.missingPrice.push({ id: p.id, name: `${p.brand} ${p.name}` });
    const full = `${p.name} ${p.url || ""}`;
    const c = (why) => issues.conflicts.push({ id: p.id, name: `${p.brand} ${p.name} ${p.ram}/${p.storage}`, why });
    if (/\b5g\b/i.test(p.name) && !p.g5) c("الاسم فيه 5G لكن الشبكة مسجّلة 4G");
    if (/chinese|صين/i.test(full) && !p.cn) c("الاسم أو الرابط بيشير لنسخة صينية لكن مش معلّمة صينية");
    if (p.ram > p.storage) c(`الرام (${p.ram}) أكبر من التخزين (${p.storage})`);
    if (p.cpu) for (const [re, brands] of CPU_BRAND) if (brands && re.test(p.cpu) && !brands.includes(String(brandSlug(p.brand)).toLowerCase()) && !brands.includes(p.brand)) c(`المعالج (${p.cpu}) مش بيتماشى مع الشركة (${p.brand})`);
    if (fin(p.battery) && (p.battery < 2000 || p.battery > 12000)) c(`سعة بطارية غير معتادة (${fmt(p.battery)})`);
    if (p.cpu && p.cpuScore == null) c(`المعالج (${p.cpu}) مش موجود في جدول التقييم`);
  }
  // نفس الموديل بسعات مختلفة ومعالج أو كاميرا مختلفين = غالبًا خطأ إدخال
  const models = new Map();
  for (const p of phones) { const g = `${brandSlug(p.brand)}|${String(p.name).toLowerCase().replace(/\s+/g, "")}`; (models.get(g) || models.set(g, []).get(g)).push(p); }
  for (const g of models.values()) {
    for (const [k, l] of [["cpu", "المعالج"], ["camera", "الكاميرا"], ["battery", "البطارية"]]) {
      const vals = [...new Set(g.filter((p) => p[k] !== undefined && p[k] !== null && p[k] !== "").map((p) => String(p[k]).toLowerCase()))];
      if (vals.length > 1) issues.conflicts.push({ id: g[0].id, name: `${g[0].brand} ${g[0].name}`, why: `${l} مختلف بين نسخ نفس الموديل: ${vals.join(" / ")}` });
    }
  }
  const checked = [...lk.values()];
  const withUrl = phones.filter((p) => /^https:\/\//.test(p.url || ""));
  for (const p of withUrl) {
    const r = lk.get(p.key || keyOf(p));
    if (r && r.state === "broken") issues.links.push({ id: p.id, name: `${p.brand} ${p.name}`, url: p.url, code: r.code || null, reason: r.reason || "", at: r.at });
  }
  const linkStats = { total: withUrl.length, checked: withUrl.filter((p) => lk.has(p.key || keyOf(p)) && lk.get(p.key || keyOf(p)).url === p.url).length, broken: issues.links.length, unverified: checked.filter((r) => r.state === "unverified").length, ok: checked.filter((r) => r.state === "ok").length };
  const completeness = phones.length ? Math.round((issues.missingSpecs.reduce((a, x) => a + x.completeness, 0) + (phones.length - issues.missingSpecs.length) * 100) / phones.length) : 0;
  const counts = { duplicates: issues.duplicates.length, missingSpecs: issues.missingSpecs.length, missingPrice: issues.missingPrice.length, conflicts: issues.conflicts.length, brokenLinks: issues.links.length };
  return { total: phones.length, completeness, fieldStats, counts, issues, linkStats };
}

/* ---------- 5) توصيات إدارية (كل توصية فيها سبب وأرقام) ---------- */
const SEV = { high: 3, med: 2, low: 1 };
function recommendations({ phones, agg, opp, dem, prices, qual }) {
  const out = [];
  const R = (type, severity, title, reason, evidence, action, sample = 0) => out.push({ id: `${type}-${out.length}`, type, severity, title, reason, evidence, action, sample });
  for (const b of opp.bands.filter((x) => x.gap).sort((a, b) => b.demand - a.demand).slice(0, 3)) {
    const need = Math.max(2, Math.ceil(Math.max(b.supply, 1) * 0.5) + (b.supply < 3 ? 3 - b.supply : 0));
    R("add", b.supply < 3 ? "high" : "med", `أضف حوالي ${need} موبايلات في فئة ${b.band} جنيه`,
      `الفئة دي بتاخد ${b.demandShare}% من اهتمام الزوار لكن فيها ${b.supply} موبايل بس (${b.supplyShare}% من القاعدة).`,
      [{ label: "حجم الطلب", value: fmt(b.demand) }, { label: "عدد الموبايلات", value: fmt(b.supply) }, { label: "نسبة الطلب للعرض", value: b.ratio === null ? "—" : b.ratio + "×" }, ...(b.unmetPct ? [{ label: "بحث بنتائج 0–2", value: b.unmetPct + "%" }] : [])], { tab: "upload", hint: "ارفع موبايلات في الفئة" }, b.demand);
  }
  for (const b of opp.bands.filter((x) => !x.gap && x.growth.dir === "up" && x.demand >= MIN_DEMAND && x.growth.pct >= 30).slice(0, 2))
    R("trend", "med", `الطلب بيزيد على فئة ${b.band} جنيه`, `الطلب زاد ${b.growth.pct}% عن الفترة اللي قبلها، راجع التنوع والأسعار في الفئة دي.`, [{ label: "الطلب الحالي", value: fmt(b.demand) }, { label: "النمو", value: "+" + b.growth.pct + "%" }, { label: "الموبايلات", value: fmt(b.supply) }], { tab: "phones", hint: "راجع موبايلات الفئة" }, b.demand);
  for (const b of opp.brands.filter((x) => x.need).slice(0, 2))
    R("brand", "med", `وسّع تغطية ${b.name}`, `اهتمام الزوار بالشركة ${b.interestShare}% مقابل ${b.supplyShare}% من الموبايلات.`, [{ label: "الاهتمام", value: fmt(b.interest) }, { label: "موبايلات الشركة", value: fmt(b.supply) }], { tab: "upload", hint: "أضف موبايلات للشركة" }, b.interest);
  for (const n of opp.noAlternatives.slice(0, 2))
    R("alt", "med", `مفيش بدائل قريبة لـ ${n.name}`, `الموبايل عليه اهتمام لكن فيه ${n.alternatives} بديل بس في نفس السعر (±15%) وبتقييم قريب.`, [{ label: "الاهتمام", value: fmt(n.interest) }, { label: "البدائل", value: fmt(n.alternatives) }, { label: "السعر", value: fmt(n.price) }], { tab: "upload", hint: "أضف بدائل في نفس الفئة" }, n.interest);
  for (const g of opp.advisorGaps.filter((x) => x.weakPct >= 40).slice(0, 2))
    R("gap", "med", `ترشيحات ضعيفة لمن أولويته «${({ camera: "الكاميرا", gaming: "الألعاب", battery: "البطارية", performance: "الأداء", screen: "الشاشة" })[g.criterion]}»`, `${g.weakPct}% من تشغيلات المستشار بالأولوية دي طلعت بنسبة توافق أقل من 60% أو من غير نتائج.`, [{ label: "تشغيلات", value: fmt(g.runs) }, { label: "ضعيفة", value: fmt(g.weak) }], { tab: "upload", hint: "أضف موبايلات قوية في الجانب ده" }, g.runs);
  if (prices.stale.length) {
    const pop = new Set(dem.interested.map((x) => x.name));
    const hot = prices.stale.filter((s) => pop.has(s.base));
    R("stale", prices.stale.length >= 10 || hot.length ? "high" : "med", `حدّث أسعار ${fmt(prices.stale.length)} موبايل`, `سعرهم اتحدّث من أكتر من ${prices.thresholds.stale} يوم. الأقدم: ${prices.stale[0].name} (${prices.stale[0].days === null ? "من غير تاريخ" : prices.stale[0].days + " يوم"}).${hot.length ? ` منهم ${hot.length} عليهم اهتمام حاليًا.` : ""}`,
      [{ label: "موبايلات قديمة السعر", value: fmt(prices.stale.length) }, { label: "من إجمالي", value: fmt(prices.total) }, ...(hot.length ? [{ label: "عليها اهتمام", value: fmt(hot.length) }] : [])], { tab: "upload", hint: "ارفع ملف أسعار جديد" }, prices.stale.length);
  }
  if (prices.anomalies.filter((a) => a.severity === "high").length) {
    const a = prices.anomalies.filter((x) => x.severity === "high");
    R("anomaly", "high", `راجع ${fmt(a.length)} سعر غير منطقي`, `أولهم: ${a[0].name} (${fmt(a[0].price)}) — ${a[0].detail}.`, [{ label: "أسعار مشبوهة", value: fmt(a.length) }], { tab: "phones", hint: "راجع الأسعار" }, a.length);
  }
  if (prices.changes.length) R("changes", "low", `${fmt(prices.changes.length)} تغيّر كبير في الأسعار`, `تغييرات بنسبة ${prices.thresholds.change}% أو أكتر خلال ${prices.thresholds.days} يوم. تأكد إنها مقصودة.`, [{ label: "الأكبر", value: `${prices.changes[0].name} ${prices.changes[0].pct > 0 ? "+" : ""}${prices.changes[0].pct}%` }], { tab: "phones", hint: "راجع سجل الأسعار" }, prices.changes.length);
  const c = qual.counts;
  if (c.duplicates) R("dup", "high", `${fmt(c.duplicates)} موبايل مكرر`, "نفس الموبايل مسجّل أكتر من مرة، وده بيلخبط الترتيب والمقارنة.", [{ label: "مجموعات مكررة", value: fmt(c.duplicates) }], { tab: "phones", hint: "احذف أو ادمج المكرر" }, c.duplicates);
  if (c.conflicts) R("conflict", "med", `راجع بيانات ${fmt(c.conflicts)} موبايل فيها تعارض`, qual.issues.conflicts[0].name + ": " + qual.issues.conflicts[0].why, [{ label: "تعارضات", value: fmt(c.conflicts) }], { tab: "phones", hint: "صحّح البيانات" }, c.conflicts);
  const lowest = qual.fieldStats.filter((f) => f.missing && phones.length && f.missing / phones.length >= 0.4).sort((a, b) => b.missing - a.missing)[0];
  if (lowest) R("specs", "med", `استكمل «${lowest.label}» لـ ${fmt(lowest.missing)} موبايل`, `${Math.round((lowest.missing / phones.length) * 100)}% من الموبايلات من غير ${lowest.label}، وده بيضعّف المستشار والمقارنة.`, [{ label: "ناقص", value: fmt(lowest.missing) }, { label: "اكتمال القاعدة", value: qual.completeness + "%" }], { tab: "upload", hint: "ارفع ملف بالعمود ده" }, lowest.missing);
  if (c.brokenLinks) R("links", "med", `${fmt(c.brokenLinks)} رابط مصدر مش شغال`, "روابط المصدر المكسورة بتقلل ثقة الزوار.", [{ label: "روابط مكسورة", value: fmt(c.brokenLinks) }], { tab: "phones", hint: "حدّث الروابط" }, c.brokenLinks);
  return out.sort((a, b) => SEV[b.severity] - SEV[a.severity] || b.sample - a.sample);
}

/* ---------- لوحة المؤشرات ---------- */
function dashboard(agg, phones, filters) {
  const f = normFilters(filters);
  const hm = hashMap(phones);
  const sumPh = (a, ev) => { let n = 0; for (const [h, c] of Object.entries(a.phones)) { const p = hm.get(h); if (p ? phoneOk(p, f) : filtering(f)) n += c[ev] || 0; } return n; };
  const kpi = (label, cur, prev, filteredNote) => ({ label, cur, prev, growth: growth(cur, prev), note: filteredNote || "" });
  const T = agg.cur.totals, P = agg.prev.totals;
  const note = filtering(f) ? "متأثر بالفلتر" : "";
  const kpis = [
    kpi("الزيارات", T.visits, P.visits, filtering(f) ? "مش بيتأثر بالفلتر" : ""), kpi("الزوار الفريدين", T.uv, P.uv, filtering(f) ? "مش بيتأثر بالفلتر" : ""),
    kpi("البحث بالميزانية", T.searches, P.searches, ""), kpi("تشغيل المستشار", T.adv, P.adv, ""),
    kpi("مشاهدات الموبايلات", sumPh(agg.cur, "view"), sumPh(agg.prev, "view"), note), kpi("المقارنات", sumPh(agg.cur, "cmp"), sumPh(agg.prev, "cmp"), note),
    kpi("المفضلة", sumPh(agg.cur, "fav"), sumPh(agg.prev, "fav"), note), kpi("المشاركات", sumPh(agg.cur, "share"), sumPh(agg.prev, "share"), note),
  ];
  // سلسلة يومية للتفاعل مع الموبايلات (بعد الفلتر) + السلسلة السابقة بنفس الطول للمقارنة
  // تفاعل الموبايلات اليومي بعد الفلتر (مشاهدة + مقارنة + مفضلة + مشاركة)
  const inter = (d) => { let n = 0; for (const [h, c] of Object.entries(d._ph || {})) { const p = hm.get(h); if (p ? phoneOk(p, f) : filtering(f)) n += (c.view || 0) + (c.cmp || 0) + (c.fav || 0) + (c.share || 0); } return n; };
  const series = (a) => a.daily.map((d) => ({ day: d.day, visits: d.visits, searches: d.searches, adv: d.adv, inter: inter(d) }));
  const budget = BANDS.filter((b) => bandInRange(b, f)).map((b) => ({ label: b.label, cur: agg.cur.bk[b.hi] || 0, prev: agg.prev.bk[b.hi] || 0 }));
  const usage = Object.keys(agg.cur.us).map((u) => ({ label: u, cur: agg.cur.us[u] || 0, prev: agg.prev.us[u] || 0 }));
  return { kpis, series: { cur: series(agg.cur), prev: series(agg.prev) }, hours: agg.cur.hours, budget, usage, coverage: { daysWithData: agg.cur.withData, days: agg.cur.days, prevDaysWithData: agg.prev.withData }, filtered: filtering(f) };
}

/* ---------- تصدير ---------- */
const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // حماية من حقن الصيغ في Excel
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const toCsv = (headers, rows) => "\ufeff" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

function exportRows(report, d) {
  switch (report) {
    case "demand": return { name: "الطلب", headers: ["الموبايل", "السعر", "نقاط الاهتمام", "مشاهدات", "مقارنات", "مفضلة", "مشاركات", "تنبيهات"], rows: d.demand.interested.map((x) => [x.name, x.price, x.score, x.view, x.cmp, x.fav, x.share, x.alert]) };
    case "bands": return { name: "فئات الأسعار", headers: ["الفئة", "الطلب", "نصيب الطلب %", "عدد الموبايلات", "نصيب العرض %", "نسبة الطلب للعرض", "بحث بدون نتائج", "بحث بنتائج قليلة", "فجوة"], rows: d.opportunities.bands.map((b) => [b.band, b.demand, b.demandShare, b.supply, b.supplyShare, b.ratio, b.zero, b.low, b.gap ? "نعم" : "لا"]) };
    case "brands": return { name: "الشركات", headers: ["الشركة", "الاهتمام", "نصيب الاهتمام %", "عدد الموبايلات", "نصيب العرض %", "تحتاج تغطية"], rows: d.opportunities.brands.map((b) => [b.name, b.interest, b.interestShare, b.supply, b.supplyShare, b.need ? "نعم" : "لا"]) };
    case "price-changes": return { name: "تغيرات الأسعار", headers: ["الموبايل", "التاريخ", "من", "إلى", "التغير %", "المصدر"], rows: d.prices.changes.map((c) => [c.name, c.at && new Date(c.at).toISOString().slice(0, 10), c.from, c.to, c.pct, c.src]) };
    case "price-anomalies": return { name: "أسعار غير منطقية", headers: ["الموبايل", "السعر", "السبب", "الخطورة"], rows: d.prices.anomalies.map((a) => [a.name, a.price, a.detail, a.severity === "high" ? "عالية" : "منخفضة"]) };
    case "stale": return { name: "أسعار قديمة", headers: ["الموبايل", "الشركة", "السعر", "تاريخ السعر", "عدد الأيام"], rows: d.prices.stale.map((s) => [s.name, s.brand, s.price, s.priceDate, s.days]) };
    case "quality": return { name: "جودة البيانات", headers: ["النوع", "الموبايل", "التفاصيل"], rows: [
      ...d.quality.issues.duplicates.map((x) => ["مكرر", x.name, `${x.count} نسخ، الأسعار: ${x.prices.join(" / ")}`]),
      ...d.quality.issues.conflicts.map((x) => ["تعارض", x.name, x.why]),
      ...d.quality.issues.missingSpecs.map((x) => ["مواصفات ناقصة", x.name, x.missing.join("، ")]),
      ...d.quality.issues.links.map((x) => ["رابط مكسور", x.name, `${x.url} ${x.code || x.reason}`]),
    ] };
    case "recommendations": return { name: "التوصيات", headers: ["الأولوية", "التوصية", "السبب", "الأرقام"], rows: d.recommendations.map((r) => [r.severity === "high" ? "عالية" : r.severity === "med" ? "متوسطة" : "منخفضة", r.title, r.reason, r.evidence.map((e) => `${e.label}: ${e.value}`).join(" | ")]) };
    default: return null;
  }
}
const EXPORTS = ["demand", "bands", "brands", "price-changes", "price-anomalies", "stale", "quality", "recommendations"];

module.exports = { MIN_DEMAND, STALE_DAYS, BIG_CHANGE_PCT, BANDS, bandOf, growth, aggregate, normFilters, demand, opportunities, priceMonitor, quality, recommendations, dashboard, toCsv, csvCell, exportRows, EXPORTS, median, keyOf };
