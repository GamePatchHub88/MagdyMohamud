"use strict";
// مسارات مركز استخبارات السوق (للمدير فقط). بتجمّع بيانات القاعدة الفعلية وبتدّيها لـ lib/market.js يحلّلها.
// ما فيش بيانات بتتخزّن هنا غير نتائج فحص الروابط (collection: linkChecks).

const M = require("./market");
const analytics = require("./analytics");
const linkcheck = require("./linkcheck");

const DAY = 864e5;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function ensureIndexes(db) {
  return db.collection("linkChecks").createIndex({ at: 1 }, { expireAfterSeconds: 120 * 86400 }).catch((e) => console.error("linkChecks index:", e.message));
}

function mount(ctx) {
  const { app, requireAdmin, keyOf, chipScore } = ctx;
  const d = () => ctx.db();
  const P = "/api/admin/market";
  const noStore = (res) => res.setHeader("Cache-Control", "no-store");

  // تحميل البيانات (مخزّن 20 ثانية عشان أقسام اللوحة اللي بتتحمّل مع بعض ما تضغطش على القاعدة)
  const cache = new Map();
  async function load(days, fresh) {
    const hit = cache.get(days);
    if (!fresh && hit && Date.now() - hit.at < 20000) return hit.v;
    const now = new Date();
    const from = analytics.dayKey(new Date(now.getTime() - (days * 2 + 1) * DAY));
    const [pdocs, docs, rows, links] = await Promise.all([
      d().collection("phones").find({}).limit(2000).toArray(),
      d().collection("analytics").find({ _id: { $gte: from } }).toArray(),
      d().collection("priceHistory").find({ at: { $gte: new Date(now.getTime() - 90 * DAY) } }, { projection: { key: 1, price: 1, prev: 1, at: 1, src: 1 } }).limit(20000).toArray(),
      d().collection("linkChecks").find({}).limit(3000).toArray(),
    ]);
    const phones = pdocs.filter((p) => p.name && p.brand && Number.isFinite(p.price))
      .map((p) => ({ ...p, id: String(p._id), key: p.key || keyOf(p), cpuScore: p.cpu ? chipScore(p.cpu) : null }));
    const lk = new Map(links.map((l) => [l._id, l]));
    const v = { now, phones, docs, rows, links: lk, agg: M.aggregate(docs, days, now) };
    if (cache.size > 6) cache.clear();
    cache.set(days, { at: Date.now(), v });
    return v;
  }
  const params = (req) => ({
    days: [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30,
    filters: M.normFilters({ brand: req.query.brand, min: req.query.min, max: req.query.max }),
    staleDays: Math.min(365, Math.max(3, parseInt(req.query.stale, 10) || M.STALE_DAYS)), // حد «سعر قديم» بالأيام
    changePct: Math.min(100, Math.max(1, Number(req.query.change) || M.BIG_CHANGE_PCT)), // حد «تغيّر كبير» بالنسبة المئوية
    fresh: req.query.fresh === "1", // زرار «تحديث» في اللوحة بيتخطى التخزين المؤقت
  });

  // كل أقسام التحليل (بتتحسب من نفس البيانات)
  function analyze(L, { days, filters, staleDays, changePct }) {
    const demand = M.demand(L.phones, L.agg, filters);
    const opportunities = M.opportunities(L.phones, L.agg, filters);
    const prices = M.priceMonitor(L.phones, L.rows, L.now.getTime(), { ...filters, days: Math.min(days, 90), staleDays, changePct });
    const quality = M.quality(L.phones, L.links);
    const recommendations = M.recommendations({ phones: L.phones, agg: L.agg, opp: opportunities, dem: demand, prices, qual: quality });
    return { demand, opportunities, prices, quality, recommendations };
  }
  const meta = (L, days) => {
    const first = L.docs.map((x) => String(x._id)).sort()[0] || null;
    return { generatedAt: L.now, days, firstDay: first, daysWithData: L.agg.cur.withData, prevDaysWithData: L.agg.prev.withData, phones: L.phones.length, brands: [...new Set(L.phones.map((p) => p.brand))].sort(), newTracking: "المشاهدات وبحث الشركات والبحث بدون نتائج وتشغيل المستشار بتتسجّل من أول تشغيل التحديث ده فقط." };
  };

  app.get(P + "/dashboard", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const q = params(req), L = await load(q.days, q.fresh);
    res.json({ meta: meta(L, q.days), ...M.dashboard(L.agg, L.phones, q.filters) });
  }));
  for (const sec of ["demand", "opportunities", "prices", "quality", "recommendations"]) {
    app.get(`${P}/${sec}`, requireAdmin, wrap(async (req, res) => {
      noStore(res);
      const q = params(req), L = await load(q.days, q.fresh);
      const a = analyze(L, q);
      res.json({ meta: meta(L, q.days), [sec]: a[sec] });
    }));
  }

  // فحص الروابط على دفعات (المدير بيدوس «افحص» والواجهة بتكرر لحد ما تخلص). بيفحص الأقدم فحصًا أو اللي ما اتفحصش.
  let running = false;
  app.post(P + "/links/check", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    if (running) return res.status(429).json({ error: "فيه فحص شغّال دلوقتي، استنى لحد ما يخلص" });
    running = true;
    try {
      const L = await load(30);
      const withUrl = L.phones.filter((p) => /^https:\/\//.test(p.url || ""));
      const staleMs = 7 * DAY;
      const need = withUrl.filter((p) => { const r = L.links.get(p.key); return !r || r.url !== p.url || Date.now() - new Date(r.at).getTime() > staleMs; })
        .sort((a, b) => (L.links.get(a.key) ? new Date(L.links.get(a.key).at).getTime() : 0) - (L.links.get(b.key) ? new Date(L.links.get(b.key).at).getTime() : 0));
      const batch = need.slice(0, 15);
      const out = await linkcheck.checkMany(batch.map((p) => ({ key: p.key, url: p.url })), { concurrency: 5, timeoutMs: 6000 });
      const at = new Date();
      if (out.length) await d().collection("linkChecks").bulkWrite(out.map((r) => ({ replaceOne: { filter: { _id: r.key }, replacement: { _id: r.key, url: r.url, state: r.state, code: r.code, reason: r.reason, ms: r.ms, at }, upsert: true } })));
      cache.clear();
      res.json({ ok: true, checked: out.length, remaining: Math.max(0, need.length - out.length), total: withUrl.length, broken: out.filter((r) => r.state === "broken").length });
    } finally { running = false; }
  }));

  app.get(P + "/export", requireAdmin, wrap(async (req, res) => {
    const q = params(req);
    const report = String(req.query.report || "");
    const L = await load(q.days, q.fresh);
    const all = analyze(L, q);
    const fmt = req.query.format === "json" ? "json" : "csv";
    const stamp = new Date().toISOString().slice(0, 10);
    if (report === "all") {
      if (fmt === "csv") return res.status(400).json({ error: "التصدير الكامل بصيغة JSON بس" });
      res.setHeader("Content-Disposition", `attachment; filename="market-${stamp}.json"`);
      return res.type("application/json; charset=utf-8").send(JSON.stringify({ meta: meta(L, q.days), filters: q.filters, ...all }, null, 2));
    }
    const e = M.EXPORTS.includes(report) ? M.exportRows(report, all) : null;
    if (!e) return res.status(400).json({ error: "تقرير غير معروف" });
    const file = `market-${report}-${stamp}`;
    if (fmt === "json") {
      res.setHeader("Content-Disposition", `attachment; filename="${file}.json"`);
      return res.type("application/json; charset=utf-8").send(JSON.stringify({ report: e.name, headers: e.headers, rows: e.rows }, null, 2));
    }
    res.setHeader("Content-Disposition", `attachment; filename="${file}.csv"`);
    res.type("text/csv; charset=utf-8").send(M.toCsv(e.headers, e.rows));
  }));
}

module.exports = { mount, ensureIndexes };
