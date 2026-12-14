"use strict";
// أداة صغيرة لبناء عناصر DOM بأمان (كل النصوص textContent، والأنماط عبر CSSOM لأن الـ CSP بتمنع سمة style النصية).
// بتتشارك بين المستشار ومجتمع التجارب ولوحات المدير الجديدة.
(function () {
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "value") e.value = v;
      else if (k === "style") for (const [n, x] of Object.entries(v)) e.style.setProperty(n, x);
      else if (k === "checked" || k === "disabled" || k === "selected") e[k] = !!v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const stars = (v) => { const r = Math.round(Number(v) || 0); return "★".repeat(r) + "☆".repeat(5 - r); };
  function ago(iso, now = Date.now()) {
    const d = Math.floor((now - new Date(iso).getTime()) / 864e5);
    if (!(d >= 0)) return "";
    if (d < 1) return "النهارده"; if (d < 2) return "امبارح"; if (d < 30) return `من ${d} يوم`;
    if (d < 365) return `من ${Math.floor(d / 30)} شهر`; return `من ${Math.floor(d / 365)} سنة`;
  }
  window.H = { h, clear, fmt, stars, ago };
})();
