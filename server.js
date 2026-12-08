"use strict";
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { MongoClient, ObjectId, Binary } = require("mongodb");
const { parseFile } = require("./lib/parse");
const { chipScore } = require("./lib/chipsets");
const { validatePhoneEdit } = require("./lib/phoneEdit");

const {
  MONGODB_URI,
  MONGODB_DB = "mobile_finder",
  ADMIN_PASSWORD,
  SESSION_SECRET,
  PORT = 3000,
  NODE_ENV,
} = process.env;

const missing = [["MONGODB_URI", MONGODB_URI], ["ADMIN_PASSWORD", ADMIN_PASSWORD], ["SESSION_SECRET", SESSION_SECRET]]
  .filter(([, v]) => !v).map(([k]) => k);
let configError = "";
if (missing.length) configError = "متغيرات البيئة ناقصة: " + missing.join("، ") + " (شوف .env.example)";
else if (ADMIN_PASSWORD.length < 8 || SESSION_SECRET.length < 16)
  configError = "ADMIN_PASSWORD لازم 8 حروف على الأقل، و SESSION_SECRET لازم 16 حرف على الأقل";
if (configError) {
  console.error(configError);
  if (require.main === module) process.exit(1); // محليًا فقط؛ على Vercel بنعرض الرسالة بدل ما نوقع الدالة
}

const OWNER_NAME = "مجدي محمود مجدي";
const OWNER_BIO = "صاحب موقع «أفضل موبايل بسعرك». هدفي تساعدك تختار أحسن موبايل في حدود ميزانيتك بأسعار حقيقية من السوق المصري، من غير لف ولا دوران.";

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
      "font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; " +
      "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});
app.use((req, res, next) => (configError ? res.status(500).type("text/plain; charset=utf-8").send(configError) : next()));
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
let phones, meta, dbh;
let dbReady = null;
// اتصال كسول ومُخزَّن: على Vercel كل instance بيتصل مرة واحدة ويعيد استخدامه
function getDb() {
  if (!dbReady) {
    dbReady = (async () => {
      const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 });
      await client.connect();
      const db = client.db(MONGODB_DB);
      dbh = db;
      phones = db.collection("phones");
      meta = db.collection("meta");
      await phones.createIndex({ key: 1 }, { unique: true });
      await phones.createIndex({ price: 1 });
    })().catch((e) => { dbReady = null; throw e; });
  }
  return dbReady;
}
app.use("/api", (req, res, next) => getDb().then(() => next(), next));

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
    // درجة المعالج بتتحسب وقت العرض من جدول lib/chipsets.js، فتعديل الجدول يظهر من غير إعادة رفع
    res.json({ updatedAt: m?.at || null, phones: list.map((p) => ({ ...p, cpuScore: chipScore(p.cpu) })) });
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

// تعديل بيانات موبايل واحد (السعر، المواصفات، الرابط، الصورة...)
app.put("/api/admin/phones/:id", requireAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "معرّف غير صالح" });
    const _id = new ObjectId(req.params.id);
    const cur = await phones.findOne({ _id });
    if (!cur) return res.status(404).json({ error: "الموبايل مش موجود (يمكن اتحذف)" });
    const today = new Date().toISOString().slice(0, 10);
    const r = validatePhoneEdit(req.body || {}, cur, today, brandAr);
    if (r.error) return res.status(400).json({ error: r.error });
    const clash = r.set.key !== cur.key && (await phones.findOne({ key: r.set.key, _id: { $ne: _id } }, { projection: { _id: 1 } }));
    const dup = { error: "فيه موبايل تاني بنفس الشركة والاسم والرام والتخزين. عدّل ده أو احذف التاني." };
    if (clash) return res.status(409).json(dup);
    const update = { $set: { ...r.set, updatedAt: new Date() } };
    if (Object.keys(r.unset).length) update.$unset = r.unset;
    try { await phones.updateOne({ _id }, update); }
    catch (e) { if (e && e.code === 11000) return res.status(409).json(dup); throw e; }
    const d = await phones.findOne({ _id });
    res.json({ ok: true, phone: { id: String(d._id), ...d, _id: undefined, key: undefined, uploadId: undefined } });
  } catch (e) { next(e); }
});

// إضافة موبايل واحد يدويًا (نفس قواعد التحقق بتاعة التعديل)
app.post("/api/admin/phones", requireAdmin, async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const r = validatePhoneEdit(req.body || {}, {}, today, brandAr);
    if (r.error) return res.status(400).json({ error: r.error });
    const dup = { error: "الموبايل ده موجود بالفعل (نفس الشركة والاسم والرام والتخزين). عدّله من القائمة بدل ما تضيفه تاني." };
    if (await phones.findOne({ key: r.set.key }, { projection: { _id: 1 } })) return res.status(409).json(dup);
    let ins;
    try { ins = await phones.insertOne({ ...r.set, uploadId: "manual", updatedAt: new Date() }); }
    catch (e) { if (e && e.code === 11000) return res.status(409).json(dup); throw e; }
    const d = await phones.findOne({ _id: ins.insertedId });
    res.status(201).json({ ok: true, phone: { id: String(d._id), ...d, _id: undefined, key: undefined, uploadId: undefined } });
  } catch (e) { next(e); }
});

/* ---------- مساحة التخزين وسرعة الموقع ---------- */
// عناصر الإعدادات والصور المخزّنة في meta (اللي ينفع تتحذف من اللوحة)
const META_ITEMS = {
  "media:ownerPhoto": { id: "ownerPhoto", label: "صورة صاحب الموقع", type: "media" },
  "media:heroImage": { id: "heroImage", label: "صورة الهاتف في الهيرو", type: "media" },
  "meta:owner": { id: "owner", label: "اسم ونبذة صاحب الموقع", type: "meta" },
  "meta:lastUpload": { id: "lastUpload", label: "سجل آخر رفع للأسعار", type: "meta" },
};
const BSON_SIZE = { $bsonSize: "$$ROOT" };

app.get("/api/admin/storage", requireAdmin, async (req, res, next) => {
  try {
    // سرعة الاتصال بالقاعدة: 3 قياسات
    const pings = [];
    for (let i = 0; i < 3; i++) {
      const t = process.hrtime.bigint();
      await dbh.command({ ping: 1 });
      pings.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    // زمن جلب قائمة الموبايلات العامة وحجمها (زي ما الزائر بياخدها)
    const t1 = process.hrtime.bigint();
    const pub = await phones.find({}, { projection: { _id: 0, key: 0, uploadId: 0 } }).sort({ price: 1 }).toArray();
    const queryMs = Number(process.hrtime.bigint() - t1) / 1e6;
    const payloadBytes = Buffer.byteLength(JSON.stringify({ phones: pub }));

    let db = null;
    try {
      const st = await dbh.command({ dbStats: 1 });
      db = { dataSize: st.dataSize, storageSize: st.storageSize, indexSize: st.indexSize, objects: st.objects, collections: st.collections };
    } catch { /* بعض الاستضافات بتمنع dbStats */ }

    const [pRows, mRows] = await Promise.all([
      phones.aggregate([{ $project: { brand: 1, name: 1, ram: 1, storage: 1, price: 1, size: BSON_SIZE } }]).toArray(),
      meta.aggregate([{ $project: { size: BSON_SIZE, kind: 1, file: 1, at: 1 } }]).toArray(),
    ]);
    const items = pRows.map((d) => ({
      key: "phone:" + d._id, type: "phone", label: `${d.brand} ${d.name}`,
      sub: `${d.ram}/${d.storage} GB · ${Number(d.price).toLocaleString("en-US")} ج.م`, bytes: d.size,
    }));
    mRows.forEach((d) => {
      const k = Object.keys(META_ITEMS).find((x) => META_ITEMS[x].id === d._id);
      if (!k) return;
      const m = META_ITEMS[k];
      let sub = d.at ? "اتحدّث: " + new Date(d.at).toISOString().slice(0, 10) : "";
      if (d._id === "heroImage") sub = d.kind === "url" ? "رابط خارجي (مش بياخد مساحة)" : "صورة مرفوعة · " + sub;
      if (d._id === "lastUpload" && d.file) sub = "الملف: " + d.file;
      items.push({ key: k, type: m.type, label: m.label, sub, bytes: d.size });
    });
    const sum = (t) => items.filter((i) => i.type === t).reduce((a, i) => a + i.bytes, 0);
    const mem = process.memoryUsage();
    res.json({
      db,
      limitBytes: (Number(process.env.STORAGE_LIMIT_MB) || 512) * 1048576,
      speed: {
        pingAvg: pings.reduce((a, b) => a + b, 0) / pings.length, pingMin: Math.min(...pings), pingMax: Math.max(...pings),
        queryMs, payloadBytes, phonesCount: pub.length,
      },
      server: { uptimeSec: Math.round(process.uptime()), rssBytes: mem.rss, heapBytes: mem.heapUsed, node: process.version },
      totals: { phones: sum("phone"), media: sum("media"), meta: sum("meta") },
      items,
    });
  } catch (e) { next(e); }
});

// حذف عناصر متعددة من القاعدة: موبايلات (phone:<id>) وصور وإعدادات (media:/meta:)
app.post("/api/admin/items/delete", requireAdmin, async (req, res, next) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items.map(String) : [];
    if (!items.length) return res.status(400).json({ error: "اختار عنصر واحد على الأقل" });
    if (items.length > 400) return res.status(400).json({ error: "أقصى عدد في الطلب الواحد 400 عنصر" });
    const phoneIds = [], metaIds = [];
    for (const it of items) {
      if (it.startsWith("phone:") && ObjectId.isValid(it.slice(6))) phoneIds.push(new ObjectId(it.slice(6)));
      else if (META_ITEMS[it]) metaIds.push(META_ITEMS[it].id);
    }
    const [a, b] = await Promise.all([
      phoneIds.length ? phones.deleteMany({ _id: { $in: phoneIds } }) : { deletedCount: 0 },
      metaIds.length ? meta.deleteMany({ _id: { $in: metaIds } }) : { deletedCount: 0 },
    ]);
    res.json({ ok: true, deleted: a.deletedCount + b.deletedCount, phones: a.deletedCount, others: b.deletedCount });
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
    "﻿brand,name,price,ram,storage,cpu,camera,5g,chinese,url,image,date\n" +
    "samsung,Galaxy A17 5G,19850,8,256,Exynos 1330,50,1,0,https://mobilemasr.com/en/products/show/samsung-galaxy-a17-5g-ram-8-gb-256-gb-blue-new-sn002114,https://example.com/phone.jpg,2026-12-06\n"
  );
});

/* ---------- صاحب الموقع: الاسم والصورة ---------- */
const imageType = (b) => {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
};
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

async function ownerInfo() {
  const [o, p, h] = await Promise.all([
    meta.findOne({ _id: "owner" }),
    meta.findOne({ _id: "ownerPhoto" }, { projection: { at: 1 } }),
    meta.findOne({ _id: "heroImage" }, { projection: { kind: 1, url: 1, at: 1 } }),
  ]);
  return {
    name: o?.name || OWNER_NAME, bio: o?.bio ?? OWNER_BIO, hasPhoto: !!p, photoV: p?.at ? new Date(p.at).getTime() : 0,
    // صورة شاشة الهاتف في الهيرو: file (مرفوعة) أو url (رابط https) أو فاضي (الافتراضية)
    hero: h?.kind || "", heroUrl: h?.kind === "url" ? h.url : "", heroV: h?.at ? new Date(h.at).getTime() : 0,
  };
}

app.get("/api/site", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(await ownerInfo());
  } catch (e) { next(e); }
});

app.get("/api/owner-photo", async (req, res, next) => {
  try {
    const p = await meta.findOne({ _id: "ownerPhoto" });
    if (!p?.data) return res.status(404).end();
    res.setHeader("Content-Type", p.type || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable"); // الرابط فيه ?v=وقت الرفع
    res.send(Buffer.from(p.data.buffer));
  } catch (e) { next(e); }
});

app.get("/api/admin/owner", requireAdmin, async (req, res, next) => {
  try { res.json(await ownerInfo()); } catch (e) { next(e); }
});

app.put("/api/admin/owner", requireAdmin, async (req, res, next) => {
  try {
    const name = String(req.body?.name ?? "").replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 60) return res.status(400).json({ error: "الاسم لازم يكون بين 2 و60 حرف" });
    const bio = String(req.body?.bio ?? "").replace(/\s+/g, " ").trim();
    if (bio.length > 300) return res.status(400).json({ error: "النبذة أطول من 300 حرف" });
    await meta.updateOne({ _id: "owner" }, { $set: { name, bio } }, { upsert: true });
    res.json({ ok: true, name, bio });
  } catch (e) { next(e); }
});

app.post("/api/admin/owner-photo", requireAdmin, photoUpload.single("photo"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "اختار صورة الأول" });
    const type = imageType(req.file.buffer);
    if (!type) return res.status(400).json({ error: "الصورة لازم تكون JPG أو PNG أو WebP" });
    await meta.updateOne(
      { _id: "ownerPhoto" },
      { $set: { data: new Binary(req.file.buffer), type, at: new Date() } },
      { upsert: true }
    );
    res.json({ ok: true, ...(await ownerInfo()) });
  } catch (e) { next(e); }
});

app.delete("/api/admin/owner-photo", requireAdmin, async (req, res, next) => {
  try {
    await meta.deleteOne({ _id: "ownerPhoto" });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ---------- صورة الهاتف في الهيرو (من لوحة المدير) ---------- */
app.get("/api/hero-image", async (req, res, next) => {
  try {
    const h = await meta.findOne({ _id: "heroImage", kind: "file" });
    if (!h?.data) return res.status(404).end();
    res.setHeader("Content-Type", h.type || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable"); // الرابط فيه ?v=وقت الرفع
    res.send(Buffer.from(h.data.buffer));
  } catch (e) { next(e); }
});

app.post("/api/admin/hero-image", requireAdmin, photoUpload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "اختار صورة الأول" });
    const type = imageType(req.file.buffer);
    if (!type) return res.status(400).json({ error: "الصورة لازم تكون JPG أو PNG أو WebP" });
    await meta.updateOne({ _id: "heroImage" }, { $set: { kind: "file", data: new Binary(req.file.buffer), type, at: new Date() }, $unset: { url: "" } }, { upsert: true });
    res.json({ ok: true, ...(await ownerInfo()) });
  } catch (e) { next(e); }
});

app.put("/api/admin/hero-image", requireAdmin, async (req, res, next) => {
  try {
    const url = String(req.body?.url ?? "").trim();
    if (!/^https:\/\/\S+$/i.test(url) || url.length > 500) return res.status(400).json({ error: "الرابط لازم يبدأ بـ https:// ولا يزيد عن 500 حرف" });
    await meta.updateOne({ _id: "heroImage" }, { $set: { kind: "url", url, at: new Date() }, $unset: { data: "", type: "" } }, { upsert: true });
    res.json({ ok: true, ...(await ownerInfo()) });
  } catch (e) { next(e); }
});

app.delete("/api/admin/hero-image", requireAdmin, async (req, res, next) => {
  try { await meta.deleteOne({ _id: "heroImage" }); res.json({ ok: true }); } catch (e) { next(e); }
});

/* ---------- السيو: robots و sitemap والصفحة الرئيسية بروابط مطلقة ---------- */
// الأفضل تحدد SITE_URL في متغيرات البيئة (مثال: https://example.com). لو مش محدد بنستخدم عنوان الطلب.
function siteOrigin(req) {
  const env = String(process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(env)) return env;
  const host = String(req.get("host") || "");
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `${req.protocol}://${host}` : "";
}

app.use(["/admin", "/admin.html", "/api/admin"], (req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  next();
});

app.get("/robots.txt", (req, res) => {
  const o = siteOrigin(req);
  res.type("text/plain; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(
    ["User-agent: *", "Allow: /", "Disallow: /admin", "Disallow: /api/admin/", o ? `Sitemap: ${o}/sitemap.xml` : ""].filter(Boolean).join("\n") + "\n"
  );
});

app.get("/sitemap.xml", async (req, res) => {
  const o = siteOrigin(req);
  let last = "";
  try {
    const m = await meta.findOne({ _id: "lastUpload" });
    const d = m && (m.at || m.date);
    if (d && !Number.isNaN(new Date(d).getTime())) last = new Date(d).toISOString().slice(0, 10);
  } catch { /* بدون lastmod */ }
  res.type("application/xml; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `  <url><loc>${o}/</loc>${last ? `<lastmod>${last}</lastmod>` : ""}<changefreq>daily</changefreq><priority>1.0</priority></url>\n</urlset>\n`
  );
});

// الصفحة الرئيسية: بنبدّل __SITE__ بعنوان الموقع الحقيقي عشان canonical و og و JSON-LD يبقوا روابط مطلقة
let indexHtml = null;
app.get(["/", "/index.html"], (req, res, next) => {
  try {
    if (indexHtml === null) indexHtml = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");
    res.set("Cache-Control", "no-cache").type("html").send(indexHtml.replace(/__SITE__/g, siteOrigin(req)));
  } catch (e) { next(e); }
});

/* ---------- الملفات الثابتة ---------- */
// no-cache: المتصفح يتأكد من النسخة الجديدة في كل مرة (بيستخدم ETag فمفيش تحميل زيادة لو مفيش تغيير)
app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"],
  setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.setHeader("Cache-Control", "no-cache"); },
}));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "الملف أكبر من 5 ميجا" : "مشكلة في رفع الملف" });
  console.error(err);
  res.status(500).json({ error: "حصل خطأ في السيرفر" });
});

// محليًا: شغّل السيرفر. على Vercel: بنصدّر الـ app والمنصة بتتولى الباقي.
if (require.main === module) {
  getDb()
    .then(() => app.listen(PORT, () => console.log(`شغّال على http://localhost:${PORT}  (لوحة المدير: /admin)`)))
    .catch((e) => { console.error("فشل الاتصال بـ MongoDB:", e.message); process.exit(1); });
}
module.exports = app;
