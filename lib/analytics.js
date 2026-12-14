"use strict";
// إحصائيات الزوار بدون بيانات شخصية: عدّادات يومية مجمّعة بس (زيارات، بحث بالميزانية، موبايلات اتقارنت...).
// الدوال هنا نقيّة عشان تتختبر من غير قاعدة بيانات.

const crypto = require("crypto");

const EVENTS = ["visit", "search", "cmp", "fav", "share", "alert", "view", "adv"];
const PHONE_EVENTS = ["cmp", "fav", "share", "alert"];
// أحداث الموبايل الموسّعة (للمركز الاستخباراتي): المشاهدة بتتسجّل كمان، لكن summarize القديم بيتجاهلها
const PHONE_EVENTS_X = [...PHONE_EVENTS, "view"];
const CRITERIA = ["camera", "gaming", "battery", "performance", "screen"];
const ADV_USES = ["gaming", "photo", "social", "work", "video", "seniors", "general"];
const USAGES = ["best", "gaming", "camera", "value", "price-asc", "price-desc", "ram", "storage", "date"];
// أوزان الاهتمام بالموبايل (المقارنة والتنبيه أقوى من مجرد مشاركة)
const WEIGHT = { cmp: 3, alert: 3, fav: 2, share: 2 };
const BUCKETS = [10000, 15000, 20000, 25000, 30000, 40000, 50000, 70000, 100000, 150000];

const bucketOf = (b) => {
  const n = Number(b);
  if (!Number.isFinite(n) || n < 1000 || n > 1000000) return null;
  return BUCKETS.find((x) => n <= x) || BUCKETS[BUCKETS.length - 1];
};
const dayKey = (d = new Date()) => new Date(d).toISOString().slice(0, 10);
const phoneHash = (key) => crypto.createHash("sha1").update(String(key)).digest("hex").slice(0, 10);

// بيحوّل الحدث لتحديث Mongo ($inc/$set) أو null لو الحدث غير صالح. exists(key) بيرجّع الموبايل لو موجود.
// ساعة الزيارة بتوقيت القاهرة (0-23)
const cairoHour = (now) => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(now));
  return Number.isFinite(h) ? h % 24 : 0;
};

function eventUpdate(body, exists, now = new Date(), brandOf) {
  body = body || {};
  const t = String(body.t ?? "");
  if (!EVENTS.includes(t)) return null;
  const inc = { [t === "visit" ? "visits" : t === "search" ? "searches" : t]: 1 };
  const set = {};
  if (t === "adv") delete inc.adv;
  if (t === "visit") {
    // d = أول زيارة النهارده لنفس الجهاز، n = أول زيارة في حياته (الجهاز بيعرف ده من متصفحه، والسيرفر مابيخزّنش أي معرّف)
    const isNew = body.n === 1 || body.n === true;
    if (isNew || body.d === 1 || body.d === true) inc.uv = 1;
    if (isNew) inc.nv = 1;
    inc["hr." + cairoHour(now)] = 1;
  }
  if (t === "search") {
    const b = bucketOf(body.b);
    if (b === null) return null;
    inc["bk." + b] = 1;
    const u = String(body.u ?? "");
    if (USAGES.includes(u)) inc["us." + u.replace("-", "_")] = 1;
    // عدد النتائج اللي الزائر لقاها: صفر أو قليل (حتى 2) = طلب مش متغطّي. بيتسجّل حسب فئة الميزانية والشركة.
    const nres = body.n === undefined || body.n === null || body.n === "" ? NaN : Number(body.n);
    const zero = nres === 0, low = nres >= 1 && nres <= 2;
    if (zero) inc["bz." + b] = 1; else if (low) inc["bl." + b] = 1;
    const br = brandOf ? brandOf(String(body.br ?? "")) : null;
    if (br) {
      const h = phoneHash("brand|" + br.toLowerCase());
      inc[`bn.${h}`] = 1; set[`bnn.${h}`] = br.slice(0, 40);
      if (zero) inc[`bnz.${h}`] = 1;
    }
  }
  if (t === "adv") {
    // تشغيل «المستشار الذكي»: الميزانية، الاستخدام، أهم أولوية، وأعلى نسبة توافق (أقل من 60 = ترشيح ضعيف = احتياج مش متغطّي)
    const b = bucketOf(body.b);
    if (b === null) return null;
    const m = Number(body.m), nr = Number(body.nr);
    inc.adv = 1; inc["ab." + b] = 1;
    if (ADV_USES.includes(String(body.u))) inc["au." + body.u] = 1;
    if (CRITERIA.includes(String(body.p))) { inc["ap." + body.p] = 1; if (m < 60 || nr === 0) inc[`apl.${body.p}`] = 1; }
    if (nr === 0 || (Number.isFinite(m) && m < 60)) inc["al." + b] = 1;
    return { inc, set };
  }
  if (PHONE_EVENTS_X.includes(t)) {
    const p = exists ? exists(String(body.k ?? "").toLowerCase()) : null;
    if (!p) return null;
    const h = phoneHash(String(body.k).toLowerCase());
    inc[`ph.${h}.${t}`] = 1;
    set[`pn.${h}`] = `${p.brand} ${p.name}`.slice(0, 120);
  }
  return { inc, set };
}

// بيلخّص مستندات الأيام (مصفوفة { _id: "YYYY-MM-DD", ... }) لآخر n يوم
function summarize(docs, days, today = new Date()) {
  const byDay = new Map((docs || []).map((d) => [String(d._id), d]));
  const dayAt = (i) => dayKey(new Date(new Date(today).getTime() - i * 864e5));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = dayAt(i);
    const d = byDay.get(day) || {};
    series.push({ day, visits: d.visits || 0, uv: d.uv || 0, searches: d.searches || 0 });
  }
  // الفترة اللي قبلها بنفس الطول، للمقارنة (زيادة ولا نقص)
  const prev = { visits: 0, uv: 0, nv: 0 };
  for (let i = days; i < days * 2; i++) {
    const d = byDay.get(dayAt(i)) || {};
    prev.visits += d.visits || 0; prev.uv += d.uv || 0; prev.nv += d.nv || 0;
  }
  const prevUv = [];
  for (let i = days * 2 - 1; i >= days; i--) prevUv.push((byDay.get(dayAt(i)) || {}).uv || 0);
  const hours = Array(24).fill(0);
  const sum = (k) => series.reduce((a, s) => a + (s[k] || 0), 0);
  const budgets = {}, usage = {}, phones = {};
  for (const d of byDay.values()) {
    if (!series.some((s) => s.day === d._id)) continue;
    for (const [h, v] of Object.entries(d.hr || {})) if (hours[h] !== undefined) hours[h] += v;
    for (const [k, v] of Object.entries(d.bk || {})) budgets[k] = (budgets[k] || 0) + v;
    for (const [k, v] of Object.entries(d.us || {})) usage[k.replace("_", "-")] = (usage[k.replace("_", "-")] || 0) + v;
    for (const [h, ev] of Object.entries(d.ph || {})) {
      const p = phones[h] || (phones[h] = { name: "", cmp: 0, fav: 0, share: 0, alert: 0, score: 0 });
      p.name = (d.pn && d.pn[h]) || p.name;
      for (const e of PHONE_EVENTS) { p[e] += ev[e] || 0; p.score += (ev[e] || 0) * WEIGHT[e]; }
    }
  }
  return {
    days,
    series,
    prev,
    prevUv,
    hours,
    visitors: { uv: sum("uv"), nv: eventTotal(docs, series, "nv"), ret: Math.max(0, sum("uv") - eventTotal(docs, series, "nv")) },
    totals: { visits: sum("visits"), searches: sum("searches"), cmp: eventTotal(docs, series, "cmp"), fav: eventTotal(docs, series, "fav"), share: eventTotal(docs, series, "share"), alert: eventTotal(docs, series, "alert") },
    budgets: Object.entries(budgets).map(([b, n]) => ({ budget: Number(b), n })).sort((a, b) => b.n - a.n || a.budget - b.budget).slice(0, 6),
    usage: Object.entries(usage).map(([u, n]) => ({ usage: u, n })).sort((a, b) => b.n - a.n),
    phones: Object.values(phones).filter((p) => p.name && p.score > 0).sort((a, b) => b.score - a.score).slice(0, 8),
  };
}
function eventTotal(docs, series, k) {
  const days = new Set(series.map((s) => s.day));
  return (docs || []).reduce((a, d) => a + (days.has(String(d._id)) ? d[k] || 0 : 0), 0);
}

module.exports = { EVENTS, PHONE_EVENTS_X, CRITERIA, ADV_USES, USAGES, BUCKETS, bucketOf, dayKey, phoneHash, eventUpdate, summarize };
