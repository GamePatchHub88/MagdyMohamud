"use strict";
// تاريخ سعر موبايل: تحويل صفوف سجل الأسعار لنقاط مرتبة + إحصائيات + رسم SVG جاهز (للصفحات اللي بتتعرض من السيرفر).

const MAX_POINTS = 60;

// rows: [{ at, price }] بأي ترتيب. بنرجّع نقاط { t: ms, p } من الأقدم للأحدث، وبنشيل التكرار المتتالي، وبنختم بالسعر الحالي.
function toPoints(rows, currentPrice, now = Date.now()) {
  const pts = (rows || [])
    .map((r) => ({ t: new Date(r.at).getTime(), p: Number(r.price) }))
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.p) && r.p > 0)
    .sort((a, b) => a.t - b.t);
  const out = [];
  for (const r of pts) if (!out.length || out[out.length - 1].p !== r.p) out.push(r);
  if (Number.isFinite(currentPrice) && currentPrice > 0 && (!out.length || out[out.length - 1].p !== currentPrice)) {
    out.push({ t: Math.max(now, out.length ? out[out.length - 1].t : 0), p: currentPrice });
  }
  return out.slice(-MAX_POINTS);
}

function stats(points) {
  if (!points || !points.length) return null;
  let min = points[0], max = points[0];
  for (const x of points) { if (x.p < min.p) min = x; if (x.p > max.p) max = x; }
  const first = points[0], last = points[points.length - 1];
  const change = last.p - first.p;
  return { min: min.p, minAt: min.t, max: max.p, maxAt: max.t, first: first.p, last: last.p, change, pct: first.p ? Math.round((change / first.p) * 1000) / 10 : 0, count: points.length };
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");

// رسم خطي بسيط (خطوات: السعر بيفضل ثابت لحد ما يتغيّر). كله inline فبيظهر من غير JavaScript وبيتقري في محركات البحث كنص.
function sparkSvg(points, { w = 640, h = 220, label = "تاريخ السعر" } = {}) {
  if (!points || points.length < 2) return "";
  const pad = { l: 12, r: 12, t: 18, b: 26 };
  const t0 = points[0].t, t1 = points[points.length - 1].t || t0 + 1;
  const s = stats(points);
  const lo = s.min, hi = s.max === s.min ? s.min + 1 : s.max;
  const x = (t) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (w - pad.l - pad.r);
  const y = (p) => pad.t + (1 - (p - lo) / (hi - lo)) * (h - pad.t - pad.b);
  let d = `M${x(points[0].t).toFixed(1)} ${y(points[0].p).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) d += ` H${x(points[i].t).toFixed(1)} V${y(points[i].p).toFixed(1)}`;
  const area = `${d} V${h - pad.b} H${x(points[0].t).toFixed(1)} Z`;
  const dot = (pt, cls) => `<circle class="${cls}" cx="${x(pt.t).toFixed(1)}" cy="${y(pt.p).toFixed(1)}" r="4"/>`;
  const last = points[points.length - 1];
  return `<svg class="hist-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}: من ${fmt(s.first)} إلى ${fmt(s.last)} جنيه" preserveAspectRatio="none" style="direction:ltr;width:100%;height:auto">
<path d="${area}" fill="currentColor" opacity=".12"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
${dot(last, "now")}<text x="${pad.l}" y="12" font-size="12" fill="currentColor" opacity=".7">${fmt(s.max)}</text><text x="${pad.l}" y="${h - 8}" font-size="12" fill="currentColor" opacity=".7">${fmt(s.min)}</text></svg>`;
}

module.exports = { MAX_POINTS, toPoints, stats, sparkSvg };
