"use strict";
// وضع الصيانة: إيقاف الموقع للزوار وعرض رسالة بيكتبها المدير من اللوحة.
// الملف ده من غير اعتماد على express أو MongoDB عشان يتختبر لوحده (test/maintenance.test.js).

const DEFAULT_TITLE = "الموقع متوقف مؤقتًا للصيانة";
const DEFAULT_MESSAGE = "بنجري شوية تحديثات على الموقع عشان نخدمك أحسن. هنرجع في أقرب وقت، شكرًا لصبرك.";
const LIMITS = { title: 80, message: 500 };
const MAX_AHEAD_MS = 365 * 24 * 3600 * 1000;

const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// تنضيف النص: بيشيل رموز التحكم، ولو فيه أكتر من سطر بيحافظ عليهم (حتى سطرين فاضيين)
function cleanText(v, max, multiline) {
  let s = String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, "");
  s = multiline ? s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ");
  return s.trim().slice(0, max);
}

const parseDate = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

// التحقق من إعدادات الصيانة اللي جاية من اللوحة. بترجّع { doc } أو { error }
function normalizeSettings(body, now = new Date()) {
  body = body || {};
  const on = body.on === true || body.on === "true" || body.on === 1;
  const title = cleanText(body.title, LIMITS.title, false);
  const message = cleanText(body.message, LIMITS.message, true);
  if (String(body.title ?? "").trim().length > LIMITS.title) return { error: `العنوان أطول من ${LIMITS.title} حرف` };
  if (String(body.message ?? "").trim().length > LIMITS.message) return { error: `الرسالة أطول من ${LIMITS.message} حرف` };

  const returnAt = parseDate(body.returnAt);
  if (returnAt === undefined) return { error: "موعد العودة غير صالح" };
  if (returnAt && returnAt.getTime() - now.getTime() > MAX_AHEAD_MS) return { error: "موعد العودة بعيد جدًا (أقصى حد سنة)" };
  if (on && returnAt && returnAt.getTime() <= now.getTime()) return { error: "موعد العودة لازم يكون في المستقبل" };

  const autoEnd = !!returnAt && (body.autoEnd === true || body.autoEnd === "true" || body.autoEnd === 1);
  return { doc: { on, title, message, returnAt, autoEnd } };
}

// الصيانة شغّالة فعلًا؟ (لو اتحدد إنهاء تلقائي وموعد العودة عدّى، تبقى انتهت)
function isActive(doc, now = new Date()) {
  if (!doc || !doc.on) return false;
  if (doc.autoEnd && doc.returnAt && new Date(doc.returnAt).getTime() <= now.getTime()) return false;
  return true;
}

function publicView(doc, now = new Date()) {
  const ra = doc && doc.returnAt ? new Date(doc.returnAt) : null;
  return {
    on: true,
    title: (doc && doc.title) || DEFAULT_TITLE,
    message: (doc && doc.message) || DEFAULT_MESSAGE,
    returnAt: ra && !Number.isNaN(ra.getTime()) && ra.getTime() > now.getTime() ? ra.toISOString() : null,
  };
}

// Retry-After بالثواني: لحد موعد العودة لو معروف، وإلا نص ساعة
function retryAfter(doc, now = new Date()) {
  const ra = doc && doc.returnAt ? new Date(doc.returnAt).getTime() : NaN;
  if (Number.isFinite(ra) && ra > now.getTime()) return Math.min(86400, Math.max(60, Math.round((ra - now.getTime()) / 1000)));
  return 1800;
}

// المسارات اللي بتفضل شغّالة وقت الصيانة: لوحة المدير وواجهتها، حالة الصيانة، robots، وملفات الواجهة الثابتة
function isExempt(p) {
  p = String(p || "");
  if (/^\/(admin(\.html)?|api\/admin|api\/maintenance|robots\.txt)(\/|$)/.test(p)) return true;
  return /^\/[^/]+\.(css|js|png|jpe?g|webp|svg|ico|woff2?|json|webmanifest)$/i.test(p);
}

const ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M14.7 6.3a4 4 0 00-5.4 5.1L3.5 17.2a2 2 0 002.8 2.8l5.8-5.8a4 4 0 005.1-5.4l-2.5 2.5-2.2-.5-.5-2.2 2.7-2.5z"/></svg>';

// صفحة الصيانة (HTML كامل). الـ CSP بتاع الموقع بيمنع أي سكربت أو ستايل داخل الصفحة، فكل حاجة في ملفات خارجية.
function maintenancePage(view, opts = {}) {
  const preview = !!opts.preview;
  const title = esc(view.title || DEFAULT_TITLE);
  const msg = esc(view.message || DEFAULT_MESSAGE).replace(/\n/g, "<br>");
  const ret = view.returnAt ? esc(view.returnAt) : "";
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#d91427">
<meta name="color-scheme" content="light dark">
<title>${title} | أفضل موبايل بسعرك</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Readex+Pro:wght@500;700&display=swap">
<link rel="stylesheet" href="/style.css?v=6">
<link rel="stylesheet" href="/maintenance.css?v=1">
<script src="/theme.js"></script>
</head>
<body class="mt-body">
${preview ? '<div class="mt-preview" role="note">معاينة: كده هتظهر الصفحة للزوار</div>' : ""}
<main class="mt-wrap" id="mtWrap" data-return="${ret}" data-preview="${preview ? "1" : "0"}">
  <section class="mt-card" aria-live="polite">
    <div class="mt-ico">${ICON}</div>
    <h1 class="mt-title">${title}</h1>
    <p class="mt-msg">${msg}</p>
    <div class="mt-count" id="mtCount" hidden>
      <div><b id="mtD">00</b><small>يوم</small></div>
      <div><b id="mtH">00</b><small>ساعة</small></div>
      <div><b id="mtM">00</b><small>دقيقة</small></div>
      <div><b id="mtS">00</b><small>ثانية</small></div>
    </div>
    <p class="mt-when" id="mtWhen" hidden></p>
    <p class="mt-note" id="mtNote">${preview ? "" : "الصفحة بتتحدّث لوحدها أول ما الموقع يرجع."}</p>
    ${preview ? "" : '<button class="btn ghost" id="mtRetry" type="button">جرّب تاني</button>'}
  </section>
  <p class="mt-brand">أفضل موبايل بسعرك</p>
</main>
<script src="/maintenance.js?v=1"></script>
</body>
</html>`;
}

// معاينة من اللوحة: بتاخد القيم من الـ query حتى لو لسه ما اتحفظتش
function previewView(q, now = new Date()) {
  q = q || {};
  const ra = parseDate(q.returnAt);
  return {
    title: cleanText(q.title, LIMITS.title, false) || DEFAULT_TITLE,
    message: cleanText(q.message, LIMITS.message, true) || DEFAULT_MESSAGE,
    returnAt: ra && ra.getTime() > now.getTime() && ra.getTime() - now.getTime() <= MAX_AHEAD_MS ? ra.toISOString() : null,
  };
}

// البوّابة (middleware): بتوقف الزوار وتسيب المدير المسجّل دخول يشوف الموقع عادي
function createGate({ getDoc, isAdmin, onExpire, now = () => new Date() }) {
  return async function maintenanceGate(req, res, next) {
    try {
      if (isExempt(req.path)) return next();
      let doc;
      try { doc = await getDoc(); } catch { return next(); } // لو القاعدة وقعت، مش هنزوّد المشكلة
      if (!doc || !doc.on) return next();
      const t = now();
      if (!isActive(doc, t)) { if (onExpire) onExpire(doc); return next(); }
      if (await isAdmin(req)) { res.setHeader("X-Maintenance", "admin-bypass"); return next(); }
      const v = publicView(doc, t);
      res.setHeader("Retry-After", String(retryAfter(doc, t)));
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      if (req.path.startsWith("/api/")) return res.status(503).json({ maintenance: true, title: v.title, message: v.message, returnAt: v.returnAt });
      return res.status(503).type("html").send(maintenancePage(v));
    } catch {
      return next();
    }
  };
}

module.exports = {
  DEFAULT_TITLE, DEFAULT_MESSAGE, LIMITS,
  cleanText, normalizeSettings, isActive, publicView, retryAfter, isExempt, maintenancePage, previewView, createGate,
};
