"use strict";
// مجتمع تجارب أصحاب الهواتف: التحقق من المدخلات، فلتر السبام، ملخص التقييمات، وقواعد الثقة.
// دوال نقية من غير اعتماد على express أو MongoDB عشان تتختبر لوحدها (test/community.test.js).

const crypto = require("crypto");

// القوايم (الجوانب والعيوب وأسباب البلاغ) في ملف واحد مشترك مع الواجهات: public/cm-labels.js
const { ASPECTS, ISSUES, REPORT_REASONS } = require("../public/cm-labels.js");
const STATUSES = ["pending", "approved", "rejected", "hidden"];
const LIMITS = {
  nameMin: 2, nameMax: 30, titleMax: 80, textMin: 40, textMax: 2000, issuesTextMax: 400,
  replyMin: 2, replyMax: 600, minAspects: 3, daysMax: 3650, maxIssues: 6, noteMax: 300,
  minFillMs: 6000, maxFillMs: 24 * 3600 * 1000,
  recentDays: 90, oldDays: 365, autoHideReports: 4,
};

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// رموز التحكم + اتجاه النص المخفي (bidi) + المسافات الصفرية: بتتشال من أي نص
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const cleanLine = (v, n) => String(v ?? "").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim().slice(0, n);
// نص طويل: بنحافظ على الأسطر الجديدة (حد أقصى سطر فاضي واحد بين الفقرات)
function cleanText(v, n) {
  return String(v ?? "")
    .replace(/\r\n?/g, "\n").replace(INVISIBLE, (c) => (c === "\t" ? " " : ""))
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
}
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s) => String(s).replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

// سبب رفض النص كسبام (أو "" لو سليم): روابط، أرقام تليفون، إيميل، تكرار حروف أو كلمات، إعلانات
const AD_WORDS = /للبيع|اطلب\s*الآن|اطلب الان|خصم|عرض\s*خاص|توصيل\s*مجاني|اشتري\s*الآن|ضمان\s*سنة\s*كاملة|تواصل\s*معنا|كلمنا\s*على/;
function spamReason(text) {
  const t = String(text ?? "");
  if (/(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|app|me|io|co|eg|xyz|info|shop|store|ly|link|site|online)\b)/i.test(t)) return "ممنوع وضع روابط في التجارب";
  if (/\S+@\S+\.\S+/.test(t)) return "ممنوع وضع إيميلات";
  const digits = latin(t).replace(/(?<=\d)[\s\-.()]+(?=\d)/g, "");
  if (/\+?\d{9,}/.test(digits) || /(?:\+?20|0)1[0125]\d{8}/.test(digits)) return "ممنوع وضع أرقام تليفون";
  if (/(.)\1{7,}/u.test(t)) return "النص فيه تكرار حروف زيادة";
  const words = t.toLowerCase().split(/[\s،,.!؟?]+/).filter((w) => w.length >= 2);
  if (words.length >= 8) {
    const c = new Map();
    for (const w of words) c.set(w, (c.get(w) || 0) + 1);
    if (Math.max(...c.values()) > Math.max(5, words.length * 0.4)) return "النص فيه تكرار كلمات زيادة";
  }
  if ((t.match(new RegExp(AD_WORDS.source, "g")) || []).length >= 2) return "النص شكله إعلان";
  return "";
}

function validateName(v) {
  const s = cleanLine(v, 100);
  if (s.length < LIMITS.nameMin || s.length > LIMITS.nameMax) return { error: `الاسم من ${LIMITS.nameMin} لـ ${LIMITS.nameMax} حرف` };
  if (spamReason(s)) return { error: "الاسم مش مقبول (من غير روابط أو أرقام تليفون)" };
  return { name: s };
}

const round1 = (n) => Math.round(n * 10) / 10;
function computeOverall(ratings) {
  const v = Object.values(ratings);
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

// بيحلّل تجربة مكتوبة. بيرجّع { spam } (حقل مخفي اتملّا)، أو { error }، أو { doc }.
function validateExperience(body, now = Date.now()) {
  body = body && typeof body === "object" ? body : {};
  if (cleanLine(body.website, 50)) return { spam: true };
  const opened = Number(body.opened);
  if (!Number.isFinite(opened)) return { error: "حدّث الصفحة وجرّب تاني" };
  const took = now - opened;
  if (took < LIMITS.minFillMs) return { error: "اكتب تجربتك بتأنّي شوية وبعدين ابعتها" };
  if (took > LIMITS.maxFillMs) return { error: "الصفحة بقالها كتير مفتوحة، حدّثها وجرّب تاني" };

  const ratings = {};
  const rin = body.ratings && typeof body.ratings === "object" ? body.ratings : {};
  for (const k of Object.keys(ASPECTS)) {
    if (!has(rin, k) || rin[k] === null || rin[k] === "" || rin[k] === 0) continue;
    const n = Number(rin[k]);
    if (!Number.isInteger(n) || n < 1 || n > 5) return { error: "التقييم لازم يكون من 1 لـ 5" };
    ratings[k] = n;
  }
  if (Object.keys(ratings).length < LIMITS.minAspects) return { error: `قيّم ${LIMITS.minAspects} جوانب على الأقل (البطارية، الكاميرا، الأداء...)` };

  if (typeof body.recommend !== "boolean") return { error: "اختار: بتنصح بشراءه ولا لأ؟" };
  const usedDays = Number(body.usedDays);
  if (!Number.isInteger(usedDays) || usedDays < 1 || usedDays > LIMITS.daysMax) return { error: "اختار مدة استخدامك للموبايل" };

  if (String(body.text ?? "").length > LIMITS.textMax * 2) return { error: `التجربة أطول من ${LIMITS.textMax} حرف` };
  const text = cleanText(body.text, LIMITS.textMax * 2);
  if (text.length < LIMITS.textMin) return { error: `اكتب تجربتك بتفصيل أكتر (${LIMITS.textMin} حرف على الأقل)` };
  if (text.length > LIMITS.textMax) return { error: `التجربة أطول من ${LIMITS.textMax} حرف` };
  const title = cleanLine(body.title, LIMITS.titleMax + 1);
  if (title.length > LIMITS.titleMax) return { error: `العنوان أطول من ${LIMITS.titleMax} حرف` };
  const issuesText = cleanText(body.issuesText, LIMITS.issuesTextMax + 1);
  if (issuesText.length > LIMITS.issuesTextMax) return { error: `وصف العيوب أطول من ${LIMITS.issuesTextMax} حرف` };

  const rawIssues = Array.isArray(body.issues) ? body.issues : [];
  if (rawIssues.length > LIMITS.maxIssues * 2) return { error: "عدد العيوب كبير" };
  const issues = [...new Set(rawIssues.map(String))];
  if (issues.some((t) => !has(ISSUES, t))) return { error: "نوع عيب غير معروف" };
  if (issues.length > LIMITS.maxIssues) return { error: `اختار ${LIMITS.maxIssues} عيوب على الأكتر` };

  for (const [label, s] of [["التجربة", text], ["العنوان", title], ["وصف العيوب", issuesText]]) {
    const why = s && spamReason(s);
    if (why) return { error: `${label}: ${why}` };
  }
  return { doc: { title, text, usedDays, ratings, overall: computeOverall(ratings), recommend: body.recommend, issues, issuesText } };
}

function validateReply(body) {
  body = body && typeof body === "object" ? body : {};
  if (cleanLine(body.website, 50)) return { spam: true };
  const text = cleanText(body.text, LIMITS.replyMax + 1);
  if (text.length < LIMITS.replyMin) return { error: "اكتب ردّك الأول" };
  if (text.length > LIMITS.replyMax) return { error: `الرد أطول من ${LIMITS.replyMax} حرف` };
  const why = spamReason(text);
  if (why) return { error: why };
  return { text };
}

function validateReport(body) {
  body = body && typeof body === "object" ? body : {};
  if (cleanLine(body.website, 50)) return { spam: true };
  const type = body.type === "reply" ? "reply" : body.type === "exp" ? "exp" : "";
  if (!type) return { error: "نوع البلاغ غير صالح" };
  const reason = String(body.reason ?? "");
  if (!has(REPORT_REASONS, reason)) return { error: "اختار سبب البلاغ" };
  if (String(body.note ?? "").length > LIMITS.noteMax * 2) return { error: `الملاحظة أطول من ${LIMITS.noteMax} حرف` };
  const note = cleanLine(body.note, LIMITS.noteMax + 1);
  if (note.length > LIMITS.noteMax) return { error: `الملاحظة أطول من ${LIMITS.noteMax} حرف` };
  if (reason === "other" && note.length < 3) return { error: "اكتب ملاحظة قصيرة توضّح السبب" };
  return { type, reason, note };
}

/* ---------- كشف التكرار ---------- */
const TASHKEEL = /[\u064b-\u065f\u0670\u0640]/g;
const normText = (t) => latin(String(t ?? "")).toLowerCase().replace(TASHKEEL, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const fingerprint = (t) => crypto.createHash("sha1").update(normText(t)).digest("hex").slice(0, 24);
// تشابه بين نصين (0 لـ 1): تقاطع مجموعات كلمات متتالية (3 كلمات). بيكشف النسخ مع تغيير بسيط.
function similarity(a, b) {
  const grams = (t) => {
    const w = normText(t).split(" ").filter(Boolean);
    const s = new Set();
    if (w.length < 3) { if (w.length) s.add(w.join(" ")); return s; }
    for (let i = 0; i + 2 < w.length; i++) s.add(w[i] + " " + w[i + 1] + " " + w[i + 2]);
    return s;
  };
  const x = grams(a), y = grams(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  return inter / (x.size + y.size - inter);
}

/* ---------- حداثة التجربة ---------- */
function ageClass(at, now = Date.now()) {
  const d = (now - new Date(at).getTime()) / 864e5;
  return d <= LIMITS.recentDays ? "new" : d > LIMITS.oldDays ? "old" : "mid";
}
function usedLabel(days) {
  const d = Number(days);
  if (!Number.isFinite(d) || d < 1) return "";
  if (d < 14) return "أقل من أسبوعين";
  if (d < 60) return "حوالي " + Math.round(d / 30) + " شهر";
  if (d < 365) return Math.round(d / 30) + " شهور";
  const y = d / 365;
  return y < 1.6 ? "سنة تقريبًا" : y < 2.5 ? "سنتين تقريبًا" : "أكتر من " + Math.floor(y) + " سنين";
}

/* ---------- ملخص التقييمات لموبايل ---------- */
function summarize(items, now = Date.now()) {
  const n = items.length;
  const out = {
    n, avg: null, weightedAvg: null, dist: [0, 0, 0, 0, 0], aspects: {}, recommendPct: null,
    verified: 0, recent: { n: 0, avg: null }, issues: [], usedMedianDays: null,
  };
  if (!n) return out;
  let sum = 0, wsum = 0, wtot = 0, recs = 0, rn = 0, rs = 0;
  const as = {};
  const ic = new Map();
  const used = [];
  for (const it of items) {
    const o = Number(it.overall) || 0;
    sum += o;
    const days = Math.max(0, (now - new Date(it.at).getTime()) / 864e5);
    const w = Math.pow(0.5, days / 365); // نص الوزن كل سنة: التجارب الجديدة أهم
    wsum += o * w; wtot += w;
    out.dist[Math.min(5, Math.max(1, Math.round(o))) - 1]++;
    if (it.recommend) recs++;
    if (it.verified) out.verified++;
    if (days <= LIMITS.recentDays) { rn++; rs += o; }
    for (const [k, v] of Object.entries(it.ratings || {})) { const a = as[k] || (as[k] = { s: 0, n: 0 }); a.s += v; a.n++; }
    for (const t of new Set(it.issues || [])) ic.set(t, (ic.get(t) || 0) + 1);
    if (Number.isFinite(it.usedDays)) used.push(it.usedDays);
  }
  out.avg = round1(sum / n);
  out.weightedAvg = wtot ? round1(wsum / wtot) : null;
  out.recommendPct = Math.round((recs / n) * 100);
  out.recent = { n: rn, avg: rn ? round1(rs / rn) : null };
  for (const k of Object.keys(ASPECTS)) if (as[k]) out.aspects[k] = { avg: round1(as[k].s / as[k].n), n: as[k].n };
  out.issues = [...ic.entries()].map(([tag, count]) => ({ tag, label: ISSUES[tag] || tag, count, pct: Math.round((count / n) * 100) }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  if (used.length) { used.sort((a, b) => a - b); out.usedMedianDays = used[Math.floor(used.length / 2)]; }
  return out;
}

// الشكل المختصر اللي بيستخدمه المستشار وكروت الموقع (من غير تفاصيل)
const brief = (s) => ({
  n: s.n, avg: s.avg, rec: s.recommendPct === null ? null : s.recommendPct / 100,
  asp: Object.fromEntries(Object.entries(s.aspects).map(([k, v]) => [k, { avg: v.avg, n: v.n }])),
  issues: Object.fromEntries(s.issues.map((i) => [i.tag, i.count])),
});

/* ---------- ثقة الحسابات ---------- */
// حساب موثوق: تجربتين اتقبلوا من غير ولا رفض ومش محظور. تجاربه الجديدة بتتنشر من غير مراجعة (لو الإعداد مفعّل) لكن تتبلّغ وتتخفي عادي.
const isTrusted = (u) => !!u && u.status !== "blocked" && (u.n?.appr || 0) >= 2 && (u.n?.rej || 0) === 0 && (u.n?.rep || 0) < 2;

// إشارات الاشتباه في حساب (مش إثبات): بتساعد المدير يراجع
function suspicion(u, extra = {}) {
  const sig = [];
  const n = u.n || {};
  if ((n.rej || 0) >= 2 && (n.rej || 0) >= (n.exp || 0) * 0.5) sig.push({ id: "rejected", label: `${n.rej} تجارب مرفوضة من ${n.exp || 0}`, w: 3 });
  if ((n.rep || 0) >= 3) sig.push({ id: "reported", label: `${n.rep} بلاغات ضده`, w: 3 });
  if ((extra.sameIp || 0) >= 3) sig.push({ id: "ip", label: `${extra.sameIp} حسابات من نفس الشبكة في أسبوع`, w: 2 });
  if ((extra.burst || 0) >= 3) sig.push({ id: "burst", label: `${extra.burst} تجارب في ساعة واحدة`, w: 2 });
  if ((n.dup || 0) >= 1) sig.push({ id: "dup", label: `${n.dup} محاولة نشر نص مكرر`, w: 2 });
  if ((n.hid || 0) >= 2) sig.push({ id: "hidden", label: `${n.hid} تجارب اتخفت`, w: 2 });
  return { signals: sig, score: sig.reduce((a, s) => a + s.w, 0) };
}

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

module.exports = {
  ASPECTS, ISSUES, REPORT_REASONS, STATUSES, LIMITS,
  cleanLine, cleanText, spamReason, validateName, validateExperience, validateReply, validateReport,
  computeOverall, fingerprint, similarity, normText, ageClass, usedLabel, summarize, brief, isTrusted, suspicion, escapeRegex,
};
