"use strict";
// مزايا جديدة للزوار: (1) منحنى تاريخ سعر كل موبايل، (2) مساعد الاختيار الذكي (ميزانية + استخدام).
// بيتحمّل بعد features.js وبيستخدم دوال app.js العامة (el, fmt, R, pkey, score, camScore, store, toast).
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const dlabel = (t) => { const d = new Date(t); return d.getDate() + " " + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); };
  const openDlg = (d) => { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); };
  const closeDlg = (d) => { if (typeof d.close === "function") d.close(); else d.removeAttribute("open"); };
  const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const ICON_CHART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/></svg>';

  function makeDialog(cls, titleId) {
    const d = el("dialog", "pub-dlg " + cls);
    d.setAttribute("aria-labelledby", titleId);
    d.addEventListener("click", (e) => { if (e.target === d) closeDlg(d); });
    document.body.appendChild(d);
    return d;
  }
  function head(titleId, title, sub, onClose) {
    const h = el("div", "pub-dlg-head");
    const box = el("div");
    const t = el("h2", "", title); t.id = titleId;
    box.appendChild(t);
    if (sub !== undefined) { const s = el("small", "", sub); s.className = "in-sub"; box.appendChild(s); }
    const x = el("button", "cmp-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "إغلاق");
    x.addEventListener("click", onClose);
    h.append(box, x);
    return { h, sub: box.querySelector(".in-sub") };
  }

  /* =================== 1) تاريخ السعر =================== */
  let hDlg, hBody, hSub;
  const hCache = new Map();
  function buildHist() {
    hDlg = makeDialog("in-dlg hist-dlg", "histTitle");
    const hd = head("histTitle", "تاريخ السعر", "", () => closeDlg(hDlg));
    hSub = hd.sub;
    hBody = el("div", "hist-body");
    hDlg.append(hd.h, hBody);
  }
  function chart(points) {
    const W = Math.max(280, Math.min(520, (hBody.clientWidth || 340) - 36)), H = 220, P = { l: 10, r: 12, t: 26, b: 30 };
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    let lo = Math.min(...points.map((p) => p.p)), hi = Math.max(...points.map((p) => p.p));
    if (hi === lo) { hi += 1; lo -= 1; }
    const X = (t) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
    const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "hist-chart", role: "img", "aria-label": "منحنى تغيّر السعر" });
    let d = `M${X(points[0].t)} ${Y(points[0].p)}`;
    for (let i = 1; i < points.length; i++) d += ` H${X(points[i].t)} V${Y(points[i].p)}`;
    svg.appendChild(svgEl("path", { d: `${d} V${H - P.b} H${X(points[0].t)} Z`, class: "hc-area" }));
    svg.appendChild(svgEl("path", { d, class: "hc-line" }));
    const lbl = (txt, x, y, anchor) => { const t = svgEl("text", { x, y, class: "hc-t", "text-anchor": anchor }); t.textContent = txt; svg.appendChild(t); };
    lbl(fmt(Math.max(...points.map((p) => p.p))), P.l, 14, "start");
    lbl(fmt(Math.min(...points.map((p) => p.p))), P.l, H - P.b - 7, "start");
    lbl(dlabel(t0), P.l, H - 9, "start");
    lbl(dlabel(t1), W - P.r, H - 9, "end");
    const dot = svgEl("circle", { r: 5, class: "hc-dot", cx: X(points[points.length - 1].t), cy: Y(points[points.length - 1].p) });
    svg.appendChild(dot);
    const tip = el("div", "hist-tip"); tip.hidden = true;
    const wrap = el("div", "hist-wrap"); wrap.append(svg, tip);
    const pick = (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      let best = 0;
      points.forEach((p, i) => { if (Math.abs(X(p.t) - px) < Math.abs(X(points[best].t) - px)) best = i; });
      const p = points[best];
      dot.setAttribute("cx", X(p.t)); dot.setAttribute("cy", Y(p.p));
      tip.hidden = false; tip.textContent = fmt(p.p) + " جنيه · " + dlabel(p.t);
      tip.style.left = Math.min(Math.max((X(p.t) / W) * 100, 18), 82) + "%";
    };
    svg.addEventListener("pointermove", pick);
    svg.addEventListener("pointerdown", pick);
    svg.addEventListener("pointerleave", () => { tip.hidden = true; const l = points[points.length - 1]; dot.setAttribute("cx", X(l.t)); dot.setAttribute("cy", Y(l.p)); });
    return wrap;
  }
  function statBox(label, value, cls) {
    const b = el("div", "hist-stat" + (cls ? " " + cls : ""));
    b.append(el("span", "", label), el("b", "", value));
    return b;
  }
  function paintHist(x, r) {
    hBody.replaceChildren();
    const pts = r.points || [], s = r.stats;
    if (pts.length < 2 || !s) {
      hBody.append(el("p", "hist-empty", "لسه مفيش تغيّر في سعر الموبايل ده من وقت ما بدأنا نتابعه (" + fmt(x.price) + " جنيه). أول ما يتغيّر هتلاقي المنحنى هنا."));
      return;
    }
    const grid = el("div", "hist-stats");
    const chg = s.change === 0 ? "ثابت" : (s.change < 0 ? "↓ " : "↑ ") + fmt(Math.abs(s.change)) + " (" + Math.abs(s.pct) + "%)";
    grid.append(statBox("السعر الحالي", fmt(s.last)), statBox("أقل سعر", fmt(s.min), "good"), statBox("أعلى سعر", fmt(s.max)), statBox("التغيّر الكلي", chg, s.change < 0 ? "good" : s.change > 0 ? "bad" : ""));
    hBody.append(grid, chart(pts));
    const cur = s.last;
    const nearMin = cur <= s.min * 1.02 && s.max > s.min;
    if (nearMin) hBody.append(el("p", "hist-note good", "السعر الحالي قريب جدًا من أقل سعر اتسجّل للموبايل ده."));
    else if (cur >= s.max * 0.98 && s.max > s.min) hBody.append(el("p", "hist-note bad", "السعر الحالي قريب من أعلى سعر اتسجّل، ممكن تستنى أو تفعّل «نبّهني»."));
    const list = el("ul", "hist-list");
    pts.slice(-6).reverse().forEach((p, i, a) => {
      const prev = pts[pts.length - 1 - i - 1];
      const li = el("li");
      li.append(el("span", "", dlabel(p.t)), el("b", "", fmt(p.p) + " جنيه"));
      if (prev) { const dd = p.p - prev.p; li.append(el("i", dd < 0 ? "dn" : "up", (dd < 0 ? "↓ " : "↑ ") + fmt(Math.abs(dd)))); }
      list.appendChild(li);
    });
    hBody.appendChild(list);
  }
  function openHistory(x) {
    if (!hDlg) buildHist();
    hSub.textContent = x.brand + " · " + x.name;
    hBody.replaceChildren(el("p", "hist-empty", "بنجيب تاريخ السعر…"));
    openDlg(hDlg);
    const k = pkey(x);
    const done = (r) => { if (hSub.textContent === x.brand + " · " + x.name) paintHist(x, r); };
    if (hCache.has(k)) return done(hCache.get(k));
    fetch("/api/history?k=" + encodeURIComponent(k), { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("x"))))
      .then((r) => { hCache.set(k, r); done(r); })
      .catch(() => { hBody.replaceChildren(el("p", "hist-empty", "ما قدرناش نجيب تاريخ السعر دلوقتي، جرّب تاني بعد شوية.")); });
  }
  function priceBtn(x) {
    const b = actBtn("hist", ICON_CHART, "السعر");
    b.title = "شوف تاريخ سعر الموبايل ده";
    b.addEventListener("click", () => openHistory(x));
    return b;
  }

  /* =================== 2) مساعد الاختيار =================== */
  const USES = [
    { id: "gaming", t: "ألعاب", d: "أقوى معالج ورام" },
    { id: "camera", t: "تصوير", d: "أعلى كاميرا" },
    { id: "battery", t: "بطارية", d: "أطول عمر للبطارية" },
    { id: "general", t: "استخدام عادي", d: "توازن في كل حاجة" },
    { id: "value", t: "أحسن قيمة", d: "أكتر مواصفات لكل جنيه" },
  ];
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const cpuOf = (x) => (Number.isFinite(x.cpuScore) ? x.cpuScore / 100 : 0.35);
  function fit(x, use) {
    const ram = clamp01(Math.min(x.ram, 16) / 16), sto = clamp01(Math.sqrt(Math.min(x.storage, 512) / 512));
    switch (use) {
      case "gaming": return 0.58 * cpuOf(x) + 0.24 * ram + 0.1 * sto + 0.08 * (x.g5 ? 1 : 0);
      case "camera": return 0.68 * (Number.isFinite(x.camera) ? camScore(x.camera) : 0.2) + 0.2 * cpuOf(x) + 0.12 * sto;
      case "battery": return 0.7 * clamp01(((Number.isFinite(x.battery) ? x.battery : 3000) - 3000) / 4000) + 0.15 * ram + 0.15 * cpuOf(x);
      case "value": return (score(x) / 100) * (1 + 0.6 * clamp01(1 - x.price / 60000));
      default: return score(x) / 100;
    }
  }
  function reasons(x, use, budget) {
    const r = [];
    if (use === "gaming" || use === "general") { if (x.cpu) r.push(x.cpu + (Number.isFinite(x.cpuScore) ? " (" + Math.round(x.cpuScore) + "/100)" : "")); r.push("رام " + x.ram + " جيجا"); }
    if (use === "camera") { if (Number.isFinite(x.camera)) r.push("كاميرا " + fmt(x.camera) + " ميجابكسل"); if (x.cpu) r.push(x.cpu); }
    if (use === "battery") { r.push(Number.isFinite(x.battery) ? "بطارية " + fmt(x.battery) + " مللي أمبير" : "سعة البطارية مش متسجّلة"); r.push("رام " + x.ram + " جيجا"); }
    if (use === "value") { r.push("تقييم " + Math.round(score(x)) + "/100"); r.push("رام " + x.ram + " / تخزين " + x.storage); }
    if (x.g5 && r.length < 3) r.push("يدعم 5G");
    if (budget - x.price >= 300) r.push("أقل من ميزانيتك بـ " + fmt(budget - x.price) + " جنيه");
    return r.slice(0, 3);
  }
  let pDlg, pBody, st = { budget: "", use: "gaming", g5: false, nocn: true };
  function saveSt() { try { store.set("mf-picker", st); } catch (e) { /* التخزين مش متاح */ } }
  function buildPicker() {
    try { const o = store.get("mf-picker", null); if (o && typeof o === "object") st = { ...st, ...o }; } catch (e) { /* تجاهل */ }
    pDlg = makeDialog("in-dlg pick-dlg", "pickTitle");
    pBody = el("div", "pick-body");
    pDlg.append(head("pickTitle", "ساعدني أختار", "قولّي ميزانيتك وهتستخدمه في إيه", () => closeDlg(pDlg)).h, pBody);
    paintForm();
  }
  function advisorLink() { // رابط للمستشار الكامل (أسئلة أكتر وتحليل أدق) تحت نموذج «ساعدني أختار» السريع
    const a = el("a", "pick-adv", "عايز تحليل أدق؟ جرّب المستشار الذكي الكامل ←"); a.href = "/advisor"; return a;
  }
  function chip(label, on, fn) {
    const b = el("button", "pick-chip" + (on ? " on" : ""), label); b.type = "button"; b.setAttribute("aria-pressed", String(!!on));
    b.addEventListener("click", fn); return b;
  }
  function paintForm() {
    pBody.replaceChildren();
    const f = el("form", "pick-form"); f.noValidate = true;
    const l1 = el("label", "", "ميزانيتك بالجنيه"); l1.htmlFor = "pickBudget";
    const inp = el("input"); inp.id = "pickBudget"; inp.type = "number"; inp.inputMode = "numeric"; inp.min = "1000"; inp.max = "500000"; inp.placeholder = "مثال: 15000"; inp.value = st.budget || "";
    const quick = el("div", "pick-quick");
    [8000, 12000, 20000, 30000].forEach((v) => quick.appendChild(chip(fmt(v), Number(inp.value) === v, () => { inp.value = v; [...quick.children].forEach((c) => c.classList.toggle("on", c.textContent === fmt(v))); })));
    const l2 = el("div", "pick-lbl", "هتستخدمه في إيه؟");
    const uses = el("div", "pick-uses"); uses.setAttribute("role", "radiogroup"); uses.setAttribute("aria-label", "الاستخدام");
    USES.forEach((u) => {
      const b = el("button", "pick-use" + (st.use === u.id ? " on" : "")); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(st.use === u.id));
      b.append(el("b", "", u.t), el("span", "", u.d));
      b.addEventListener("click", () => { st.use = u.id; [...uses.children].forEach((c, i) => { const on = USES[i].id === u.id; c.classList.toggle("on", on); c.setAttribute("aria-checked", String(on)); }); });
      uses.appendChild(b);
    });
    const opts = el("div", "pick-opts");
    const mk = (key, text) => { const lab = el("label", "pick-opt"); const cb = el("input"); cb.type = "checkbox"; cb.checked = !!st[key]; cb.addEventListener("change", () => { st[key] = cb.checked; }); lab.append(cb, el("span", "", text)); return lab; };
    opts.append(mk("g5", "5G بس"), mk("nocn", "من غير النسخ الصينية"));
    const err = el("p", "pick-err"); err.hidden = true; err.setAttribute("role", "alert");
    const go = el("button", "btn", "رشّحلي"); go.type = "submit";
    f.append(l1, inp, quick, l2, uses, opts, err, go);
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const b = Number(String(inp.value).replace(/[^\d.]/g, ""));
      if (!Number.isFinite(b) || b < 1000) { err.hidden = false; err.textContent = "اكتب ميزانية صحيحة (1,000 جنيه أو أكتر)."; inp.focus(); return; }
      err.hidden = true; st.budget = Math.round(b); saveSt(); paintResults();
    });
    pBody.appendChild(f);
    pBody.appendChild(advisorLink());
  }
  function paintResults() {
    pBody.replaceChildren();
    const b = st.budget, use = st.use;
    let pool = R.filter((x) => x.price <= b && (!st.g5 || x.g5) && (!st.nocn || !x.cn));
    const note = [];
    if (use === "battery") {
      const withB = pool.filter((x) => Number.isFinite(x.battery));
      if (withB.length >= 3) pool = withB; else note.push("سعة البطارية لسه مش متسجّلة لمعظم الموبايلات، فالترشيح تقريبي.");
    }
    pool.sort((p, q) => fit(q, use) - fit(p, use) || q.price - p.price);
    const top = pool.slice(0, 3);
    const label = USES.find((u) => u.id === use).t;
    pBody.appendChild(el("p", "pick-sum", top.length ? "أفضل " + top.length + " ترشيحات لـ«" + label + "» في حدود " + fmt(b) + " جنيه:" : "ما لقيناش موبايل مناسب في حدود " + fmt(b) + " جنيه بالفلاتر دي. جرّب تزوّد الميزانية أو تشيل فلتر."));
    top.forEach((x, i) => {
      const c = el("article", "pick-card" + (i === 0 ? " first" : ""));
      const top1 = el("div", "pick-top");
      top1.append(el("span", "pick-rank", String(i + 1)), el("b", "pick-name", x.brand + " " + x.name), el("span", "pick-price", fmt(x.price) + " جنيه"));
      const ul = el("ul", "pick-why"); reasons(x, use, b).forEach((t) => ul.appendChild(el("li", "", t)));
      c.append(top1, ul);
      if (x.url && /^https:\/\//.test(x.url)) { const a = el("a", "pick-src", "المصدر"); a.href = x.url; a.target = "_blank"; a.rel = "nofollow noopener noreferrer"; c.appendChild(a); }
      pBody.appendChild(c);
    });
    note.forEach((n) => pBody.appendChild(el("p", "pick-note", n)));
    const foot = el("div", "pick-foot");
    const again = el("button", "btn ghost", "عدّل اختياراتك"); again.type = "button"; again.addEventListener("click", paintForm);
    const all = el("a", "btn", "شوف كل النتائج"); all.href = "/?budget=" + b + "&sort=" + (use === "general" ? "best" : use === "battery" ? "best" : use) + (st.g5 ? "&g5=1" : "") + "#search";
    foot.append(again, all); pBody.appendChild(foot); pBody.appendChild(advisorLink());
  }
  function openPicker() { if (!pDlg) buildPicker(); else paintForm(); openDlg(pDlg); const i = document.getElementById("pickBudget"); if (i && window.matchMedia("(min-width:700px)").matches) i.focus(); }

  document.addEventListener("click", (e) => { const t = e.target.closest("[data-picker]"); if (t) { e.preventDefault(); openPicker(); } });
  window.Insights = { priceBtn, openHistory, openPicker, fit };
})();
