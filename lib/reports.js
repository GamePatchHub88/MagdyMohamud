"use strict";
// بلاغات الزوار عن بيانات موبايل غلط (سعر، مواصفات، رابط، مش متوفر).
// التحقق هنا من غير اعتماد على قاعدة البيانات عشان يتختبر لوحده.

const REASONS = {
  price: "السعر غلط",
  specs: "المواصفات غلط",
  link: "الرابط مش شغال",
  gone: "الموبايل مش متوفر",
  other: "حاجة تانية",
};

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d)).replace(/[٬,\s]/g, "");
const clean = (v, n) =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// بترجّع { spam: true } لو الـ honeypot اتملّا، أو { error }، أو { doc }
function validateReport(body) {
  body = body || {};
  if (clean(body.website, 50)) return { spam: true }; // حقل مخفي: البشر مش بيملوه
  const key = clean(body.key, 300).toLowerCase();
  if (key.length < 5 || (key.match(/\|/g) || []).length < 3) return { error: "بيانات الموبايل غير صالحة" };
  const reason = String(body.reason ?? "");
  if (!Object.prototype.hasOwnProperty.call(REASONS, reason)) return { error: "اختار سبب البلاغ" };
  if (String(body.note ?? "").trim().length > 300) return { error: "الملاحظة أطول من 300 حرف" };
  const note = clean(body.note, 300);
  if (reason === "other" && note.length < 3) return { error: "اكتب ملاحظة قصيرة توضّح المشكلة" };

  let suggestedPrice = null;
  if (reason === "price" && String(body.suggestedPrice ?? "").trim() !== "") {
    const n = Math.round(Number(latin(body.suggestedPrice)));
    if (!Number.isFinite(n) || n < 500 || n > 1000000) return { error: "السعر الصحيح لازم يكون بين 500 و1,000,000" };
    suggestedPrice = n;
  }
  return { doc: { key, reason, note, suggestedPrice } };
}

// حد بسيط للبلاغات من نفس العنوان: n في الساعة. الحالة في الذاكرة (بتتصفّر مع إعادة تشغيل السيرفر).
function createLimiter(max = 5, windowMs = 3600 * 1000, cap = 5000) {
  const m = new Map();
  return function allow(id, now = Date.now()) {
    const e = m.get(id);
    if (!e || e.reset <= now) {
      if (m.size >= cap) for (const [k, v] of m) if (v.reset <= now) m.delete(k);
      if (m.size >= cap) m.clear();
      m.set(id, { n: 1, reset: now + windowMs });
      return true;
    }
    if (e.n >= max) return false;
    e.n++;
    return true;
  };
}

module.exports = { REASONS, validateReport, createLimiter };
