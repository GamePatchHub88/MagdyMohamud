"use strict";
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { MongoClient, ObjectId } = require("mongodb");
const { parseFile } = require("./lib/parse");

const {
  MONGODB_URI,
  MONGODB_DB = "mobile_finder",
  ADMIN_PASSWORD,
  SESSION_SECRET,
  PORT = 3000,
  NODE_ENV,
} = process.env;

if (!MONGODB_URI || !ADMIN_PASSWORD || !SESSION_SECRET) {
  console.error("لازم تضبط MONGODB_URI و ADMIN_PASSWORD و SESSION_SECRET (شوف .env.example)");
  process.exit(1);
}
if (ADMIN_PASSWORD.length < 8 || SESSION_SECRET.length < 16) {
  console.error("ADMIN_PASSWORD لازم 8 حروف على الأقل، و SESSION_SECRET لازم 16 حرف على الأقل");
  process.exit(1);
}

// أسماء الشركات بالعربي عشان الفلتر في الموقع يبقى موحّد
const BRAND_AR = {
  samsung: "سامسونج", xiaomi: "شاومي", apple: "آبل", iphone: "آبل", oppo: "أوبو",
  realme: "ريلمي", honor: "هونر", infinix: "إنفينكس", vivo: "فيفو", tecno: "تكنو",
  huawei: "هواوي", oneplus: "ون بلس", motorola: "موتورولا", nokia: "نوكيا", itel: "آيتل",
  poco: "شاومي", redmi: "شاومي", nothing: "ناثينج", google: "جوجل",
};
const brandAr = (b) => BRAND_AR[String(b).trim().toLowerCase()] || String(b).trim();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; " +
      "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});
app.use(express.json({ limit: "20kb" }));

/* ---------- جلسة المدير: كوكي موقّعة بدون مكتبات ---------- */
const COOKIE = "mf_admin";
const sign = (v) => crypto.createHmac("sha256", SESSION_SECRET).update(v).digest("hex");
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function makeToken() {
  const exp = String(Date.now() + 8 * 3600 * 1000);
  return `${exp}.${sign(exp)}`;
}
function validToken(t) {
  if (!t) return false;
  const [exp, mac] = t.split(".");
  return !!exp && !!mac && safeEq(mac, sign(exp)) && Number(exp) > Date.now();
}
function getCookie(req, name) {
  const m = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(name + "="));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : "";
}
function requireAdmin(req, res, next) {
  if (!validToken(getCookie(req, COOKIE))) return res.status(401).json({ error: "سجّل دخول الأول" });
  if (req.method !== "GET" && req.headers["x-requested-with"] !== "admin") {
    return res.status(403).json({ error: "طلب مرفوض" });
  }
  next();
}

// حماية بسيطة ضد تخمين كلمة السر: 5 محاولات غلط ثم قفل 15 دقيقة لكل IP
const fails = new Map();
app.post("/api/admin/login", (req, res) => {
  const ip = req.ip;
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return res.status(429).json({ error: "محاولات كتير، جرّب بعد شوية" });
  if (!safeEq(sign(String(req.body?.password ?? "")), sign(ADMIN_PASSWORD))) {
    const n = (f && f.until <= Date.now() && f.n < 5 ? f.n : 0) + 1;
    fails.set(ip, { n, until: n >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
    return res.status(401).json({ error: "كلمة السر غلط" });
  }
  fails.delete(ip);
  res.cookie(COOKIE, makeToken(), {
    httpOnly: true, sameSite: "strict", secure: NODE_ENV === "production", maxAge: 8 * 3600 * 1000, path: "/",
  });
  res.json({ ok: true });
});
app.post("/api/admin/logout", (req, res) => {
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});
app.get("/api/admin/me", requireAdmin, (req, res) => res.json({ ok: true }));

/* ---------- قاعدة البيانات ---------- */
let phones, meta;
const keyOf = (r) => `${r.brand}|${r.name}|${r.ram}|${r.storage}`.toLowerCase();

/* ---------- الواجهة العامة ---------- */
app.get("/api/phones", async (req, res, next) => {
  try {
    const list = await phones
      .find({}, { projection: { _id: 0, key: 0, uploadId: 0 } })
      .sort({ price: 1 })
      .toArray();
    const m = await meta.findOne({ _id: "lastUpload" });
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json({ updatedAt: m?.at || null, phones: list });
  } catch (e) { next(e); }
});

/* ---------- لوحة المدير ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

app.post("/api/admin/upload", requireAdmin, upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "اختار ملف الأول" });
    const mode = req.body.mode === "replace" ? "replace" : "merge";
    const dry = req.body.dry === "1";
    const today = new Date().toISOString().slice(0, 10);
    let parsed;
    try { parsed = parseFile(req.file.buffer, req.file.originalname, today); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    const { rows, rejected } = parsed;
    if (!rows.length) return res.status(400).json({ error: "مفيش ولا صف صالح في الملف", rejected: rejected.slice(0, 50) });

    // لو نفس الموبايل مكرر في الملف، نعتمد آخر سطر
    const byKey = new Map();
    rows.forEach((r) => { r.brand = brandAr(r.brand); byKey.set(keyOf(r), r); });
    const unique = [...byKey.entries()];

    const existing = new Set((await phones.find({}, { projection: { key: 1 } }).toArray()).map((d) => d.key));
    const added = unique.filter(([k]) => !existing.has(k)).length;
    const updated = unique.length - added;
    const toRemove = mode === "replace" ? [...existing].filter((k) => !byKey.has(k)).length : 0;
    const summary = { total: unique.length, added, updated, removed: toRemove, rejectedCount: rejected.length, rejected: rejected.slice(0, 50), mode };
    if (dry) return res.json({ dry: true, ...summary });

    const uploadId = new ObjectId().toString();
    const now = new Date();
    await phones.bulkWrite(
      unique.map(([key, r]) => ({
        updateOne: { filter: { key }, update: { $set: { ...r, key, uploadId, updatedAt: now } }, upsert: true },
      })),
      { ordered: false }
    );
    if (mode === "replace") await phones.deleteMany({ uploadId: { $ne: uploadId } });
    await meta.updateOne(
      { _id: "lastUpload" },
      { $set: { at: now, file: req.file.originalname, mode, ...{ total: unique.length } } },
      { upsert: true }
    );
    res.json({ dry: false, ...summary });
  } catch (e) { next(e); }
});

app.get("/api/admin/phones", requireAdmin, async (req, res, next) => {
  try {
    const list = await phones.find({}).sort({ brand: 1, price: 1 }).limit(2000).toArray();
    const m = await meta.findOne({ _id: "lastUpload" });
    res.json({ last: m || null, phones: list.map((d) => ({ id: String(d._id), ...d, _id: undefined, key: undefined, uploadId: undefined })) });
  } catch (e) { next(e); }
});

app.delete("/api/admin/phones/:id", requireAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "معرّف غير صالح" });
    const r = await phones.deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ deleted: r.deletedCount });
  } catch (e) { next(e); }
});

app.get("/api/admin/template.csv", requireAdmin, (req, res) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="phones-template.csv"');
  res.send(
    "﻿brand,name,price,ram,storage,5g,chinese,url,date\n" +
    "samsung,Galaxy A17 5G,19850,8,256,1,0,https://mobilemasr.com/en/products/show/samsung-galaxy-a17-5g-ram-8-gb-256-gb-blue-new-sn002114,2026-12-06\n"
  );
});

/* ---------- الملفات الثابتة ---------- */
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "الملف أكبر من 5 ميجا" : "مشكلة في رفع الملف" });
  console.error(err);
  res.status(500).json({ error: "حصل خطأ في السيرفر" });
});

(async () => {
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const db = client.db(MONGODB_DB);
  phones = db.collection("phones");
  meta = db.collection("meta");
  await phones.createIndex({ key: 1 }, { unique: true });
  await phones.createIndex({ price: 1 });
  app.listen(PORT, () => console.log(`شغّال على http://localhost:${PORT}  (لوحة المدير: /admin)`));
})().catch((e) => { console.error("فشل الاتصال بـ MongoDB:", e.message); process.exit(1); });
