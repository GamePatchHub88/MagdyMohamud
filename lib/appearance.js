"use strict";
// مظهر الموقع اللي بيتعدّل من لوحة المدير: رسالة التنبيه فوق البحث + اللون الرئيسي.
const { esc } = require("./seo");

const DEFAULTS = {
  noteOn: true,
  noteTitle: "دقة المقارنة تتجاوز 90%، أما الأسعار فتقريبية.",
  noteText: "أسعار السوق بتتغير باستمرار ومن محل للتاني، فصعب تكون دقيقة تمامًا. راجع رابط المصدر وتأكد من السعر قبل الشراء.",
  color: "#ee2024",
};
const HEX = /^#[0-9a-f]{6}$/i;
const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

function fromDoc(d) {
  return {
    noteOn: typeof d?.noteOn === "boolean" ? d.noteOn : DEFAULTS.noteOn,
    noteTitle: typeof d?.noteTitle === "string" ? d.noteTitle : DEFAULTS.noteTitle,
    noteText: typeof d?.noteText === "string" ? d.noteText : DEFAULTS.noteText,
    color: HEX.test(d?.color || "") ? d.color.toLowerCase() : DEFAULTS.color,
  };
}

function validate(body) {
  const v = { noteOn: !!body?.noteOn, noteTitle: clean(body?.noteTitle), noteText: clean(body?.noteText), color: clean(body?.color).toLowerCase() };
  if (v.noteTitle.length > 120) return { error: "عنوان الرسالة أطول من 120 حرف" };
  if (v.noteText.length > 400) return { error: "نص الرسالة أطول من 400 حرف" };
  if (!HEX.test(v.color)) return { error: "اللون لازم يكون بالشكل #rrggbb" };
  return { value: v };
}

function noteHtml(a) {
  if (!a.noteOn || !(a.noteTitle || a.noteText)) return "";
  return '<div class="price-note" role="note">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>' +
    "<p>" + (a.noteTitle ? "<strong>" + esc(a.noteTitle) + "</strong>" : "") + esc(a.noteText) + "</p></div>";
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const lum = (c) => c.map((n) => (n /= 255) <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  .reduce((s, n, i) => s + n * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// يفتّح أو يغمّق اللون لحد ما يبقى النص مقروء على الخلفية
function readable(c, bg, toward) {
  let out = c;
  for (let t = 0.1; ratio(out, bg) < 4.5 && t <= 1; t += 0.1) out = mix(c, toward, t);
  return out;
}

// اللون الأحمر الافتراضي = ملف فاضي، فالموقع يفضل زي ما هو بالظبط
function brandCss(color) {
  if (!HEX.test(color) || color.toLowerCase() === DEFAULTS.color) return "";
  const c = rgb(color), white = [255, 255, 255], black = [0, 0, 0], dark = [18, 18, 24];
  const a = (x) => "rgba(" + c.join(",") + "," + x + ")";
  const on = ratio(c, white) >= 3.5 ? "#ffffff" : "#000000";
  const vars = (text, hover, soft, ring, glow) =>
    `--accent:${color};--accent-hover:${hex(hover)};--accent-t:${hex(text)};--accent-soft:${a(soft)};--on-accent:${on};--ring:${a(ring)};--glow:${a(glow)};` +
    `--grad:linear-gradient(135deg,${color} 0%,${hex(mix(c, white, 0.15))} 52%,${hex(mix(c, white, 0.3))} 100%);`;
  return `:root{${vars(readable(c, dark, white), mix(c, white, 0.15), 0.14, 0.38, 0.5)}}
:root[data-theme="light"]{${vars(readable(c, white, black), mix(c, black, 0.15), 0.09, 0.28, 0.32)}}
.aurora i:nth-child(1){background:${color}}
.nebula{background:radial-gradient(ellipse 60% 50% at 85% 8%,${a(0.16)},transparent),radial-gradient(ellipse 50% 45% at 8% 70%,rgba(110,80,255,.14),transparent),radial-gradient(ellipse 40% 40% at 60% 100%,rgba(0,150,255,.09),transparent)}
:root[data-theme="light"] body{background:radial-gradient(900px 520px at 92% -4%,${a(0.075)},transparent 62%),radial-gradient(800px 520px at 2% 38%,rgba(110,80,255,.075),transparent 62%),var(--bg)}
:root[data-theme="light"] .win{box-shadow:0 30px 60px -24px rgba(30,40,90,.28),0 0 0 6px ${a(0.05)}}
.lb-btn:hover,.screen-zoom:hover{background:${a(0.8)}}
`;
}

module.exports = { DEFAULTS, fromDoc, validate, noteHtml, brandCss };
