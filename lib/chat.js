"use strict";
// نظام الرسائل بين الزائر والمدير: التحقق من الاسم والنص والملفات (صورة / صوت).
// الملف ده من غير اعتماد على express أو MongoDB عشان يتختبر لوحده (test/chat.test.js).

const LIMITS = {
  nameMin: 2,
  nameMax: 40,
  textMax: 1000,
  fileMax: 3 * 1024 * 1024, // 3 ميجا للصورة أو للرسالة الصوتية
  audioMaxSec: 180,
  maxMsgsPerChat: 600,
};

const CTRL = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const cleanLine = (v, n) => String(v ?? "").replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, n);

// الاسم: سطر واحد من حرفين لـ 40 حرف
function cleanName(v) {
  const s = cleanLine(v, 200);
  return s.length >= LIMITS.nameMin && s.length <= LIMITS.nameMax ? s : "";
}

// نص الرسالة: بنحافظ على الأسطر الجديدة (حد أقصى 6 أسطر متتالية) ونشيل الرموز الخفية
function cleanText(v) {
  return String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

// تحديد نوع الملف من أول بايتات فيه (مش من الامتداد ولا من اللي بيقوله المتصفح)
function sniffMedia(b) {
  if (!b || b.length < 12) return null;
  const at = (i, s) => b.subarray(i, i + s.length).toString("latin1") === s;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", mime: "image/jpeg" };
  if (b[0] === 0x89 && at(1, "PNG\r\n\x1a\n")) return { kind: "image", mime: "image/png" };
  if (at(0, "RIFF") && at(8, "WEBP")) return { kind: "image", mime: "image/webp" };
  if (at(0, "GIF87a") || at(0, "GIF89a")) return { kind: "image", mime: "image/gif" };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: "audio", mime: "audio/webm" };
  if (at(0, "OggS")) return { kind: "audio", mime: "audio/ogg" };
  if (at(4, "ftyp")) return { kind: "audio", mime: "audio/mp4" };
  if (at(0, "RIFF") && at(8, "WAVE")) return { kind: "audio", mime: "audio/wav" };
  if (at(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { kind: "audio", mime: "audio/mpeg" };
  return null;
}

// يبني مستند الرسالة أو يرجّع { error }
// file: { buffer } أو null، dur: مدة الصوت بالثواني (من الواجهة)
function buildMessage({ text, file, dur }) {
  const t = cleanText(text);
  if (t.length > LIMITS.textMax) return { error: "الرسالة أطول من " + LIMITS.textMax + " حرف" };
  if (!file) {
    if (!t) return { error: "اكتب رسالة الأول" };
    return { doc: { type: "text", text: t } };
  }
  if (file.buffer.length > LIMITS.fileMax) return { error: "الملف أكبر من 3 ميجا" };
  const m = sniffMedia(file.buffer);
  if (!m) return { error: "الملف لازم يكون صورة (JPG / PNG / WebP / GIF) أو تسجيل صوتي" };
  if (m.kind === "audio") {
    const d = Math.round(Number(dur));
    return {
      doc: { type: "audio", text: "", mime: m.mime, size: file.buffer.length, dur: Number.isFinite(d) ? Math.min(Math.max(d, 0), LIMITS.audioMaxSec) : 0 },
      bin: file.buffer,
    };
  }
  return { doc: { type: "image", text: t, mime: m.mime, size: file.buffer.length }, bin: file.buffer };
}

// معاينة آخر رسالة في قائمة المحادثات
function previewOf(doc) {
  if (doc.type === "image") return doc.text ? "📷 " + doc.text.replace(/\s+/g, " ").slice(0, 70) : "📷 صورة";
  if (doc.type === "audio") return "🎤 رسالة صوتية";
  return doc.text.replace(/\s+/g, " ").slice(0, 80);
}

// Range لملفات الصوت (Safari مش بيشغّل الصوت من غيره): { start, end } أو { bad: true } أو null (مفيش Range)
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start, end;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (!n) return { bad: true };
    start = Math.max(size - n, 0);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!(start <= end) || start >= size) return { bad: true };
  return { start, end };
}

module.exports = { LIMITS, cleanName, cleanText, sniffMedia, buildMessage, previewOf, parseRange };
