"use strict";
// محرك «المستشار الذكي»: بيقيّم موبايلات قاعدة البيانات الفعلية حسب إجابات الزائر وبيرجّع نسبة توافق وأسباب.
// ملف واحد بيشتغل في المتصفح (window.Advisor) وفي Node (require) عشان نفس الخوارزمية تتختبر وتتشغّل فورًا.
//
// الفكرة: لكل موبايل نحسب 5 درجات (0-1): كاميرا، ألعاب، بطارية، أداء، شاشة. أي درجة مالهاش بيان في القاعدة
// بتفضل «غير معروفة» (مش بنخمّن رقم)، وبتنزّل «ثقة» النتيجة. الأوزان بتطلع من 3 حاجات: الاستخدام الأساسي،
// أهمية كل جانب (0-5)، وترتيب الأولويات. وبعدها نمزج: الملاءمة 70% + الميزانية 14% + الشركة المفضلة 6% + تجارب المستخدمين 10%
// (الجزء ده بيدخل بس لو فيه 3 تجارب موافَق عليها على الأقل).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Advisor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const CRITERIA = ["camera", "gaming", "battery", "performance", "screen"];
  const CRIT_LABEL = { camera: "الكاميرا", gaming: "الألعاب", battery: "البطارية", performance: "الأداء", screen: "الشاشة" };
  // الاستخدام الأساسي بيدّي تركيز إضافي لجوانب معينة (معامل ضرب في الوزن)
  const USES = {
    gaming: { t: "ألعاب", d: "ألعاب ثقيلة وأداء عالي", prof: { gaming: 1.6, performance: 1.3, screen: 1.1, battery: 1, camera: 0.7 } },
    photo: { t: "تصوير وفيديو", d: "صور وفيديو بجودة كويسة", prof: { camera: 1.7, screen: 1.1, performance: 1, battery: 1, gaming: 0.6 } },
    social: { t: "سوشيال وتصفّح", d: "فيسبوك وتيك توك ويوتيوب", prof: { battery: 1.2, camera: 1.1, screen: 1, performance: 0.9, gaming: 0.6 } },
    work: { t: "شغل ودراسة", d: "تطبيقات كتير وبطارية تكمّل اليوم", prof: { performance: 1.3, battery: 1.3, screen: 1, camera: 0.7, gaming: 0.5 } },
    video: { t: "مشاهدة وأفلام", d: "شاشة حلوة وبطارية", prof: { screen: 1.7, battery: 1.3, performance: 0.9, camera: 0.6, gaming: 0.6 } },
    seniors: { t: "استخدام بسيط", d: "مكالمات وواتساب وبطارية قوية", prof: { battery: 1.5, screen: 1.4, camera: 0.8, performance: 0.7, gaming: 0.3 } },
    general: { t: "عادي ومتوازن", d: "توازن في كل حاجة", prof: { camera: 1, gaming: 1, battery: 1, performance: 1, screen: 1 } },
  };
  // «مش هتنازل عن»: كل شرط بيرجّع pass / fail / unknown (unknown = البيان مش مسجّل للموبايل ده)
  const MUST = {
    g5: { t: "يدعم 5G", f: (x) => (x.g5 === true ? "pass" : "fail") },
    ram8: { t: "رام 8 جيجا أو أكتر", f: (x) => (x.ram >= 8 ? "pass" : "fail") },
    ram12: { t: "رام 12 جيجا أو أكتر", f: (x) => (x.ram >= 12 ? "pass" : "fail") },
    storage128: { t: "تخزين 128 جيجا أو أكتر", f: (x) => (x.storage >= 128 ? "pass" : "fail") },
    storage256: { t: "تخزين 256 جيجا أو أكتر", f: (x) => (x.storage >= 256 ? "pass" : "fail") },
    battery5000: { t: "بطارية 5000 مللي أمبير أو أكتر", f: (x) => (!Number.isFinite(x.battery) ? "unknown" : x.battery >= 5000 ? "pass" : "fail") },
    cam50: { t: "كاميرا رئيسية 48 ميجابكسل أو أكتر", f: (x) => (!Number.isFinite(x.camera) ? "unknown" : x.camera >= 48 ? "pass" : "fail") },
    hz90: { t: "شاشة 90Hz أو أكتر", f: (x) => (!Number.isFinite(x.refreshRate) ? "unknown" : x.refreshRate >= 90 ? "pass" : "fail") },
    hz120: { t: "شاشة 120Hz أو أكتر", f: (x) => (!Number.isFinite(x.refreshRate) ? "unknown" : x.refreshRate >= 120 ? "pass" : "fail") },
    amoled: { t: "شاشة AMOLED", f: (x) => (!x.panel ? "unknown" : /amoled|oled|ltpo/i.test(x.panel) ? "pass" : "fail") },
    strongCpu: { t: "معالج قوي (70/100 أو أكتر)", f: (x) => (!Number.isFinite(x.cpuScore) ? "unknown" : x.cpuScore >= 70 ? "pass" : "fail") },
  };
  const PARTS_W = { fit: 0.7, budget: 0.14, brand: 0.06, trust: 0.1 };
  const WEAK_BELOW = 55; // أقل من كده الترشيح «ضعيف» بالنسبة لأولويات الزائر

  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const keyOf = (x) => [x.brand, x.name, x.ram, x.storage].join("|").toLowerCase();
  const camScore = (mp) => clamp01(Math.log(mp / 8) / Math.log(200 / 8)); // نفس معادلة الموقع
  const fin = Number.isFinite;

  /* ---------- الإجابات ---------- */
  function defaults() {
    return { budget: 0, flex: 0, use: "general", importance: { camera: 3, gaming: 3, battery: 3, performance: 3, screen: 3 }, ranking: [], brands: [], brandMode: "prefer", must: [], allowCn: false, limit: 5 };
  }
  // بتنضّف إجابات الزائر (حتى لو جاية من تخزين قديم أو عبث) وبترجّع { error } لو الميزانية غلط
  function normalizeAnswers(raw) {
    const a = defaults();
    raw = raw && typeof raw === "object" ? raw : {};
    const b = Math.round(Number(raw.budget));
    if (!fin(b) || b < 1000 || b > 500000) return { error: "اكتب ميزانية صحيحة بين 1,000 و500,000 جنيه" };
    a.budget = b;
    a.flex = [0, 0.1, 0.2].includes(Number(raw.flex)) ? Number(raw.flex) : 0;
    a.use = Object.prototype.hasOwnProperty.call(USES, raw.use) ? raw.use : "general";
    const imp = raw.importance && typeof raw.importance === "object" ? raw.importance : {};
    for (const c of CRITERIA) { const v = Math.round(Number(imp[c])); if (fin(v) && v >= 0 && v <= 5) a.importance[c] = v; }
    const seen = new Set();
    a.ranking = (Array.isArray(raw.ranking) ? raw.ranking : []).filter((c) => CRITERIA.includes(c) && !seen.has(c) && seen.add(c));
    a.brands = [...new Set((Array.isArray(raw.brands) ? raw.brands : []).map((s) => String(s).trim()).filter(Boolean))].slice(0, 12);
    a.brandMode = raw.brandMode === "only" ? "only" : "prefer";
    a.must = [...new Set((Array.isArray(raw.must) ? raw.must : []).filter((m) => Object.prototype.hasOwnProperty.call(MUST, m)))];
    a.allowCn = raw.allowCn === true;
    const l = Math.round(Number(raw.limit));
    a.limit = fin(l) ? Math.min(5, Math.max(3, l)) : 5;
    return a;
  }

  // أوزان الجوانب (مجموعها 1): الاستخدام × الأهمية × الترتيب
  function weights(a) {
    const prof = USES[a.use].prof;
    const order = a.ranking.length ? a.ranking : CRITERIA.slice().sort((p, q) => a.importance[q] - a.importance[p]);
    const w = {};
    let sum = 0;
    for (const c of CRITERIA) {
      const i = order.indexOf(c);
      const rank = i < 0 ? 1 : 1 + (0.5 * (order.length - 1 - i)) / Math.max(1, order.length - 1);
      w[c] = (0.05 + a.importance[c] / 5) * rank * prof[c]; // 0 = «مش مهم» (وزن شبه صفر)
      sum += w[c];
    }
    for (const c of CRITERIA) w[c] = w[c] / sum;
    return w;
  }

  /* ---------- درجات الجوانب من بيانات الموبايل ---------- */
  const lerp = (v, pts) => { // استكمال خطي بين نقاط [x, y] مرتّبة
    if (v <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (v <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (v - x0)) / (x1 - x0); }
    return pts[pts.length - 1][1];
  };
  const refreshScore = (hz) => lerp(hz, [[60, 0.2], [90, 0.55], [120, 0.85], [144, 1]]);
  const panelScore = (p) => (/amoled|oled|ltpo|dynamic/i.test(p) ? 1 : /ips|lcd|tft|pls/i.test(p) ? 0.5 : 0.6);
  const sizeScore = (inch) => (inch >= 6 && inch <= 6.9 ? 0.85 : 0.6);
  const mix = (parts) => { // متوسط موزون للبيانات المتاحة بس. null لو مفيش ولا بيان.
    const k = parts.filter((p) => p && fin(p[1]));
    const w = k.reduce((s, p) => s + p[0], 0);
    return w ? k.reduce((s, p) => s + p[0] * p[1], 0) / w : null;
  };
  const cpuN = (x) => (fin(x.cpuScore) ? x.cpuScore / 100 : null);
  const baseScores = (x) => ({
    camera: fin(x.camera) ? camScore(x.camera) : null,
    gaming: mix([[0.6, cpuN(x)], [0.25, clamp01(Math.min(x.ram, 12) / 12)], [0.15, fin(x.refreshRate) ? refreshScore(x.refreshRate) : null]]),
    battery: fin(x.battery) ? clamp01((x.battery - 3500) / 3000) : null,
    performance: mix([[0.6, cpuN(x)], [0.25, clamp01(Math.min(x.ram, 16) / 16)], [0.15, clamp01(Math.sqrt(Math.min(x.storage, 512) / 512))]]),
    screen: mix([[0.5, fin(x.refreshRate) ? refreshScore(x.refreshRate) : null], [0.35, x.panel ? panelScore(x.panel) : null], [0.15, fin(x.screenSize) ? sizeScore(x.screenSize) : null]]),
  });

  // تجارب المستخدمين الفعلية بتتمزج مع المواصفات: كل ما العينة أكبر كل ما وزنها أكبر (حد أقصى 40%)
  function withCommunity(base, comm) {
    const out = {};
    for (const c of CRITERIA) {
      const s = base[c];
      const e = comm && comm.asp && comm.asp[c];
      const ok = e && fin(e.avg) && e.n >= 2;
      if (!ok) { out[c] = { s, src: s === null ? "none" : "specs" }; continue; }
      const cs = clamp01((e.avg - 1) / 4);
      if (s === null) out[c] = e.n >= 3 ? { s: cs, src: "community", n: e.n } : { s: null, src: "none" };
      else { const beta = (0.4 * e.n) / (e.n + 5); out[c] = { s: (1 - beta) * s + beta * cs, src: "mixed", n: e.n }; }
    }
    return out;
  }

  function budgetScore(price, budget, flex) {
    if (price <= budget) return 0.75 + 0.25 * (1 - price / budget); // أرخص = أحسن (توفير)
    if (!flex) return 0;
    return Math.max(0, 0.75 - ((price - budget) / (budget * flex)) * 0.75);
  }
  function trustScore(c) {
    const m = c.n / (c.n + 4);
    return m * (0.5 * c.rec + 0.5 * clamp01((c.avg - 1) / 4)) + (1 - m) * 0.5;
  }

  /* ---------- شرح الترشيح ---------- */
  const MISSING_TXT = {
    camera: "الكاميرا غير مسجّلة", battery: "سعة البطارية غير مسجّلة", screen: "بيانات الشاشة غير مسجّلة (معدل التحديث ونوع اللوحة)",
    gaming: "مفيش بيانات كفاية لتقييم الألعاب", performance: "مفيش بيانات كفاية لتقييم الأداء",
  };
  function describe(x, A, w, sc, price, comm, now) {
    const pros = [], cons = [], missing = [];
    for (const c of CRITERIA) {
      if (w[c] < 0.14) continue; // الجوانب اللي مش مهمة للزائر مش بنتكلم عنها
      const s = sc[c].s;
      if (s === null) { missing.push(c === "performance" && !x.cpu ? "المعالج غير مسجّل" : MISSING_TXT[c]); continue; }
      const hi = s >= 0.7, lo = s < 0.4;
      if (!hi && !lo) continue;
      const src = sc[c].src === "community" ? ` (حسب ${sc[c].n} تجربة مستخدمين)` : "";
      if (c === "gaming") (hi ? pros : cons).push(hi ? (x.cpu ? `معالج ${x.cpu} قوي للألعاب` : `رام ${x.ram} جيجا مناسبة للألعاب`) + src : "أداء الألعاب متواضع بالنسبة لأولوياتك" + src);
      if (c === "camera") (hi ? pros : cons).push(fin(x.camera) ? `كاميرا رئيسية ${fmt(x.camera)} ميجابكسل` + (hi ? "" : " فقط") + src : "تقييم الكاميرا من تجارب المستخدمين" + src);
      if (c === "battery") (hi ? pros : cons).push(fin(x.battery) ? `بطارية ${fmt(x.battery)} مللي أمبير` + (hi ? "" : " (أقل من المطلوب)") + src : (hi ? "بطارية قوية" : "البطارية ضعيفة") + src);
      if (c === "performance") (hi ? pros : cons).push(hi ? `أداء قوي: ${x.cpu ? x.cpu + " مع " : ""}رام ${x.ram} وتخزين ${fmt(x.storage)} جيجا` + src : `أداء عام متواضع (رام ${x.ram} وتخزين ${fmt(x.storage)})` + src);
      if (c === "screen") (hi ? pros : cons).push((fin(x.refreshRate) ? `شاشة ${x.refreshRate}Hz${x.panel ? " " + x.panel : ""}` : "شاشة حسب تجارب المستخدمين") + (hi ? "" : " (أضعف من المطلوب)") + src);
    }
    if (!fin(x.cpuScore) && (w.performance >= 0.14 || w.gaming >= 0.14)) missing.push(x.cpu ? "المعالج غير متعرّف عليه في جدول التقييم، فالأداء من الرام والتخزين" : "المعالج غير مسجّل، فتقييم الأداء من الرام والتخزين فقط");
    if (A.must.includes("g5") && x.g5) pros.push("يدعم 5G");
    const diff = A.budget - price;
    if (diff >= A.budget * 0.05) pros.push(`أقل من ميزانيتك بـ ${fmt(diff)} جنيه`);
    else if (diff < 0) cons.push(`أغلى من ميزانيتك بـ ${fmt(-diff)} جنيه (${Math.round((-diff / A.budget) * 100)}%)`);
    if (comm && comm.n >= 3) {
      if (comm.rec >= 0.75) pros.push(`${Math.round(comm.rec * 100)}% من ${comm.n} مستخدم بينصحوا بيه`);
      else if (comm.rec <= 0.4) cons.push(`${Math.round((1 - comm.rec) * 100)}% من ${comm.n} مستخدم مش بينصحوا بيه`);
      const top = Object.entries(comm.issues || {}).sort((p, q) => q[1] - p[1])[0];
      if (top && top[1] >= 2 && top[1] / comm.n >= 0.25 && typeof comm.labels === "object" && comm.labels[top[0]]) cons.push(`أكتر عيب ذكره المستخدمين: ${comm.labels[top[0]]} (${top[1]} من ${comm.n})`);
    } else missing.push("لسه مفيش تجارب مستخدمين كفاية للموبايل ده");
    const age = x.priceDate ? (now - new Date(x.priceDate).getTime()) / 864e5 : null;
    if (age !== null && age > 30) missing.push(`السعر اتحدّث من ${Math.round(age)} يوم، راجعه قبل الشراء`);
    return { pros: pros.slice(0, 4), cons: cons.slice(0, 4), missing };
  }

  /* ---------- الترشيح ---------- */
  // opts: { community: { [key]: {n, avg, rec, asp, issues} }, labels: { tag: label }, now }
  function recommend(phones, raw, opts) {
    opts = opts || {};
    const A = normalizeAnswers(raw);
    if (A.error) return { error: A.error };
    const now = opts.now || Date.now();
    const W = weights(A);
    const excluded = { overBudget: 0, chinese: 0, brand: 0, must: {}, total: 0 };
    const pool = [];
    let nearest = null; // أرخص موبايل اتشال بسبب الميزانية فقط (لاقتراح رفعها)
    for (const x of phones || []) {
      if (!x || !fin(x.price) || !fin(x.ram) || !fin(x.storage)) continue;
      excluded.total++;
      const limit = A.budget * (1 + A.flex);
      let why = null;
      if (!A.allowCn && x.cn) { excluded.chinese++; why = "cn"; }
      else if (A.brandMode === "only" && A.brands.length && !A.brands.includes(x.brand)) { excluded.brand++; why = "brand"; }
      if (!why) {
        const unknown = [];
        for (const m of A.must) {
          const r = MUST[m].f(x);
          if (r === "fail") { excluded.must[m] = (excluded.must[m] || 0) + 1; why = "must"; break; }
          if (r === "unknown") unknown.push(m);
        }
        if (!why && x.price > limit) { excluded.overBudget++; why = "price"; if (!nearest || x.price < nearest.price) nearest = x; }
        else if (!why) pool.push({ x, unknown });
      }
    }
    // الموبايلات اللي «في الميزانية» لكن شرط من «مش هتنازل عنه» استبعدها: ما بتتعدّش كـ overBudget
    const scored = pool.map(({ x, unknown }) => {
      const key = keyOf(x);
      const c = opts.community && opts.community[key];
      const comm = c && c.n ? { ...c, labels: opts.labels || {} } : null;
      const sc = withCommunity(baseScores(x), comm);
      let known = 0, acc = 0;
      for (const k of CRITERIA) if (sc[k].s !== null) { known += W[k]; acc += W[k] * sc[k].s; }
      const quality = known ? acc / known : 0;
      const parts = [[PARTS_W.fit, quality], [PARTS_W.budget, budgetScore(x.price, A.budget, A.flex)]];
      if (A.brands.length && A.brandMode === "prefer") parts.push([PARTS_W.brand, A.brands.includes(x.brand) ? 1 : 0]);
      if (comm && comm.n >= 3 && fin(comm.avg) && fin(comm.rec)) parts.push([PARTS_W.trust, trustScore(comm)]);
      const tw = parts.reduce((s, p) => s + p[0], 0);
      const raw = parts.reduce((s, p) => s + p[0] * p[1], 0) / tw;
      const penalty = Math.min(3, unknown.length) * 0.03 + ((x.priceDate && (now - new Date(x.priceDate).getTime()) / 864e5 > 45) ? 0.02 : 0);
      const match = Math.min(99, Math.max(0, Math.round(100 * (raw * (0.8 + 0.2 * known) - penalty))));
      const d = describe(x, A, W, sc, x.price, comm, now);
      unknown.forEach((m) => d.missing.push(`مش متأكدين: ${MUST[m].t} (البيان مش مسجّل)`));
      const confidence = known >= 0.9 && fin(x.cpuScore) ? "high" : known >= 0.6 ? "medium" : "low";
      return {
        phone: x, key, match, weak: match < WEAK_BELOW, quality: Math.round(quality * 100), coverage: Math.round(known * 100), confidence,
        criteria: Object.fromEntries(CRITERIA.map((k) => [k, { score: sc[k].s === null ? null : Math.round(sc[k].s * 100), weight: Math.round(W[k] * 100), src: sc[k].src }])),
        budgetFit: Math.round(budgetScore(x.price, A.budget, A.flex) * 100), overBudget: x.price > A.budget,
        community: comm ? { n: comm.n, avg: comm.avg, rec: comm.rec } : null,
        pros: d.pros, cons: d.cons, missing: d.missing, variants: 0,
      };
    });
    // نفس الموديل بسعات مختلفة: نعرض الأنسب بس ونذكر إن فيه سعات تانية
    const best = new Map();
    for (const r of scored.sort((p, q) => q.match - p.match || (q.phone.cpuScore || 0) - (p.phone.cpuScore || 0) || p.phone.price - q.phone.price)) {
      const g = (r.phone.brand + "|" + r.phone.name).toLowerCase();
      if (best.has(g)) best.get(g).variants++; else best.set(g, r);
    }
    const results = [...best.values()].slice(0, A.limit);
    const notes = [];
    if (pool.length) for (const c of CRITERIA) {
      if (W[c] < 0.15) continue;
      const lacking = pool.filter((p) => baseScores(p.x)[c] === null).length;
      if (lacking / pool.length >= 0.5) notes.push(`${MISSING_TXT[c]} لـ ${Math.round((lacking / pool.length) * 100)}% من الموبايلات المناسبة، فالترشيح بيعتمد على باقي البيانات.`);
    }
    const suggestions = [];
    if (!results.length) {
      if (nearest) suggestions.push({ type: "budget", text: `أقرب موبايل مناسب سعره ${fmt(nearest.price)} جنيه. جرّب ترفع الميزانية أو تسمح بزيادة ${A.flex ? "أكبر" : "10%"}.`, budget: nearest.price });
      const worst = Object.entries(excluded.must).sort((p, q) => q[1] - p[1])[0];
      if (worst) suggestions.push({ type: "must", text: `شرط «${MUST[worst[0]].t}» استبعد ${fmt(worst[1])} موبايل. جرّب تشيله.`, must: worst[0] });
      if (excluded.brand) suggestions.push({ type: "brand", text: "جرّب تخلّي الشركات «مفضّلة» بدل «بس» عشان تظهر شركات تانية." });
    }
    return { answers: A, weights: Object.fromEntries(CRITERIA.map((c) => [c, Math.round(W[c] * 100)])), results, considered: pool.length, excluded, suggestions, notes, bestMatch: results.length ? results[0].match : 0 };
  }

  return { CRITERIA, CRIT_LABEL, USES, MUST, WEAK_BELOW, defaults, normalizeAnswers, weights, baseScores, withCommunity, budgetScore, recommend, keyOf, camScore };
});
