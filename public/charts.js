"use strict";
// رسوم بيانية خفيفة بـ SVG من غير مكتبات خارجية (الـ CSP بتمنع أي سكربت برّه الموقع).
// الألوان من CSS (admin-extra.css) عشان تتبع الثيم. كل رسم ليه جدول بديل (accessibility) وتلميح عند التمرير أو اللمس.
window.Charts = (function () {
  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) e.setAttribute(k, v);
    kids.forEach((c) => c && e.append(c));
    return e;
  };
  const H = () => window.H;
  const fmtN = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 });
  const nice = (max) => { if (max <= 5) return Math.max(1, Math.ceil(max)); const p = Math.pow(10, Math.floor(Math.log10(max))); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };

  // نمو: { pct, dir } → نص ولون
  function growth(g) {
    if (!g) return { text: "", cls: "" };
    if (g.dir === "up") return { text: `▲ +${fmtN(g.pct)}%`, cls: "up" };
    if (g.dir === "down") return { text: `▼ ${fmtN(g.pct)}%`, cls: "down" };
    if (g.dir === "flat") return { text: "≈ ثابت", cls: "flat" };
    if (g.dir === "new") return { text: "جديد", cls: "up" };
    return { text: "بيانات قليلة", cls: "na" };
  }

  // رسم خطي: opts = { labels:[], series:[{key,name,cls,values:[],dashed}], height, fmtY }
  function line(box, opts) {
    const { h, clear } = H();
    clear(box);
    const W = 640, Hh = opts.height || 230, P = { l: 44, r: 12, t: 12, b: 28 };
    const n = opts.labels.length;
    if (!n || !opts.series.length) { box.append(h("p", { class: "ch-empty", text: "مفيش بيانات للفترة دي." })); return; }
    const on = new Set(opts.series.map((s) => s.key));
    const wrap = h("div", { class: "ch-wrap" });
    const legend = h("div", { class: "ch-legend", role: "group", "aria-label": "إظهار وإخفاء السلاسل" });
    const tip = h("div", { class: "ch-tip", role: "status", hidden: true });
    const host = h("div", { class: "ch-host" });
    const draw = () => {
      clear(host);
      const act = opts.series.filter((s) => on.has(s.key));
      const max = nice(Math.max(1, ...act.flatMap((s) => s.values.map((v) => v || 0))));
      const x = (i) => P.l + (n === 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (n - 1));
      const y = (v) => P.t + (Hh - P.t - P.b) * (1 - v / max);
      const g = svg("svg", { viewBox: `0 0 ${W} ${Hh}`, class: "ch-svg", role: "img", "aria-label": opts.title || "رسم بياني" });
      for (let t = 0; t <= 4; t++) {
        const v = (max * t) / 4;
        g.append(svg("line", { x1: P.l, x2: W - P.r, y1: y(v), y2: y(v), class: "ch-grid" }), (() => { const tx = svg("text", { x: P.l - 6, y: y(v) + 4, class: "ch-ax", "text-anchor": "end" }); tx.textContent = (opts.fmtY || fmtN)(v); return tx; })());
      }
      const step = Math.ceil(n / 7);
      opts.labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) { const tx = svg("text", { x: x(i), y: Hh - 8, class: "ch-ax", "text-anchor": "middle" }); tx.textContent = l; g.append(tx); } });
      act.forEach((s) => {
        const pts = s.values.map((v, i) => `${x(i)},${y(v || 0)}`).join(" ");
        g.append(svg("polyline", { points: pts, class: `ch-line ${s.cls || ""}${s.dashed ? " dashed" : ""}`, fill: "none" }));
        if (n <= 31) s.values.forEach((v, i) => g.append(svg("circle", { cx: x(i), cy: y(v || 0), r: 2.6, class: `ch-dot ${s.cls || ""}` })));
      });
      const guide = svg("line", { y1: P.t, y2: Hh - P.b, class: "ch-guide", visibility: "hidden" });
      const hit = svg("rect", { x: P.l, y: P.t, width: W - P.l - P.r, height: Hh - P.t - P.b, class: "ch-hit", fill: "transparent" });
      const move = (ev) => {
        const r = g.getBoundingClientRect();
        const px = ((ev.clientX - r.left) / r.width) * W;
        const i = Math.min(n - 1, Math.max(0, Math.round(((px - P.l) / (W - P.l - P.r)) * (n - 1))));
        guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("visibility", "visible");
        clear(tip).append(h("b", { text: opts.labels[i] }), act.map((s) => h("div", { class: "ch-tr" }, h("i", { class: `ch-sw ${s.cls || ""}` }), `${s.name}: `, h("b", { text: (opts.fmtY || fmtN)(s.values[i] || 0) }))));
        tip.hidden = false;
        const left = Math.min(r.width - 150, Math.max(0, (x(i) / W) * r.width - 70));
        tip.style.setProperty("left", left + "px"); tip.style.setProperty("top", "4px");
      };
      hit.addEventListener("pointermove", move); hit.addEventListener("pointerdown", move);
      hit.addEventListener("pointerleave", () => { guide.setAttribute("visibility", "hidden"); tip.hidden = true; });
      g.append(guide, hit);
      host.append(g);
    };
    opts.series.forEach((s) => legend.append(h("button", { class: "ch-lg", type: "button", "aria-pressed": "true", onclick: (e) => { on.has(s.key) ? on.delete(s.key) : on.add(s.key); e.currentTarget.setAttribute("aria-pressed", String(on.has(s.key))); draw(); } }, h("i", { class: `ch-sw ${s.cls || ""}${s.dashed ? " dashed" : ""}` }), s.name)));
    draw();
    // جدول بديل لقارئات الشاشة ولمن يحب الأرقام
    const tbl = h("details", { class: "ch-tbl" }, h("summary", { text: "عرض الأرقام" }), h("div", { class: "ch-tw" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { text: "اليوم" }), opts.series.map((s) => h("th", { text: s.name })))),
      h("tbody", null, opts.labels.map((l, i) => h("tr", null, h("td", { text: l }), opts.series.map((s) => h("td", { text: (opts.fmtY || fmtN)(s.values[i] || 0) }))))))));
    wrap.append(legend, h("div", { class: "ch-rel" }, host, tip), tbl);
    box.append(wrap);
  }

  // أعمدة أفقية: opts = { items:[{label,value,prev,sub,flag}], fmt, prevLabel, curLabel }
  function bars(box, opts) {
    const { h, clear } = H();
    clear(box);
    const items = opts.items || [];
    if (!items.length) { box.append(h("p", { class: "ch-empty", text: "مفيش بيانات." })); return; }
    const max = Math.max(1, ...items.map((i) => Math.max(i.value || 0, i.prev || 0)));
    const f = opts.fmt || fmtN;
    const hasPrev = items.some((i) => i.prev !== undefined);
    box.append(h("div", { class: "ch-bars", role: "list" },
      hasPrev ? h("div", { class: "ch-legend2" }, h("i", { class: "ch-sw s0" }), opts.curLabel || "الفترة الحالية", h("i", { class: "ch-sw s1" }), opts.prevLabel || "الفترة السابقة") : null,
      items.map((i) => h("div", { class: "ch-row" + (i.flag ? " flag" : ""), role: "listitem", title: `${i.label}: ${f(i.value)}${i.prev !== undefined ? ` (قبلها ${f(i.prev)})` : ""}` },
        h("span", { class: "ch-lb" }, i.label, i.sub ? h("small", { text: i.sub }) : null),
        h("span", { class: "ch-bw" }, h("i", { class: "ch-b s0", style: { width: ((i.value || 0) / max) * 100 + "%" } }), i.prev !== undefined ? h("i", { class: "ch-b s1", style: { width: ((i.prev || 0) / max) * 100 + "%" } }) : null),
        h("span", { class: "ch-vl", text: f(i.value) })))));
  }

  return { line, bars, growth, fmtN };
})();
