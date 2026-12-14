"use strict";
// مركز استخبارات السوق (لوحة المدير): لوحة مؤشرات تفاعلية، تحليل الطلب، فرص السوق، مراقبة الأسعار، جودة القاعدة، توصيات، وتصدير.
// كل الأرقام جاية من /api/admin/market/* (بيانات القاعدة وسجلات الاستخدام الفعلية). مفيش أي بيانات مولّدة.
(function () {
  const { h, clear, fmt } = window.H;
  const root = document.getElementById("mkAdmin");
  if (!root) return;
  const M = "/api/admin/market";
  const SUB = [["dash", "لوحة المؤشرات"], ["demand", "تحليل الطلب"], ["opp", "فرص السوق"], ["prices", "مراقبة الأسعار"], ["quality", "جودة البيانات"], ["recs", "التوصيات"]];
  const S = { sub: "dash", built: false, days: 30, brand: "", min: "", max: "", stale: 30, change: 10, compare: true, brands: [], fresh: false };
  let body, bar, note;
  const growth = (g) => { const x = Charts.growth(g); return h("span", { class: "mk-g " + x.cls, text: x.text }); };
  const loading = () => h("div", { class: "xa-state" }, h("span", { class: "xa-spin", "aria-hidden": "true" }), " جاري تحليل البيانات...");
  const state = (t, retry) => h("div", { class: "xa-state" }, h("p", { text: t }), retry ? h("button", { class: "btn ghost small", type: "button", onclick: retry, text: "حاول تاني" }) : null);
  const btn = (t, fn, cls = "ghost") => h("button", { class: `btn ${cls} small`, type: "button", onclick: fn, text: t });
  const qs = (extra) => { const p = new URLSearchParams({ days: S.days, stale: S.stale, change: S.change, ...(extra || {}) }); if (S.brand) p.set("brand", S.brand); if (S.min) p.set("min", S.min); if (S.max) p.set("max", S.max); if (S.fresh) { p.set("fresh", "1"); S.fresh = false; } return p.toString(); };
  const get = (sec) => api(`${M}/${sec}?${qs()}`);
  const openPhoneById = (id) => { const p = typeof allPhones !== "undefined" && allPhones.find((x) => x.id === id); if (p) { showTab("phones"); openPhone(p); } else toast("افتح تبويب الموبايلات الأول", "bad"); };
  const openHist = (id) => { const p = typeof allPhones !== "undefined" && allPhones.find((x) => x.id === id); if (p) openHistory(p); else toast("افتح تبويب الموبايلات الأول", "bad"); };
  const sec = (title, ...kids) => h("section", { class: "mk-sec" }, h("h3", { text: title }), kids);
  const table = (heads, rows, empty) => rows.length ? h("div", { class: "xa-tw" }, h("table", { class: "xa-table" }, h("thead", null, h("tr", null, heads.map((t) => h("th", { scope: "col", text: t })))), h("tbody", null, rows))) : state(empty || "مفيش بيانات.");
  const tr = (cells, cls) => h("tr", { class: cls || "" }, cells.map((c) => h("td", null, c)));
  // قوائم طويلة: بنعرض 15 ونزوّد بزرار
  function more(box, items, render, step = 15) {
    let n = 0;
    const holder = h("div"), b = btn("عرض المزيد", () => draw());
    const draw = () => { items.slice(n, n + step).forEach((i) => holder.append(render(i))); n += step; b.hidden = n >= items.length; b.textContent = `عرض المزيد (${items.length - n})`; };
    box.append(holder, b); draw();
  }

  function build() {
    note = h("div", { class: "mk-note", hidden: true, role: "status" });
    const brandSel = h("select", { "aria-label": "الشركة", onchange: (e) => { S.brand = e.target.value; go(S.sub); } }, h("option", { value: "", text: "كل الشركات" }));
    S.brandSel = brandSel;
    const num = (key, ph) => h("input", { type: "number", min: 0, step: 500, placeholder: ph, "aria-label": ph, value: S[key], onchange: (e) => { S[key] = e.target.value; go(S.sub); } });
    const rep = h("select", { "aria-label": "تقرير للتصدير" }, [["demand", "الطلب (الموبايلات)"], ["bands", "فئات الأسعار"], ["brands", "الشركات"], ["price-changes", "تغيرات الأسعار"], ["price-anomalies", "أسعار غير منطقية"], ["stale", "أسعار قديمة"], ["quality", "جودة البيانات"], ["recommendations", "التوصيات"], ["all", "كل التقارير (JSON)"]].map(([v, t]) => h("option", { value: v, text: t })));
    const fmtSel = h("select", { "aria-label": "صيغة التصدير" }, h("option", { value: "csv", text: "CSV (Excel)" }), h("option", { value: "json", text: "JSON" }));
    bar = h("div", { class: "mk-bar" },
      h("label", null, "الفترة ", h("select", { onchange: (e) => { S.days = Number(e.target.value); go(S.sub); } }, [7, 14, 30, 90].map((d) => h("option", { value: d, selected: S.days === d, text: `آخر ${d} يوم` })))),
      h("label", null, "الشركة ", brandSel), h("label", null, "السعر من ", num("min", "من")), h("label", null, "إلى ", num("max", "إلى")),
      btn("تحديث", () => { S.fresh = true; go(S.sub); }),
      h("span", { class: "mk-exp" }, rep, fmtSel, btn("تصدير", () => {
        const fmtV = rep.value === "all" ? "json" : fmtSel.value;
        const a = h("a", { href: `${M}/export?${qs({ report: rep.value, format: fmtV })}`, download: "" }); document.body.append(a); a.click(); a.remove();
      }, "")));
    const tabs = h("div", { class: "xa-tabs", role: "tablist", "aria-label": "أقسام مركز السوق" }, SUB.map(([k, t]) => h("button", { class: "xa-tab", type: "button", role: "tab", "aria-selected": String(k === S.sub), "data-k": k, onclick: () => go(k), text: t })));
    body = h("div", { class: "xa-body" });
    clear(root).append(h("div", { class: "a-card" }, h("div", { class: "a-head" }, h("div", null, h("h2", { text: "مركز استخبارات السوق" }), h("span", { class: "summary", text: "تحليل بيانات الموقع الفعلية لاتخاذ قرارات: الطلب، الفرص، الأسعار، وجودة القاعدة" }))), tabs, bar, note, body));
    S.built = true;
  }
  function paintMeta(meta) {
    if (!meta) return;
    if (meta.brands && meta.brands.join() !== S.brands.join()) { S.brands = meta.brands; S.brandSel.replaceChildren(h("option", { value: "", text: "كل الشركات" }), ...meta.brands.map((b) => h("option", { value: b, selected: b === S.brand, text: b }))); }
    const msgs = [];
    if (!meta.daysWithData) msgs.push("مفيش بيانات زوار مسجّلة في الفترة دي بعد. التحليلات المبنية على الزيارات هتظهر لما الزوار يستخدموا الموقع.");
    else if (meta.daysWithData < meta.days) msgs.push(`بيانات الزوار متاحة لـ ${meta.daysWithData} يوم من ${meta.days}${meta.prevDaysWithData ? "" : " (مفيش بيانات للفترة السابقة، فمؤشرات النمو مش هتظهر)"}.`);
    msgs.push(meta.newTracking);
    note.hidden = false; note.textContent = msgs.join(" ");
  }
  function go(k) {
    S.sub = k;
    root.querySelectorAll(".xa-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === k)));
    clear(body).append(loading());
    VIEWS[k]().catch((e) => clear(body).append(state("تعذّر التحميل: " + (e.message || ""), () => go(k))));
  }

  /* ---------- لوحة المؤشرات ---------- */
  async function dash() {
    const d = await get("dashboard"); paintMeta(d.meta);
    clear(body);
    if (d.filtered) body.append(h("p", { class: "mk-note", text: "الفلاتر مطبّقة على بيانات الموبايلات والفئات السعرية. إجمالي الزيارات والزوار مش بيتأثر بيها." }));
    body.append(h("div", { class: "mk-kpis" }, d.kpis.map((k) => h("div", { class: "mk-kpi" }, h("span", { class: "l", text: k.label }), h("b", { text: fmt(k.cur) }), h("div", { class: "g" }, growth(k.growth), h("small", { text: `قبلها: ${fmt(k.prev)}` })), k.note ? h("small", { class: "n", text: k.note }) : null))));
    const c1 = h("div", { class: "xa-chart" });
    body.append(sec("الاتجاه اليومي", h("label", { class: "check" }, h("input", { type: "checkbox", checked: S.compare, onchange: (e) => { S.compare = e.target.checked; draw1(); } }), h("span", { text: "قارن بالفترة السابقة" })), c1));
    const draw1 = () => {
      const lab = d.series.cur.map((x) => x.day.slice(5));
      const ser = [["visits", "الزيارات", "s0"], ["searches", "البحث", "s1"], ["inter", "تفاعل الموبايلات", "s2"], ["adv", "المستشار", "s3"]];
      const series = ser.map(([k, n, c]) => ({ key: k, name: n, cls: c, values: d.series.cur.map((x) => x[k]) }));
      if (S.compare) ser.forEach(([k, n, c]) => series.push({ key: k + "p", name: n + " (السابقة)", cls: c, dashed: true, values: d.series.prev.map((x) => x[k]) }));
      Charts.line(c1, { title: "الاتجاه اليومي", labels: lab, series });
    };
    draw1();
    const c2 = h("div", { class: "xa-chart" }), c3 = h("div", { class: "xa-chart" }), c4 = h("div", { class: "xa-chart" });
    body.append(sec("البحث حسب الميزانية (الحالية مقابل السابقة)", c2), sec("الاستخدامات المختارة في البحث", c3), sec("ساعات النشاط (حسب بداية الزيارة)", c4));
    Charts.bars(c2, { items: d.budget.map((b) => ({ label: b.label, value: b.cur, prev: b.prev })) });
    const U = { best: "الأفضل", "price-asc": "الأرخص", "price-desc": "الأغلى", ram: "الرام", camera: "الكاميرا", cpu: "المعالج", value: "القيمة" };
    Charts.bars(c3, { items: d.usage.map((u) => ({ label: U[u.label.replace("_", "-")] || u.label, value: u.cur, prev: u.prev })) });
    Charts.bars(c4, { items: d.hours.map((v, i) => ({ label: `${String(i).padStart(2, "0")}:00`, value: v })).filter((x) => x.value > 0), fmt: fmt });
  }

  /* ---------- الطلب ---------- */
  async function demand() {
    const { demand: d, meta } = await get("demand"); paintMeta(meta);
    clear(body);
    if (!d.sample) { body.append(state("مفيش تفاعل مسجّل في الفترة والفلاتر دي بعد.")); }
    body.append(h("p", { class: "mk-note", text: d.note + (d.brandSearchNote ? " " + d.brandSearchNote : "") }));
    const list = (title, items, valLabel) => { const c = h("div", { class: "xa-chart" }); Charts.bars(c, { items: items.map((i) => ({ label: i.name, sub: i.price ? fmt(i.price) + " جنيه" : "", value: i.count, prev: i.prev })), fmt }); return sec(title, items.length ? c : state("مفيش بيانات بعد."), items.length ? h("div", { class: "mk-gl" }, items.map((i) => h("span", null, i.name.split(" ").slice(0, 2).join(" ") + ": ", growth(i.growth)))) : null); };
    body.append(sec("الأكتر اهتمامًا (مشاهدة + مقارنة + مفضلة + مشاركة + تنبيه)", table(["الموبايل", "السعر", "نقاط الاهتمام", "مشاهدات", "مقارنات", "مفضلة", "مشاركات", "نمو"], d.interested.map((x) => tr([x.id ? h("a", { href: "#", onclick: (e) => { e.preventDefault(); openPhoneById(x.id); }, text: x.name }) : x.name, x.price ? fmt(x.price) : "—", fmt(x.score), fmt(x.view), fmt(x.cmp), fmt(x.fav), fmt(x.share), growth(x.growth)])), "مفيش بيانات بعد.")));
    body.append(list("الأكتر مشاهدة", d.viewed), list("الأكتر إضافة للمفضلة", d.favorited), list("الأكتر مقارنة", d.compared));
    const c = h("div", { class: "xa-chart" });
    body.append(sec("الفئات السعرية الأكتر اهتمامًا (بحث + 2× تشغيل المستشار)", c, h("div", { class: "mk-gl" }, d.bands.filter((b) => b.demand).map((b) => h("span", null, `${b.band}: ${b.share}% `, growth(b.growth))))));
    Charts.bars(c, { items: d.bands.map((b) => ({ label: b.band, sub: `${b.share}%`, value: b.demand, prev: b.prev })) });
    body.append(sec("الشركات الأكتر بحثًا واهتمامًا", table(["الشركة", "بحث مباشر", "نقاط اهتمام بموبايلاتها"], d.brands.map((b) => tr([b.name, fmt(b.searches), fmt(b.interest)])), "مفيش بيانات بحث بالشركة بعد.")));
  }

  /* ---------- الفرص ---------- */
  async function opp() {
    const { opportunities: o, meta } = await get("opportunities"); paintMeta(meta);
    clear(body);
    body.append(sec("الفئات السعرية: الطلب مقابل العرض", table(["الفئة (جنيه)", "الطلب", "نصيب الطلب", "عدد الموبايلات", "نصيب العرض", "الطلب/العرض", "بحث بنتائج 0–2", "الاتجاه", ""], o.bands.map((b) => tr([b.band, fmt(b.demand), b.demandShare + "%", fmt(b.supply), b.supplyShare + "%", b.ratio === null ? "—" : b.ratio + "×", b.searches ? `${b.unmetPct}% (${fmt(b.zero + b.low)} من ${fmt(b.searches)})` : "—", growth(b.growth), b.gap ? h("span", { class: "xa-st bad", text: b.thin ? "عرض ضعيف جدًا" : "فجوة" }) : null], b.gap ? "gap" : "")), "مفيش فئات.")));
    body.append(sec("تغطية الشركات", table(["الشركة", "الاهتمام", "نصيب الاهتمام", "موبايلات الشركة", "نصيب العرض", "الحالة"], o.brands.map((b) => tr([b.name, fmt(b.interest), b.interestShare + "%", fmt(b.supply), b.supplyShare + "%", b.need ? h("span", { class: "xa-st bad", text: "محتاجة تغطية" }) : "كويس"])), "مفيش بيانات.")));
    body.append(sec("موبايلات عليها اهتمام ومفيش لها بدائل مناسبة (نفس السعر ±15% وتقييم قريب)", table(["الموبايل", "السعر", "الاهتمام", "البدائل", "تقييم الموقع"], o.noAlternatives.map((n) => tr([n.name, fmt(n.price), fmt(n.interest), fmt(n.alternatives), n.score])), "مفيش موبايل مهتم بيه الزوار من غير بدائل (أو مفيش بيانات اهتمام كفاية).")));
    body.append(sec("فجوات من سلوك المستشار الذكي", table(["الأولوية", "تشغيلات", "ترشيحات ضعيفة", "نسبة الضعف"], o.advisorGaps.map((g) => tr([({ camera: "الكاميرا", gaming: "الألعاب", battery: "البطارية", performance: "الأداء", screen: "الشاشة" })[g.criterion], fmt(g.runs), fmt(g.weak), g.weakPct + "%"])), "مفيش تشغيلات كفاية للمستشار (لازم 5 على الأقل لكل أولوية).")));
    body.append(sec("شركات بحث الزوار عنها وملقوش نتائج", table(["الشركة", "عمليات البحث", "بدون نتائج"], o.brandZero.map((b) => tr([b.name, fmt(b.searches), fmt(b.zero)])), "مفيش عمليات بحث بدون نتائج مسجّلة.")));
  }

  /* ---------- الأسعار ---------- */
  async function prices() {
    const { prices: p, meta } = await get("prices"); paintMeta(meta);
    clear(body);
    const th = h("div", { class: "mk-th" }, h("label", null, "سعر قديم بعد ", h("input", { type: "number", min: 3, max: 365, value: S.stale, onchange: (e) => { S.stale = Math.max(3, Number(e.target.value) || 30); go("prices"); } }), " يوم"), h("label", null, "تغيّر كبير من ", h("input", { type: "number", min: 1, max: 100, value: S.change, onchange: (e) => { S.change = Math.max(1, Number(e.target.value) || 10); go("prices"); } }), "%"), h("span", { class: "summary", text: `${fmt(p.withHistory)} موبايل من ${fmt(p.total)} ليهم سجل أسعار فعلي (نقطتين أو أكتر).` }));
    body.append(th);
    const histBtn = (id) => (id ? btn("السجل", () => openHist(id)) : null);
    const link = (name, id) => id ? h("a", { href: "#", onclick: (e) => { e.preventDefault(); openPhoneById(id); }, text: name }) : name;
    body.append(sec(`تغيّرات كبيرة في آخر ${p.thresholds.days} يوم`, table(["الموبايل", "من", "إلى", "التغيّر", "التاريخ", "المصدر", ""], p.changes.map((c) => tr([link(c.name, c.id), fmt(c.from), fmt(c.to), h("span", { class: "mk-g " + (c.pct > 0 ? "down" : "up"), text: (c.pct > 0 ? "▲ +" : "▼ ") + c.pct + "%" }), new Date(c.at).toLocaleDateString("ar-EG"), ({ upload: "رفع ملف", edit: "تعديل", manual: "إضافة", undo: "تراجع" })[c.src] || c.src, c.hist >= 2 ? histBtn(c.id) : null])), "مفيش تغيّرات كبيرة في الفترة دي.")));
    body.append(sec("أسعار غير منطقية", table(["الموبايل", "السعر", "السبب", "الخطورة"], p.anomalies.map((a) => tr([link(a.name, a.id), fmt(a.price), a.detail, h("span", { class: "xa-st " + (a.severity === "high" ? "bad" : ""), text: a.severity === "high" ? "راجعه" : "للعلم" })], a.severity === "high" ? "gap" : "")), "مفيش أسعار مشبوهة. (بنقارن بموبايلات بتقييم قريب بشرط 5 موبايلات على الأقل.)")));
    const c = h("div");
    body.append(sec(`أسعار لم تتحدّث من أكتر من ${p.thresholds.stale} يوم (${fmt(p.stale.length)})`, c));
    if (!p.stale.length) c.append(state("كل الأسعار محدّثة. 👌")); else more(c, p.stale, (s) => h("div", { class: "mk-row" }, link(s.name, s.id), h("span", { text: fmt(s.price) + " جنيه" }), h("span", { class: "xa-st bad", text: s.days === null ? "من غير تاريخ" : s.days + " يوم" }), histBtn(s.id)));
  }

  /* ---------- الجودة ---------- */
  let linkRun = false;
  async function quality() {
    const { quality: q, meta } = await get("quality"); paintMeta(meta);
    clear(body);
    const c = q.counts;
    body.append(h("div", { class: "mk-kpis" },
      h("div", { class: "mk-kpi" }, h("span", { class: "l", text: "اكتمال القاعدة" }), h("b", { text: q.completeness + "%" }), h("small", { text: `${fmt(q.total)} موبايل` })),
      [["مجموعات مكررة", c.duplicates], ["مواصفات ناقصة", c.missingSpecs], ["أسعار مفقودة", c.missingPrice], ["بيانات متعارضة", c.conflicts], ["روابط مكسورة", c.brokenLinks]].map(([l, v]) => h("div", { class: "mk-kpi" + (v ? " warn" : "") }, h("span", { class: "l", text: l }), h("b", { text: fmt(v) })))));
    const fc = h("div", { class: "xa-chart" }); body.append(sec("المواصفات الناقصة (عدد الموبايلات اللي مفيهاش)", fc));
    Charts.bars(fc, { items: q.fieldStats.map((f) => ({ label: f.label, value: f.missing, flag: q.total && f.missing / q.total >= 0.4 })), fmt });
    const link = (n, id) => id ? h("a", { href: "#", onclick: (e) => { e.preventDefault(); openPhoneById(id); }, text: n }) : n;
    const dupC = h("div"); body.append(sec("موبايلات مكررة", dupC)); q.issues.duplicates.length ? more(dupC, q.issues.duplicates, (x) => h("div", { class: "mk-row" }, h("b", { text: x.name }), h("span", { text: `${x.count} نسخ · ${x.prices.map(fmt).join(" / ")}` }), ...x.ids.map((id, i) => btn("افتح " + (i + 1), () => openPhoneById(id))))) : dupC.append(state("مفيش مكرر. ✓"));
    const cfC = h("div"); body.append(sec("بيانات متعارضة", cfC)); q.issues.conflicts.length ? more(cfC, q.issues.conflicts, (x) => h("div", { class: "mk-row" }, link(x.name, x.id), h("span", { class: "xa-st bad", text: x.why }))) : cfC.append(state("مفيش تعارضات. ✓"));
    const spC = h("div"); body.append(sec("مواصفات ناقصة", spC)); q.issues.missingSpecs.length ? more(spC, q.issues.missingSpecs.slice().sort((a, b) => a.completeness - b.completeness), (x) => h("div", { class: "mk-row" }, link(x.name, x.id), h("span", { text: "ناقص: " + x.missing.join("، ") }), h("span", { class: "xa-st", text: x.completeness + "%" }))) : spC.append(state("كل المواصفات مكتملة. ✓"));
    if (q.issues.missingPrice.length) body.append(sec("أسعار مفقودة", h("div", null, q.issues.missingPrice.map((x) => h("div", { class: "mk-row" }, link(x.name, x.id))))));
    // الروابط: فحص فعلي على دفعات
    const ls = q.linkStats, prog = h("div", { class: "summary", "aria-live": "polite" }), lb = btn("افحص الروابط الآن", async () => {
      if (linkRun) return; linkRun = true; lb.disabled = true;
      try {
        let rem = 1, done = 0, broken = 0;
        while (rem > 0) { const r = await api(`${M}/links/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); rem = r.remaining; done += r.checked; broken += r.broken; prog.textContent = `اتفحص ${fmt(done)} رابط... (متبقي ${fmt(rem)})`; if (!r.checked) break; }
        toast(`خلّص الفحص: ${fmt(done)} رابط، ${fmt(broken)} مكسور`); S.fresh = true; go("quality");
      } catch (e) { toast(e.message, "bad"); } finally { linkRun = false; lb.disabled = false; }
    }, "");
    const lkC = h("div"); body.append(sec("روابط المصدر", h("p", { class: "summary", text: `${fmt(ls.total)} رابط · اتفحص ${fmt(ls.checked)} · سليم ${fmt(ls.ok)} · مكسور ${fmt(ls.broken)} · غير مؤكد ${fmt(ls.unverified)} (مواقع بتمنع الفحص الآلي أو مؤقتة).` }), h("div", { class: "xa-acts" }, lb), prog, lkC));
    q.issues.links.length ? more(lkC, q.issues.links, (x) => h("div", { class: "mk-row" }, link(x.name, x.id), h("a", { href: x.url, target: "_blank", rel: "noopener noreferrer nofollow", text: "الرابط" }), h("span", { class: "xa-st bad", text: x.code ? "HTTP " + x.code : x.reason }))) : lkC.append(state(ls.checked ? "مفيش روابط مكسورة. ✓" : "لسه ما اتفحصتش. اضغط «افحص الروابط الآن»."));
  }

  /* ---------- التوصيات ---------- */
  async function recs() {
    const { recommendations: r, meta } = await get("recommendations"); paintMeta(meta);
    clear(body);
    if (!r.length) { body.append(state("مفيش توصيات حاليًا: البيانات سليمة ومفيش فجوات واضحة. التوصيات المبنية على الطلب بتظهر لما يتجمّع تفاعل كفاية من الزوار.")); return; }
    const SEVL = { high: "عالية", med: "متوسطة", low: "منخفضة" };
    body.append(h("div", { class: "mk-recs" }, r.map((x) => h("article", { class: "mk-rec " + x.severity },
      h("div", { class: "xa-top" }, h("span", { class: "xa-st " + (x.severity === "high" ? "bad" : ""), text: "أولوية " + SEVL[x.severity] }), h("b", { text: x.title })),
      h("p", { text: x.reason }), h("div", { class: "xa-chips" }, x.evidence.map((e) => h("span", { class: "xa-chip", text: `${e.label}: ${e.value}` }))),
      h("div", { class: "xa-acts" }, btn(x.action.hint, () => showTab(x.action.tab), ""))))));
  }

  const VIEWS = { dash, demand, opp, prices, quality, recs };
  window.marketShow = function () { if (!S.built) build(); go(S.sub); };
})();
