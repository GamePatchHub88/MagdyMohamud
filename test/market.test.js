"use strict";
const assert = require("assert");
const M = require("../lib/market");
const { phoneHash } = require("../lib/analytics");

const NOW = new Date("2026-12-10T12:00:00Z");
const day = (n) => new Date(NOW.getTime() - n * 864e5).toISOString().slice(0, 10);
const P = (id, o) => { const p = { id, brand: "سامسونج", name: "M" + id, price: 10000, ram: 8, storage: 128, g5: true, cn: false, priceDate: day(5), cpu: "Dimensity 7300", cpuScore: 52, camera: 50, battery: 5000, refreshRate: 90, image: "https://x/i.png", url: "https://x/p", ...o }; p.key = `${p.brand}|${p.name}|${p.ram}|${p.storage}`.toLowerCase(); return p; };

// 6 موبايلات في فئة 10-15 ألف، 1 بس في 20-25 ألف
const phones = [
  ...[1, 2, 3, 4, 5, 6].map((i) => P(i, { price: 11000 + i * 100, brand: i < 4 ? "شاومي" : "سامسونج" })),
  P(7, { price: 22000, brand: "أوبو", name: "Reno Z", cpu: "Dimensity 8300", cpuScore: 66 }),
];
const h7 = phoneHash(phones[6].key), h1 = phoneHash(phones[0].key);
const bh = phoneHash("brand|أوبو");
const docs = [];
for (let i = 0; i < 14; i++) {
  docs.push({
    _id: day(i), visits: 100, uv: 60, searches: 40, adv: 5, view: 20,
    bk: { 25000: 8, 15000: 2 }, bz: { 25000: 3 }, bl: { 25000: 2 }, ab: { 25000: 3 }, al: { 25000: 2 }, ap: { battery: 3 }, apl: { battery: 2 },
    ph: { [h7]: { view: 10, cmp: 2, fav: 1 }, [h1]: { view: 1 } }, pn: { [h7]: "أوبو Reno Z", [h1]: "شاومي M1" },
    bn: { [bh]: 4 }, bnn: { [bh]: "أوبو" }, bnz: { [bh]: 2 }, hr: { 12: 5 },
  });
}
// الفترة اللي قبلها: طلب أقل على 25000
for (let i = 14; i < 28; i++) docs.push({ _id: day(i), visits: 50, uv: 30, searches: 10, bk: { 25000: 2 }, ph: { [h7]: { view: 3 } } });

const agg = M.aggregate(docs, 14, NOW);
assert.strictEqual(agg.cur.totals.visits, 1400);
assert.strictEqual(agg.prev.totals.visits, 700);
assert.strictEqual(agg.cur.withData, 14);
assert.strictEqual(agg.cur.bk[25000], 112);
assert.strictEqual(agg.cur.phones[h7].view, 140);
assert.strictEqual(agg.cur.brands[bh].name, "أوبو");
assert.strictEqual(agg.cur.daily.length, 14);
assert.strictEqual(agg.cur.daily[13].day, day(0));
assert.strictEqual(M.aggregate([], 7, NOW).cur.totals.visits, 0, "مفيش بيانات");

// ---- النمو
assert.deepStrictEqual(M.growth(150, 100), { pct: 50, dir: "up" });
assert.strictEqual(M.growth(50, 100).dir, "down");
assert.strictEqual(M.growth(100, 102).dir, "flat");
assert.strictEqual(M.growth(5, 0).dir, "new");
assert.strictEqual(M.growth(1, 1).dir, "na", "عينة صغيرة");

// ---- الطلب
const dem = M.demand(phones, agg, {});
assert.strictEqual(dem.interested[0].name, "أوبو Reno Z");
assert.strictEqual(dem.viewed[0].count, 140);
assert.strictEqual(dem.favorited[0].count, 14);
assert.strictEqual(dem.compared[0].count, 28);
assert.strictEqual(dem.viewed[0].growth.dir, "up");
const top = dem.bands.slice().sort((a, b) => b.demand - a.demand)[0];
assert.strictEqual(top.hi, 25000); assert.ok(top.share > 80);
assert.strictEqual(dem.brands[0].name, "أوبو");
// فلتر الشركة والسعر
const fb = M.demand(phones, agg, { brand: "شاومي" });
assert.ok(fb.interested.every((x) => !/أوبو/.test(x.name)));
assert.ok(fb.viewed.length === 1 && fb.viewed[0].name.includes("شاومي"));
const fp = M.demand(phones, agg, { min: 20000, max: 30000 });
assert.ok(fp.bands.every((b) => b.hi >= 20000) && fp.bands.length <= 3);
assert.strictEqual(M.demand(phones, M.aggregate([], 7, NOW), {}).sample, 0, "بدون بيانات");

// ---- فرص السوق
const opp = M.opportunities(phones, agg, {});
const b25 = opp.bands.find((b) => b.hi === 25000);
assert.strictEqual(b25.supply, 1);
assert.strictEqual(b25.gap, true, "طلب كبير وعرض قليل");
assert.strictEqual(b25.thin, true);
assert.ok(b25.unmetPct > 0 && b25.ratio > 1.8);
assert.strictEqual(opp.bands.find((b) => b.hi === 15000).gap, false);
assert.strictEqual(opp.brands.find((b) => b.name === "أوبو").need, true);
assert.ok(opp.noAlternatives.some((n) => n.name === "أوبو Reno Z" && n.alternatives < 2));
assert.ok(opp.advisorGaps.length === 0 || opp.advisorGaps[0].runs >= 5);
assert.strictEqual(opp.advisorGaps[0].criterion, "battery");
assert.strictEqual(opp.advisorGaps[0].weakPct, 67);
assert.strictEqual(opp.brandZero[0].name, "أوبو");

// ---- أسعار
const rows = [
  { key: phones[0].key, price: 9000, prev: 11100, at: new Date(NOW - 2 * 864e5), src: "upload" }, // -18.9%
  { key: phones[1].key, price: 11300, prev: 11200, at: new Date(NOW - 2 * 864e5), src: "edit" },   // تغيّر صغير
  { key: phones[2].key, price: 12000, prev: 10000, at: new Date(NOW - 90 * 864e5), src: "upload" }, // قديم برّه الفترة
  { key: phones[3].key, price: 11400, prev: null, at: new Date(NOW - 1 * 864e5), src: "manual" },
  { key: phones[0].key, price: 11100, prev: null, at: new Date(NOW - 30 * 864e5), src: "upload" },
];
const pm = M.priceMonitor(phones, rows, NOW.getTime());
assert.strictEqual(pm.changes.length, 1);
assert.strictEqual(pm.changes[0].pct, -18.9);
assert.strictEqual(pm.changes[0].name, "شاومي M1");
assert.strictEqual(pm.withHistory, 1);
assert.strictEqual(M.priceMonitor(phones, rows, NOW.getTime(), { changePct: 0.5 }).changes.length, 2);
// قديم
const old = [...phones.slice(0, 5), P(8, { priceDate: day(60) }), P(9, { priceDate: null })];
const pm2 = M.priceMonitor(old, [], NOW.getTime());
assert.deepStrictEqual(pm2.stale.map((s) => s.days), [null, 61], "من غير تاريخ الأول ثم الأقدم");
assert.strictEqual(pm2.stale.length, 2);
// نسخة أكبر أرخص من الأصغر
const v = [P(1, { name: "Z", ram: 4, storage: 64, price: 10000 }), P(2, { name: "Z", ram: 8, storage: 128, price: 8000 })];
assert.ok(M.priceMonitor(v, [], NOW.getTime()).anomalies.some((a) => a.type === "variant" && a.severity === "high"));
// سعر أقل بكتير من المشابهين (7 موبايلات بنفس التقييم)
const peers = [1, 2, 3, 4, 5, 6].map((i) => P(i, { price: 10000 + i * 50 })).concat([P(20, { price: 3000 })]);
const an = M.priceMonitor(peers, [], NOW.getTime()).anomalies;
assert.ok(an.some((a) => a.type === "low" && a.price === 3000 && a.ratio < 0.5));
assert.ok(!an.some((a) => a.price === 10050), "السعر الطبيعي مش مشبوه");
assert.strictEqual(M.priceMonitor(peers.slice(0, 4), [], NOW.getTime()).anomalies.length, 0, "مفيش مقارنة بأقل من 5 موبايلات");

// ---- جودة البيانات
const q = M.quality([
  P(1, { name: "A1 5G", g5: false }),                          // تعارض 5G
  P(2, { name: "A2", cpu: undefined, cpuScore: null, camera: undefined, battery: undefined, refreshRate: undefined, image: "", url: null }),
  P(3, { name: "A3", ram: 16, storage: 8 }),                     // رام > تخزين
  P(4, { name: "B 1", price: 5000 }), P(5, { name: "b1", price: 5100 }).constructor === Object && { ...P(5, { name: "b-1", price: 5100 }), id: 5 },
  P(6, { name: "Tens", brand: "أوبو", cpu: "Exynos 2200", cpuScore: 76 }),  // معالج مش بيتماشى
  P(7, { name: "Mod", ram: 8, storage: 128, cpu: "Dimensity 7300" }), P(8, { name: "Mod", ram: 8, storage: 256, cpu: "Helio G99" }),
  P(9, { name: "Unk", cpu: "WeirdChip", cpuScore: null }),
  P(10, { name: "China", url: "https://x/chinese-version" }),
], new Map([[P(10, { name: "China" }).key, { state: "broken", code: 404, url: "https://x/chinese-version", at: NOW }]]));
assert.strictEqual(q.counts.duplicates, 1);
const why = q.issues.conflicts.map((c) => c.why).join(" | ");
for (const t of [/5G لكن الشبكة/, /الرام \(16\) أكبر/, /مش بيتماشى مع الشركة/, /مختلف بين نسخ نفس الموديل/, /مش موجود في جدول التقييم/, /صينية/]) assert.ok(t.test(why), String(t));
assert.strictEqual(q.issues.missingSpecs.find((x) => x.name.startsWith("سامسونج A2")).missing.length, 6);
assert.ok(q.completeness < 100 && q.completeness > 50);
assert.strictEqual(q.counts.brokenLinks, 1); assert.strictEqual(q.linkStats.broken, 1);
assert.strictEqual(M.quality([], null).total, 0);
assert.strictEqual(M.quality([P(1, { price: NaN })]).counts.missingPrice, 1);

// ---- توصيات: كل توصية فيها سبب وأرقام
const prices = M.priceMonitor(old.concat(phones.slice(5)), rows, NOW.getTime());
const rec = M.recommendations({ phones, agg, opp, dem, prices, qual: q });
assert.ok(rec.length >= 4);
for (const r of rec) { assert.ok(r.title && r.reason && r.evidence.length && r.action.tab && ["high", "med", "low"].includes(r.severity), r.id); }
assert.ok(rec.some((r) => r.type === "add" && /20,000 – 25,000/.test(r.title)));
assert.ok(rec.some((r) => r.type === "dup") && rec.some((r) => r.type === "stale"));
const order = { high: 3, med: 2, low: 1 };
for (let i = 1; i < rec.length; i++) assert.ok(order[rec[i - 1].severity] >= order[rec[i].severity]);
// بدون بيانات: ما بيطلعش توصيات طلب وهمية
const none = M.recommendations({ phones, agg: M.aggregate([], 14, NOW), opp: M.opportunities(phones, M.aggregate([], 14, NOW), {}), dem: M.demand(phones, M.aggregate([], 14, NOW), {}), prices: M.priceMonitor(phones, [], NOW.getTime()), qual: M.quality(phones) });
assert.ok(!none.some((r) => ["add", "trend", "brand", "alt", "gap"].includes(r.type)), "مفيش بيانات = مفيش توصيات طلب");

// ---- لوحة المؤشرات
const dash = M.dashboard(agg, phones, {});
assert.strictEqual(dash.kpis[0].cur, 1400); assert.strictEqual(dash.kpis[0].growth.dir, "up");
assert.strictEqual(dash.series.cur.length, 14); assert.strictEqual(dash.series.prev.length, 14);
assert.strictEqual(dash.series.cur[0].inter, 10 + 2 + 1 + 1);
assert.strictEqual(dash.coverage.daysWithData, 14);
const dsh = M.dashboard(agg, phones, { brand: "شاومي" });
assert.strictEqual(dsh.filtered, true); assert.strictEqual(dsh.series.cur[0].inter, 1);
assert.strictEqual(dsh.kpis[0].cur, 1400, "الزيارات مش بتتأثر بالفلتر");
assert.ok(JSON.stringify(dash).length > 0 && !JSON.stringify(dash).includes("_ph"), "مفيش بيانات خام في الرد");

// ---- التصدير
assert.strictEqual(M.csvCell("=1+1"), "'=1+1");
assert.strictEqual(M.csvCell('a,"b"'), '"a,""b"""');
assert.strictEqual(M.csvCell(null), "");
const csv = M.toCsv(["a", "b"], [["x", 1], ["=cmd", "y,z"]]);
assert.ok(csv.startsWith("\ufeffa,b\r\n") && csv.includes("'=cmd") && csv.includes('"y,z"'));
const all = { demand: dem, opportunities: opp, prices: pm, quality: q, recommendations: rec };
for (const r of M.EXPORTS) { const e = M.exportRows(r, all); assert.ok(e && e.headers.length, r); e.rows.forEach((row) => assert.strictEqual(row.length, e.headers.length, r)); }
assert.strictEqual(M.exportRows("nope", all), null);

console.log("market tests passed");
