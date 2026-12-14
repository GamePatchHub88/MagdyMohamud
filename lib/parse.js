"use strict";
// قراءة ملف الأسعار (CSV أو JSON) وتحويله لصفوف موحّدة. بدون أي مكتبات خارجية.

const { prettyName } = require("./normalize");

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const toLatinDigits = (s) =>
  String(s).replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d)).replace(/٫/g, ".").replace(/٬/g, ",");

// أسماء الأعمدة المقبولة (عربي أو إنجليزي) لكل حقل
const ALIASES = {
  brand: ["brand", "الشركة", "الماركة", "company"],
  name: ["name", "model", "الموديل", "الاسم", "اسم الموبايل", "title", "product"],
  price: ["price", "new price", "new_price", "السعر", "سعر الجديد", "السعر الجديد", "egp"],
  ram: ["ram", "الرام", "الذاكرة"],
  storage: ["storage", "rom", "التخزين", "السعة"],
  cpu: ["cpu", "processor", "chipset", "soc", "المعالج", "معالج", "الشريحة"],
  camera: ["camera", "main camera", "main_camera", "camera mp", "camera_mp", "mp", "الكاميرا", "كاميرا", "الكاميرا الرئيسية", "ميجابكسل"],
  battery: ["battery", "battery mah", "battery_mah", "mah", "البطارية", "بطارية", "سعة البطارية"],
  screenSize: ["screen size", "screen_size", "screen inches", "display size", "حجم الشاشة", "مقاس الشاشة"],
  refreshRate: ["refresh rate", "refresh_rate", "refresh", "hz", "معدل التحديث", "التردد"],
  panel: ["panel", "panel type", "display type", "screen type", "نوع الشاشة", "نوع اللوحة"],
  g5: ["5g", "g5", "network"],
  cn: ["cn", "chinese", "نسخة صينية", "صيني"],
  url: ["url", "link", "الرابط", "رابط", "المصدر", "href"],
  image: ["image", "img", "image_url", "photo", "picture", "الصورة", "صورة", "رابط الصورة"],
  date: ["date", "updated", "updated_at", "التاريخ", "تاريخ التحديث", "آخر تحديث"],
};

const norm = (h) => String(h).replace(/^﻿/, "").trim().toLowerCase();

function buildHeaderMap(headers) {
  const map = {};
  headers.forEach((h, i) => {
    const n = norm(h);
    for (const [field, names] of Object.entries(ALIASES)) {
      if (map[field] === undefined && names.includes(n)) map[field] = i;
    }
  });
  return map;
}

// قارئ CSV صغير: يدعم علامات الاقتباس والفاصلة والفاصلة المنقوطة والتاب
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const delim = [",", ";", "\t"].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length
  )[0];
  const rows = [];
  let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

function parsePrice(v) {
  if (v === undefined || v === null) return NaN;
  const s = toLatinDigits(v).replace(/[^\d.,]/g, "");
  if (!s) return NaN;
  // 12,500 أو 12.500 كفاصل آلاف، و12500.50 كعشري
  const cleaned = /[.,]\d{3}(?!\d)/.test(s) ? s.replace(/[.,]/g, "") : s.replace(/,/g, "");
  return Math.round(Number(cleaned));
}

function parseGb(v) {
  if (v === undefined || v === null || v === "") return NaN;
  const s = toLatinDigits(v).toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(tb|t|gb|g|جيجا|تيرا)?/);
  if (!m) return NaN;
  const n = Number(m[1]);
  return /tb|^t$|تيرا/.test(m[2] || "") ? n * 1024 : n;
}

// الكاميرا الرئيسية بالميجابكسل: "50" أو "50MP" أو "٥٠ ميجا". لو الخلية فيها أكتر من رقم (50+8+2) ناخد الأول.
function parseMp(v) {
  if (v === undefined || v === null || v === "") return NaN;
  const m = toLatinDigits(v).match(/(\d+(?:\.\d+)?)/);
  if (!m) return NaN;
  const n = Number(m[1]);
  return n >= 2 && n <= 300 ? n : NaN;
}

function parseMah(v) {
  if (v === undefined || v === null || v === "") return NaN;
  const m = toLatinDigits(v).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!m) return NaN;
  const n = Number(m[1]);
  return n >= 1000 && n <= 20000 ? Math.round(n) : NaN;
}

// حجم الشاشة بالبوصة (3-10) ومعدل التحديث بالهرتز (30-240): اختياريين، وأي قيمة غريبة بتتجاهَل
function parseInch(v) {
  if (v === undefined || v === null || v === "") return NaN;
  const m = toLatinDigits(v).match(/(\d+(?:\.\d+)?)/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 3 && n <= 10 ? Math.round(n * 100) / 100 : NaN;
}
function parseHz(v) {
  if (v === undefined || v === null || v === "") return NaN;
  const m = toLatinDigits(v).match(/(\d+)/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 30 && n <= 240 ? n : NaN;
}

const bool = (v) => /^(1|true|yes|y|نعم|اه|أه|صح|5g)$/i.test(String(v ?? "").trim());

// لو الرام أو التخزين ناقصين، نحاول نقرأهم من الرابط: ...-ram-4-gb-64-gb-...
function fromSlug(url) {
  const m = String(url || "").match(/ram-(\d+)-gb-(\d+)-(gb|tb)/i);
  if (!m) return {};
  return { ram: Number(m[1]), storage: m[3].toLowerCase() === "tb" ? Number(m[2]) * 1024 : Number(m[2]) };
}

function brandFromUrl(url) {
  const m = String(url || "").match(/\/show\/([a-z0-9]+)-/i);
  return m ? m[1] : "";
}

function normalizeDate(v) {
  const s = toLatinDigits(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d) ? null : d.toISOString().slice(0, 10);
}

// يرجّع { rows, rejected } حيث rows صفوف سليمة و rejected أسباب الرفض
function toRows(records, defaultDate) {
  const rows = [], rejected = [];
  records.forEach((rec, idx) => {
    const line = idx + 2; // رقم السطر في الملف (بعد سطر العناوين)
    const brand = String(rec.brand ?? "").trim() || brandFromUrl(rec.url);
    const rawName = String(rec.name ?? "").trim();
    const name = prettyName(rawName);
    const price = parsePrice(rec.price);
    const slug = fromSlug(rec.url);
    const ram = Number.isFinite(parseGb(rec.ram)) ? parseGb(rec.ram) : slug.ram;
    const storage = Number.isFinite(parseGb(rec.storage)) ? parseGb(rec.storage) : slug.storage;
    const why = [];
    if (!name) why.push("الاسم ناقص");
    if (!brand) why.push("الشركة ناقصة");
    if (!Number.isFinite(price) || price < 500 || price > 1000000) why.push("السعر غير صالح");
    if (!Number.isFinite(ram) || ram <= 0 || ram > 64) why.push("الرام غير صالح");
    if (!Number.isFinite(storage) || storage <= 0 || storage > 4096) why.push("التخزين غير صالح");
    const url = String(rec.url ?? "").trim();
    if (url && !/^https:\/\//i.test(url)) why.push("الرابط لازم يبدأ بـ https://");
    if (why.length) { rejected.push({ line, name: name || "(بدون اسم)", why: why.join("، ") }); return; }
    const hay = `${name} ${url}`.toLowerCase();
    // المعالج والكاميرا اختياريين: بنخزّنهم بس لو موجودين، عشان رفع ملف من غيرهم ما يمسحش اللي اتخزّن قبل كده
    const cpu = String(rec.cpu ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const camera = parseMp(rec.camera);
    const extra = {};
    if (cpu) extra.cpu = cpu;
    if (Number.isFinite(camera)) extra.camera = camera;
    const battery = parseMah(rec.battery);
    if (Number.isFinite(battery)) extra.battery = battery;
    const screenSize = parseInch(rec.screenSize), refreshRate = parseHz(rec.refreshRate);
    const panel = String(rec.panel ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (Number.isFinite(screenSize)) extra.screenSize = screenSize;
    if (Number.isFinite(refreshRate)) extra.refreshRate = refreshRate;
    if (panel) extra.panel = panel;
    // صورة الموبايل (اختيارية): رابط https بس، وأي رابط غير صالح بيتجاهَل من غير ما يرفض الصف
    const image = String(rec.image ?? "").trim();
    if (/^https:\/\/\S+$/i.test(image) && image.length <= 500) extra.image = image;
    rows.push({
      ...extra,
      brand,
      name,
      price,
      ram,
      storage,
      g5: rec.g5 !== undefined && rec.g5 !== "" ? bool(rec.g5) : /\b5g\b/.test(hay),
      cn: rec.cn !== undefined && rec.cn !== "" ? bool(rec.cn) : /chinese|صين/.test(hay),
      url: url || null,
      priceDate: normalizeDate(rec.date) || defaultDate,
    });
  });
  return { rows, rejected };
}

function parseFile(buffer, filename, defaultDate) {
  const text = buffer.toString("utf8");
  const isJson = /\.json$/i.test(filename || "") || /^\s*[\[{]/.test(text);
  let records;
  if (isJson) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error("ملف JSON غير صالح"); }
    if (!Array.isArray(data)) data = data.phones || data.items || data.data;
    if (!Array.isArray(data)) throw new Error("ملف JSON لازم يكون مصفوفة موبايلات");
    records = data.map((o) => {
      const lower = {};
      for (const [k, v] of Object.entries(o || {})) lower[norm(k)] = v;
      const rec = {};
      for (const [field, names] of Object.entries(ALIASES)) {
        const hit = names.find((n) => lower[n] !== undefined);
        if (hit) rec[field] = lower[hit];
      }
      return rec;
    });
  } else {
    const table = parseCsv(text);
    if (table.length < 2) throw new Error("الملف فاضي أو فيه سطر العناوين بس");
    const map = buildHeaderMap(table[0]);
    const missing = ["name", "price"].filter((f) => map[f] === undefined);
    if (missing.length) {
      throw new Error("الأعمدة المطلوبة ناقصة: " + missing.join("، ") + " (لازم عمود للاسم وعمود للسعر)");
    }
    records = table.slice(1).map((r) => {
      const rec = {};
      for (const [f, i] of Object.entries(map)) rec[f] = r[i];
      return rec;
    });
  }
  if (records.length > 5000) throw new Error("الملف كبير أوي (أكتر من 5000 صف)");
  return toRows(records, defaultDate);
}

module.exports = { parseFile, parsePrice, parseGb, parseMp, parseInch, parseHz, parseCsv, toRows };
