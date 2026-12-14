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
const seo = require("./lib/seo");
const history = require("./lib/history");
const maint = require("./lib/maintenance");
const appearance = require("./lib/appearance");
const { validateReport, createLimiter, REASONS } = require("./lib/reports");
const bulk = require("./lib/bulk");
const analytics = require("./lib/analytics");
const chat = require("./lib/chat");
const communityRoutes = require("./lib/communityRoutes");
const marketRoutes = require("./lib/marketRoutes");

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
try { app.use(require("compression")()); } catch { /* اختياري: npm i compression (Vercel بيضغط لوحده) */ }
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; " +
      "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  if (NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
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
// كل مسارات /api محتاجة القاعدة جاهزة (بما فيها الدخول لأنه بيقرأ كلمة السر المحفوظة)
app.use("/api", (req, res, next) => getDb().then(() => next(), next));
// مسارات المدير (الكتابة) بتستنى الفهارس، أما الزوار فلأ
app.use("/api/admin", (req, res, next) => {
  if (req.method !== "GET") res.on("finish", () => { apiPhones.at = 0; apiPhones.body = null; siteCache.at = 0; phoneCache.at = 0; seoCache.at = 0; });
  next();
});
app.use("/api/admin", (req, res, next) => idxReady.then(() => next(), () => next()));

// التوكن: exp.v.mac — الـ v هو "إصدار كلمة السر"، فتغيير الكلمة (أو الخروج من كل الأجهزة) بيبطّل كل الجلسات القديمة
function makeToken(v) {
  const exp = String(Date.now() + 8 * 3600 * 1000);
  return `${exp}.${v}.${sign(`${exp}.${v}`)}`;
}
function tokenOk(t, v) {
  if (!t) return false;
  const [exp, tv, mac] = t.split(".");
  return !!exp && tv !== undefined && !!mac && String(tv) === String(v) && safeEq(mac, sign(`${exp}.${tv}`)) && Number(exp) > Date.now();
}
function getCookie(req, name) {
  const m = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(name + "="));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : "";
}
function setSession(res, v) {
  res.cookie(COOKIE, makeToken(v), {
    httpOnly: true, sameSite: "strict", secure: NODE_ENV === "production", maxAge: 8 * 3600 * 1000, path: "/",
  });
}
async function requireAdmin(req, res, next) {
  try {
    const a = await meta.findOne({ _id: "adminAuth" }, { projection: { v: 1 } });
    if (!tokenOk(getCookie(req, COOKIE), a?.v || 0)) return res.status(401).json({ error: "سجّل دخول الأول" });
    if (req.method !== "GET" && req.headers["x-requested-with"] !== "admin") {
      return res.status(403).json({ error: "طلب مرفوض" });
    }
    next();
  } catch (e) { next(e); }
}

/* كلمات السر:
   - ADMIN_PASSWORD (متغير البيئة) = كلمة السر الاحتياطية الثابتة. بتشتغل دايمًا ومش بتتغيّر من اللوحة.
   - كلمة السر المتغيّرة بتتحفظ في قاعدة البيانات مشفّرة (scrypt). لو اتعمل لها حفظ، تقدر تدخل بيها أو بالاحتياطية. */
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k))));
async function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString("hex"), hash: (await scrypt(pw, salt)).toString("hex") };
}
async function checkPassword(pw) {
  pw = String(pw ?? "");
  const a = await meta.findOne({ _id: "adminAuth" });
  if (a?.hash && a?.salt && pw && safeEq((await scrypt(pw, Buffer.from(a.salt, "hex"))).toString("hex"), a.hash)) return { ok: true, via: "custom", v: a.v || 0, a };
  if (safeEq(sign(pw), sign(ADMIN_PASSWORD))) return { ok: true, via: "backup", v: a?.v || 0, a };
  return { ok: false, a };
}

// حماية ضد تخمين كلمة السر: 5 محاولات غلط ثم قفل 15 دقيقة لكل IP
const fails = new Map();
const locked = (k) => { const f = fails.get(k); return !!f && f.until > Date.now(); };
const failed = (k) => {
  const f = fails.get(k);
  const n = (f && f.until <= Date.now() && f.n < 5 ? f.n : 0) + 1;
  fails.set(k, { n, until: n >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
};
const logLogin = (req, ok, via) =>
  meta.updateOne({ _id: "loginLog" }, { $push: { items: { $each: [{ at: new Date(), ip: req.ip, ok, via: via || "" }], $position: 0, $slice: 20 } } }, { upsert: true }).catch(() => {});

app.post("/api/admin/login", async (req, res, next) => {
  try {
    const k = "login:" + req.ip;
    if (locked(k)) return res.status(429).json({ error: "محاولات كتير، جرّب بعد شوية" });
    const r = await checkPassword(req.body?.password);
    if (!r.ok) { failed(k); logLogin(req, false); return res.status(401).json({ error: "كلمة السر غلط" }); }
    fails.delete(k);
    logLogin(req, true, r.via);
    setSession(res, r.v);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
app.post("/api/admin/logout", (req, res) => {
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});
app.get("/api/admin/me", requireAdmin, (req, res) => res.json({ ok: true }));

app.get("/api/admin/security", requireAdmin, async (req, res, next) => {
  try {
    const [a, l] = await Promise.all([meta.findOne({ _id: "adminAuth" }), meta.findOne({ _id: "loginLog" })]);
    res.json({
      custom: !!a?.hash, changedAt: a?.at || null, backup: true,
      log: (l?.items || []).map((x) => ({ at: x.at, ip: x.ip, ok: x.ok, via: x.via })),
    });
  } catch (e) { next(e); }
});

app.put("/api/admin/password", requireAdmin, async (req, res, next) => {
  try {
    const k = "pw:" + req.ip;
    if (locked(k)) return res.status(429).json({ error: "محاولات كتير، جرّب بعد شوية" });
    const cur = await checkPassword(req.body?.current);
    if (!cur.ok) { failed(k); return res.status(401).json({ error: "كلمة السر الحالية غلط" }); }
    const next_ = String(req.body?.next ?? "");
    if (next_.length < 8 || next_.length > 100) return res.status(400).json({ error: "كلمة السر الجديدة لازم تكون من 8 إلى 100 حرف" });
    if (safeEq(sign(next_), sign(ADMIN_PASSWORD))) return res.status(400).json({ error: "دي نفس كلمة السر الاحتياطية، اختار كلمة مختلفة" });
    if (/^(.)\1+$/.test(next_) || /^(12345678|password|11111111|qwertyui)$/i.test(next_)) return res.status(400).json({ error: "كلمة السر سهلة التخمين" });
    fails.delete(k);
    const v = (cur.a?.v || 0) + 1;
    await meta.updateOne({ _id: "adminAuth" }, { $set: { ...(await hashPw(next_)), v, at: new Date() } }, { upsert: true });
    setSession(res, v); // الجلسة الحالية بتفضل شغّالة، وباقي الأجهزة بتتسجّل خروج
    res.json({ ok: true, custom: true });
  } catch (e) { next(e); }
});

// الرجوع لكلمة السر الاحتياطية فقط (بيمسح المتغيّرة)
app.post("/api/admin/password/reset", requireAdmin, async (req, res, next) => {
  try {
    const k = "pw:" + req.ip;
    if (locked(k)) return res.status(429).json({ error: "محاولات كتير، جرّب بعد شوية" });
    const cur = await checkPassword(req.body?.current);
    if (!cur.ok) { failed(k); return res.status(401).json({ error: "كلمة السر الحالية غلط" }); }
    fails.delete(k);
    const v = (cur.a?.v || 0) + 1;
    await meta.updateOne({ _id: "adminAuth" }, { $set: { v, at: new Date() }, $unset: { hash: "", salt: "" } }, { upsert: true });
    setSession(res, v);
    res.json({ ok: true, custom: false });
  } catch (e) { next(e); }
});

app.post("/api/admin/logout-all", requireAdmin, async (req, res, next) => {
  try {
    const a = await meta.findOne({ _id: "adminAuth" }, { projection: { v: 1 } });
    const v = (a?.v || 0) + 1;
    await meta.updateOne({ _id: "adminAuth" }, { $set: { v } }, { upsert: true });
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ---------- قاعدة البيانات ---------- */
let phones, meta, dbh, priceHistory, reports, stats, chats, chatMsgs;
let dbReady = null;
let idxReady = Promise.resolve();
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
      priceHistory = db.collection("priceHistory");
      reports = db.collection("reports");
      stats = db.collection("analytics");
      chats = db.collection("chats");
      chatMsgs = db.collection("chatMsgs");
      // الفهارس بتتعمل مرة في الخلفية: مش لازم الزوار يستنوها (كانت بتأخّر أول طلب بعد كل تشغيل بارد)
      idxReady = Promise.all([
        phones.createIndex({ key: 1 }, { unique: true }),
        phones.createIndex({ price: 1 }),
        // سجل الأسعار: بيتمسح تلقائيًا بعد 400 يوم. البلاغات المعالجة بتتمسح بعد 90 يوم من معالجتها.
        priceHistory.createIndex({ key: 1, at: -1 }),
        priceHistory.createIndex({ at: 1 }, { expireAfterSeconds: 400 * 86400 }),
        reports.createIndex({ status: 1, at: -1 }),
        reports.createIndex({ doneAt: 1 }, { expireAfterSeconds: 90 * 86400 }),
        stats.createIndex({ at: 1 }, { expireAfterSeconds: 200 * 86400 }), // إحصائيات الزوار اليومية
        // الرسائل: المحادثة بتتمسح بعد 90 يوم من آخر نشاط، ورسائلها بعد 90 يوم من إرسالها
        chats.createIndex({ last: 1 }, { expireAfterSeconds: 90 * 86400, name: "chat_ttl" }),
        chatMsgs.createIndex({ cid: 1, n: 1 }),
        chatMsgs.createIndex({ at: 1 }, { expireAfterSeconds: 90 * 86400, name: "chatmsg_ttl" }),
        // مجتمع التجارب + مركز السوق (كل فهرس بيتعمل لوحده ومعالج الخطأ جواه)
        communityRoutes.ensureIndexes(db),
        marketRoutes.ensureIndexes(db),
      ]).catch((e) => console.error("createIndex:", e.message));
    })().catch((e) => { dbReady = null; throw e; });
  }
  return dbReady;
}

const keyOf = (r) => `${r.brand}|${r.name}|${r.ram}|${r.storage}`.toLowerCase();

/* ---------- وضع الصيانة ----------
   المدير بيشغّله من لوحة المدير ويكتب الرسالة. الزوار بياخدوا صفحة 503 (Retry-After) والمدير المسجّل دخول بيشوف الموقع عادي.
   الحالة محفوظة في meta (_id: "maintenance") ومخزّنة في الذاكرة 5 ثواني عشان ما نسألش القاعدة في كل طلب. */
let mCache = { at: 0, doc: null };
async function maintenanceDoc(force) {
  if (!force && Date.now() - mCache.at < 5000) return mCache.doc;
  await getDb();
  mCache = { at: Date.now(), doc: await meta.findOne({ _id: "maintenance" }) };
  return mCache.doc;
}
async function isAdminReq(req) {
  if (!getCookie(req, COOKIE)) return false; // الزائر العادي ما بيسألش القاعدة
  const a = await meta.findOne({ _id: "adminAuth" }, { projection: { v: 1 } });
  return tokenOk(getCookie(req, COOKIE), a?.v || 0);
}
app.use(
  maint.createGate({
    getDoc: () => maintenanceDoc(),
    isAdmin: isAdminReq,
    // موعد العودة عدّى ومفعّل «إنهاء تلقائي»: نقفل الصيانة فعلًا في القاعدة
    onExpire: () => {
      mCache.at = 0;
      meta.updateOne({ _id: "maintenance", on: true }, { $set: { on: false, endedAt: new Date(), at: new Date() } }).catch(() => {});
    },
  })
);

const maintAdminView = (d) => {
  const active = maint.isActive(d);
  const ra = d?.returnAt ? new Date(d.returnAt) : null;
  return {
    on: active,
    endedAuto: !active && (!!d?.endedAt || !!d?.on), // اتقفلت لوحدها لأن موعد العودة عدّى
    title: d?.title || "", message: d?.message || "", autoEnd: !!d?.autoEnd,
    returnAt: ra && !Number.isNaN(ra.getTime()) ? ra.toISOString() : null,
    at: d?.at || null,
    defaults: { title: maint.DEFAULT_TITLE, message: maint.DEFAULT_MESSAGE },
  };
};
app.get("/api/admin/maintenance", requireAdmin, async (req, res, next) => {
  try { res.json(maintAdminView(await maintenanceDoc(true))); } catch (e) { next(e); }
});
app.put("/api/admin/maintenance", requireAdmin, async (req, res, next) => {
  try {
    const r = maint.normalizeSettings(req.body, new Date());
    if (r.error) return res.status(400).json({ error: r.error });
    await meta.updateOne(
      { _id: "maintenance" },
      { $set: { ...r.doc, at: new Date() }, $unset: { endedAt: "" } },
      { upsert: true }
    );
    mCache.at = 0; // التغيير يسري فورًا على السيرفر ده (والباقي خلال 5 ثواني)
    res.json({ ok: true, ...maintAdminView(await maintenanceDoc(true)) });
  } catch (e) { next(e); }
});
// معاينة الصفحة زي ما الزوار هيشوفوها (بتاخد القيم من الـ query حتى لو لسه ما اتحفظتش)
app.get("/api/admin/maintenance/preview", requireAdmin, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(maint.maintenancePage(maint.previewView(req.query), { preview: true }));
});
// حالة الصيانة للجميع (من غير كاش): صفحة الصيانة بتسأل عليها كل نص دقيقة، والموقع بيتأكد منها لو الصفحة اتجابت من الكاش
app.get("/api/maintenance", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const d = await maintenanceDoc();
    const t = new Date();
    if (!maint.isActive(d, t)) return res.json({ on: false });
    res.json({ ...maint.publicView(d, t), bypass: await isAdminReq(req) });
  } catch { res.json({ on: false }); }
});

/* ---------- الواجهة العامة ---------- */
let apiPhones = { at: 0, body: null };
app.get("/api/phones", async (req, res, next) => {
  try {
    if (!apiPhones.body || Date.now() - apiPhones.at > 30000) {
      const list = await phones
        .find({}, { projection: { _id: 0, key: 0, uploadId: 0 } })
        .sort({ price: 1 })
        .toArray();
      const m = await meta.findOne({ _id: "lastUpload" });
      // درجة المعالج بتتحسب وقت العرض من جدول lib/chipsets.js، فتعديل الجدول يظهر من غير إعادة رفع
      apiPhones = { at: Date.now(), body: { updatedAt: m?.at || null, phones: list.map((p) => ({ ...p, cpuScore: chipScore(p.cpu), slug: seo.phoneSlug(p) })) } };
    }
    res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=300");
    res.json(apiPhones.body);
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

    const prevPrice = new Map((await phones.find({}, { projection: { key: 1, price: 1 } }).toArray()).map((d) => [d.key, d.price]));
    const existing = new Set(prevPrice.keys());
    const added = unique.filter(([k]) => !existing.has(k)).length;
    const updated = unique.length - added;
    const toRemove = mode === "replace" ? [...existing].filter((k) => !byKey.has(k)).length : 0;
    // تغيّر الأسعار: الموبايلات الموجودة وسعرها اتغيّر (نزل أو زاد)
    const moved = unique.filter(([k, r]) => existing.has(k) && prevPrice.get(k) !== r.price);
    const priceDrops = moved.filter(([k, r]) => r.price < prevPrice.get(k)).length;
    const summary = {
      total: unique.length, added, updated, removed: toRemove, rejectedCount: rejected.length, rejected: rejected.slice(0, 50), mode,
      priceChanged: moved.length, priceDrops, priceRises: moved.length - priceDrops,
    };
    if (dry) return res.json({ dry: true, ...summary });

    const uploadId = new ObjectId().toString();
    const now = new Date();
    await phones.bulkWrite(
      unique.map(([key, r]) => {
        const old = prevPrice.get(key);
        // لو السعر اتغيّر نحفظ السعر السابق وتاريخ التغيير (بيظهر للزوار كشارة «نزل سعره»)
        const changed = old !== undefined && old !== r.price ? { prevPrice: old, priceChangedAt: now } : {};
        return { updateOne: { filter: { key }, update: { $set: { ...r, key, uploadId, updatedAt: now, ...changed } }, upsert: true } };
      }),
      { ordered: false }
    );
    // سجل الأسعار (مش حرج: لو فشل الرفع نفسه يكمّل)
    const hist = unique
      .filter(([k, r]) => !existing.has(k) || prevPrice.get(k) !== r.price)
      .map(([key, r]) => ({ key, price: r.price, prev: existing.has(key) ? prevPrice.get(key) : null, at: now, src: "upload" }));
    if (hist.length) await priceHistory.insertMany(hist, { ordered: false }).catch((e) => console.error("priceHistory:", e.message));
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
    const now = new Date();
    const update = { $set: { ...r.set, updatedAt: now } };
    const priceMoved = r.set.price !== cur.price;
    if (priceMoved) { update.$set.prevPrice = cur.price; update.$set.priceChangedAt = now; }
    if (Object.keys(r.unset).length) update.$unset = r.unset;
    try { await phones.updateOne({ _id }, update); }
    catch (e) { if (e && e.code === 11000) return res.status(409).json(dup); throw e; }
    // سجل الأسعار: نسجّل التغيير، ولو الاسم/الرام/التخزين اتغيروا السجل بيتبع المفتاح الجديد
    if (r.set.key !== cur.key) await priceHistory.updateMany({ key: cur.key }, { $set: { key: r.set.key } }).catch(() => {});
    if (r.set.key !== cur.key) await community.rekey(cur.key, r.set.key).catch(() => {}); // التجارب بتتبع الموبايل بعد تغيير اسمه
    if (priceMoved) await priceHistory.insertOne({ key: r.set.key, price: r.set.price, prev: cur.price, at: now, src: "edit" }).catch(() => {});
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
    const now = new Date();
    try { ins = await phones.insertOne({ ...r.set, uploadId: "manual", updatedAt: now }); }
    catch (e) { if (e && e.code === 11000) return res.status(409).json(dup); throw e; }
    await priceHistory.insertOne({ key: r.set.key, price: r.set.price, prev: null, at: now, src: "manual" }).catch(() => {});
    const d = await phones.findOne({ _id: ins.insertedId });
    res.status(201).json({ ok: true, phone: { id: String(d._id), ...d, _id: undefined, key: undefined, uploadId: undefined } });
  } catch (e) { next(e); }
});

/* ---------- سجل أسعار موبايل (من لوحة المدير) ---------- */
app.get("/api/admin/phones/:id/history", requireAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "معرّف غير صالح" });
    const p = await phones.findOne({ _id: new ObjectId(req.params.id) }, { projection: { key: 1, brand: 1, name: 1, price: 1 } });
    if (!p) return res.status(404).json({ error: "الموبايل مش موجود" });
    const items = await priceHistory.find({ key: p.key }).sort({ at: -1 }).limit(60).toArray();
    res.json({
      phone: { brand: p.brand, name: p.name, price: p.price },
      items: items.map((h) => ({ at: h.at, price: h.price, prev: h.prev ?? null, src: h.src || "" })),
    });
  } catch (e) { next(e); }
});

/* ---------- بلاغات الزوار («بلّغ عن خطأ») ----------
   الزائر يبعت بلاغ عن موبايل (سعر غلط، رابط مش شغال...). حد 5 بلاغات في الساعة لكل عنوان، وحقل مخفي ضد الروبوتات،
   وما بنخزّنش الـ IP نفسه: بصمة مشفّرة بس عشان نمنع تكرار نفس البلاغ في اليوم. */
const reportLimiter = createLimiter(5, 3600 * 1000);
const ipHash = (ip) => crypto.createHash("sha256").update(SESSION_SECRET + "|" + ip).digest("hex").slice(0, 24);

app.post("/api/report", async (req, res, next) => {
  try {
    const v = validateReport(req.body);
    if (v.spam) return res.json({ ok: true }); // نرد بنجاح وهمي عشان الروبوت ما يعرفش
    if (v.error) return res.status(400).json({ error: v.error });
    const ih = ipHash(req.ip);
    if (!reportLimiter(ih)) return res.status(429).json({ error: "بعتّ بلاغات كتير، جرّب بعد ساعة" });
    const p = await phones.findOne({ key: v.doc.key });
    if (!p) return res.status(404).json({ error: "الموبايل ده مش موجود (يمكن اتحدّث). حدّث الصفحة وجرّب تاني." });
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    if (await reports.findOne({ key: v.doc.key, reason: v.doc.reason, ih, at: { $gt: since } }, { projection: { _id: 1 } })) return res.json({ ok: true });
    if ((await reports.countDocuments({ status: "open" }, { limit: 500 })) >= 500) return res.status(503).json({ error: "صندوق البلاغات ممتلئ حاليًا، جرّب بعد شوية" });
    await reports.insertOne({
      ...v.doc, ih, status: "open", at: new Date(),
      phone: { brand: p.brand, name: p.name, ram: p.ram, storage: p.storage, price: p.price },
    });
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

app.get("/api/admin/reports", requireAdmin, async (req, res, next) => {
  try {
    const status = ["open", "done"].includes(req.query.status) ? req.query.status : "";
    const [list, open, done] = await Promise.all([
      reports.find(status ? { status } : {}).sort({ at: -1 }).limit(200).toArray(),
      reports.countDocuments({ status: "open" }),
      reports.countDocuments({ status: "done" }),
    ]);
    // الموبايل الحالي (للتعديل السريع من البلاغ) والسعر الحالي
    const cur = new Map((await phones.find({ key: { $in: [...new Set(list.map((r) => r.key))] } }, { projection: { key: 1, price: 1 } }).toArray()).map((d) => [d.key, d]));
    res.json({
      open, done,
      items: list.map((r) => ({
        id: String(r._id), status: r.status, at: r.at, doneAt: r.doneAt || null,
        reason: r.reason, reasonLabel: REASONS[r.reason] || r.reason, note: r.note || "", suggestedPrice: r.suggestedPrice ?? null,
        phone: r.phone || null, phoneId: cur.has(r.key) ? String(cur.get(r.key)._id) : null, currentPrice: cur.get(r.key)?.price ?? null,
      })),
    });
  } catch (e) { next(e); }
});
app.put("/api/admin/reports/:id", requireAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: "معرّف غير صالح" });
    const done = req.body?.status === "done";
    const upd = done ? { $set: { status: "done", doneAt: new Date() } } : { $set: { status: "open" }, $unset: { doneAt: "" } };
    const r = await reports.updateOne({ _id: new ObjectId(req.params.id) }, upd);
    if (!r.matchedCount) return res.status(404).json({ error: "البلاغ مش موجود" });
    res.json({ ok: true });
  } catch (e) { next(e); }
});
// حذف بلاغات محددة (ids) أو كل المعالجة (done: true)
app.post("/api/admin/reports/delete", requireAdmin, async (req, res, next) => {
  try {
    let filter;
    if (req.body?.done === true) filter = { status: "done" };
    else {
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((x) => ObjectId.isValid(x)).slice(0, 400).map((x) => new ObjectId(x));
      if (!ids.length) return res.status(400).json({ error: "اختار بلاغ واحد على الأقل" });
      filter = { _id: { $in: ids } };
    }
    const r = await reports.deleteMany(filter);
    res.json({ ok: true, deleted: r.deletedCount });
  } catch (e) { next(e); }
});

/* ---------- سجل نشاط المدير ----------
   كل عملية تعديل ناجحة من اللوحة بتتسجّل (آخر 40): إيه اللي اتعمل ومتى ومن أنهي IP. بيظهر في «نظرة عامة».
   التسجيل بأفضل جهد: لو القاعدة رفضته ما بيأثرش على العملية نفسها. */
const AUDIT_LABELS = [
  ["PUT", /^\/password$/, "تغيير كلمة سر المدير"],
  ["POST", /^\/password\/reset$/, "الرجوع لكلمة السر الاحتياطية"],
  ["POST", /^\/logout-all$/, "خروج من كل الأجهزة"],
  ["PUT", /^\/appearance$/, () => "تعديل رسالة التنبيه ولون الموقع"],
  ["PUT", /^\/maintenance$/, (req) => (req.body?.on ? "تشغيل وضع الصيانة (الموقع متوقف للزوار)" : "حفظ إعدادات الصيانة (الموقع شغّال)")],
  ["POST", /^\/upload$/, (req) => (req.body?.dry === "1" ? null : "رفع ملف أسعار: " + (req.file?.originalname || ""))],
  ["POST", /^\/phones$/, (req) => "إضافة موبايل: " + String(req.body?.name || "")],
  ["PUT", /^\/phones\/[^/]+$/, (req) => "تعديل موبايل: " + String(req.body?.name || "")],
  ["DELETE", /^\/phones\/[^/]+$/, "حذف موبايل"],
  ["POST", /^\/items\/delete$/, "حذف عناصر مخزّنة"],
  ["PUT", /^\/reports\/[^/]+$/, "تحديث حالة بلاغ"],
  ["POST", /^\/reports\/delete$/, "حذف بلاغات"],
  ["PUT", /^\/owner$/, "تعديل اسم صاحب الموقع ونبذته"],
  ["POST", /^\/owner-photo$/, "تغيير صورة صاحب الموقع"],
  ["DELETE", /^\/owner-photo$/, "حذف صورة صاحب الموقع"],
  ["POST", /^\/hero-image$/, "تغيير صورة الهاتف في أول الموقع"],
  ["PUT", /^\/hero-image$/, "تغيير صورة الهاتف في أول الموقع"],
  ["DELETE", /^\/hero-image$/, "حذف صورة الهاتف في أول الموقع"],
  ["PUT", /^\/seo$/, "تعديل إعدادات السيو"],
  ["PUT", /^\/banner$/, "تعديل شريط الإعلان"],
  ["POST", /^\/bulk-price$/, (req) => (req.body?.dry === true ? null : "تعديل أسعار جماعي بنسبة " + String(req.body?.percent) + "%" + (req.body?.brand ? " (" + String(req.body.brand) + ")" : ""))],
  ["POST", /^\/bulk-price\/undo$/, "تراجع عن آخر تعديل جماعي للأسعار"],
  ["PUT", /^\/featured$/, "تغيير «اختيار المدير» في الصفحة الرئيسية"],
  ["DELETE", /^\/chats\/[^/]+$/, "حذف محادثة من الرسائل"],
  ["PUT", /^\/community\/experiences\/[^/]+$/, (req) => "مجتمع: " + ({ approve: "موافقة على تجربة", reject: "رفض تجربة", hide: "إخفاء تجربة", restore: "إرجاع تجربة", verify: "توثيق مالك موبايل", rejectProof: "رفض إثبات ملكية", unverify: "إلغاء توثيق" })[req.body?.action] || "تعديل تجربة"],
  ["DELETE", /^\/community\/experiences\/[^/]+$/, "مجتمع: حذف تجربة"],
  ["POST", /^\/community\/replies$/, "مجتمع: رد من فريق الموقع"],
  ["PUT", /^\/community\/replies\/[^/]+$/, "مجتمع: إخفاء/إرجاع رد"],
  ["DELETE", /^\/community\/replies\/[^/]+$/, "مجتمع: حذف رد"],
  ["PUT", /^\/community\/reports$/, (req) => "مجتمع: معالجة بلاغ (" + ({ dismiss: "تجاهل", hide: "إخفاء", delete: "حذف", block: "حظر الكاتب" })[req.body?.action] + ")"],
  ["PUT", /^\/community\/users\/[^/]+$/, (req) => "مجتمع: " + ({ block: "حظر حساب", unblock: "فك حظر حساب", purge: "مسح محتوى حساب" })[req.body?.action]],
  ["PUT", /^\/community\/config$/, "مجتمع: تعديل الإعدادات"],
  ["POST", /^\/market\/links\/check$/, "مركز السوق: فحص روابط المصدر"],
];
app.use("/api/admin", (req, res, next) => {
  if (req.method === "GET") return next();
  const sub = req.path; // لازم نقراه دلوقتي: Express بيرجّع المسار الكامل بعد ما الطلب يعدّي
  res.on("finish", () => {
    if (res.statusCode >= 400) return;
    const hit = AUDIT_LABELS.find(([m, re]) => m === req.method && re.test(sub));
    if (!hit) return;
    let what;
    try { what = typeof hit[2] === "function" ? hit[2](req) : hit[2]; } catch { return; }
    if (!what) return;
    meta.updateOne(
      { _id: "auditLog" },
      { $push: { items: { $each: [{ at: new Date(), ip: String(req.ip || ""), what: String(what).replace(/\s+/g, " ").trim().slice(0, 140) }], $position: 0, $slice: 40 } } },
      { upsert: true }
    ).catch(() => {});
  });
  next();
});

/* ---------- إحصائيات الزوار (عدّادات مجمّعة بدون أي بيانات شخصية) ----------
   الواجهة بتبعت أحداث صغيرة (زيارة، بحث بميزانية، مقارنة، مفضلة...) وبتتجمّع في مستند لكل يوم.
   ما بنخزّنش IP ولا أي معرّف للزائر، والمستندات بتتمسح تلقائيًا بعد 200 يوم. الواجهة بتتجاهل المتصفحات اللي مفعّلة «Do Not Track». */
const trackLimiter = createLimiter(150, 3600 * 1000);
app.post("/api/track", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (!trackLimiter(ipHash(req.ip))) return res.status(204).end();
    const body = req.body || {};
    let byKey = null;
    let brandOf = null;
    if (["cmp", "fav", "share", "alert", "view"].includes(body.t)) byKey = new Map((await publicPhones()).list.map((p) => [keyOf(p), p]));
    if (body.t === "search" && body.br) { const bs = new Map((await publicPhones()).list.map((p) => [p.brand, p.brand])); brandOf = (b) => bs.get(b) || null; }
    const u = analytics.eventUpdate(body, (k) => (byKey ? byKey.get(k) : null), new Date(), brandOf);
    if (!u) return res.status(204).end();
    const upd = { $inc: u.inc, $setOnInsert: { at: new Date() } };
    if (Object.keys(u.set).length) upd.$set = u.set;
    await stats.updateOne({ _id: analytics.dayKey() }, upd, { upsert: true });
  } catch { /* الإحصائيات مش حرجة: نتجاهل أي خطأ */ }
  res.status(204).end();
});

app.get("/api/admin/analytics", requireAdmin, async (req, res, next) => {
  try {
    const days = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
    const from = analytics.dayKey(new Date(Date.now() - (days * 2 - 1) * 864e5)); // ضعف المدة عشان نقارن بالفترة اللي قبلها
    res.json(analytics.summarize(await stats.find({ _id: { $gte: from } }).toArray(), days));
  } catch (e) { next(e); }
});

/* ---------- نظرة عامة: أرقام + جودة البيانات + آخر نشاط ---------- */
const daysSince = (d) => (d ? (Date.now() - new Date(d).getTime()) / 864e5 : Infinity);
app.get("/api/admin/overview", requireAdmin, async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 7 * 864e5);
    const [list, openReports, bulkDoc, feat, audit, hist] = await Promise.all([
      phones.find({}).limit(2000).toArray(),
      reports.countDocuments({ status: "open" }),
      meta.findOne({ _id: "lastBulk" }, { projection: { items: 0 } }),
      meta.findOne({ _id: "featured" }),
      meta.findOne({ _id: "auditLog" }),
      priceHistory.find({ at: { $gt: since } }).sort({ at: -1 }).limit(400).toArray(),
    ]);
    const lite = (p) => ({ id: String(p._id), brand: p.brand, name: p.name });
    const group = (id, label, hint, pred) => {
      const g = list.filter(pred);
      return { id, label, hint, count: g.length, items: g.slice(0, 30).map(lite) };
    };
    const quality = [
      group("stale", "سعر قديم (أكتر من 30 يوم)", "راجع السعر من المصدر وحدّثه", (p) => daysSince(p.priceDate) > 30),
      group("noCpu", "من غير معالج", "المعالج بيدخل في التقييم بـ 30%", (p) => !p.cpu),
      group("unknownCpu", "معالج مش متعرّف في الجدول", "اتكتب بشكل مختلف أو جديد، فمش بيتحسب في التقييم", (p) => !!p.cpu && chipScore(p.cpu) === null),
      group("noCamera", "من غير كاميرا", "الكاميرا بتدخل في التقييم بـ 15%", (p) => !Number.isFinite(p.camera)),
      group("noImage", "من غير صورة", "الكارت بيعرض رسمة بديلة", (p) => !/^https:\/\//.test(p.image || "")),
      group("noUrl", "من غير رابط مصدر", "الزائر مش هيقدر يتأكد من السعر", (p) => !/^https:\/\//.test(p.url || "")),
    ];
    const byKey = new Map(list.map((p) => [p.key, p]));
    const moved = hist.filter((h) => h.prev != null && h.prev !== h.price);
    const prices = list.map((p) => p.price).filter(Number.isFinite);
    const a = audit?.items || [];
    res.json({
      totals: {
        phones: list.length, brands: new Set(list.map((p) => p.brand)).size, openReports,
        avg: prices.length ? Math.round(prices.reduce((x, y) => x + y, 0) / prices.length) : 0,
        min: prices.length ? Math.min(...prices) : 0, max: prices.length ? Math.max(...prices) : 0,
      },
      quality, issues: quality.reduce((n, g) => n + g.count, 0),
      week: {
        drops: moved.filter((h) => h.price < h.prev).length, rises: moved.filter((h) => h.price > h.prev).length,
        added: hist.filter((h) => h.prev == null).length,
        recent: moved.slice(0, 6).map((h) => ({ at: h.at, name: byKey.get(h.key)?.name || "", brand: byKey.get(h.key)?.brand || "", from: h.prev, to: h.price })).filter((x) => x.name),
      },
      lastBulk: bulkDoc ? { at: bulkDoc.at, percent: bulkDoc.percent, brand: bulkDoc.brand || "", count: bulkDoc.count || 0 } : null,
      featured: feat?.key ? { name: byKey.get(feat.key) ? byKey.get(feat.key).brand + " " + byKey.get(feat.key).name : "(اتحذف)" } : null,
      audit: a.map((x) => ({ at: x.at, what: x.what, ip: x.ip })),
    });
  } catch (e) { next(e); }
});

/* ---------- تعديل أسعار جماعي بنسبة (مع معاينة وتراجع) ----------
   مفيد لما سعر الدولار يتغيّر: زوّد أو قلّل أسعار شركة كاملة (أو كل الموبايلات) بنسبة، من غير ما تعدّل موبايل موبايل.
   بيتسجّل في سجل الأسعار، وبيتحفظ نسخة تتيح «التراجع» عن آخر عملية (للموبايلات اللي سعرها لسه زي ما اتغيّر). */
app.post("/api/admin/bulk-price", requireAdmin, async (req, res, next) => {
  try {
    const r = bulk.normalizeOptions(req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    const list = await phones.find({}, { projection: { key: 1, brand: 1, name: 1, price: 1, prevPrice: 1, priceChangedAt: 1, priceDate: 1 } }).limit(5000).toArray();
    if (r.opts.brand && !list.some((p) => p.brand === r.opts.brand)) return res.status(400).json({ error: "الشركة دي مش موجودة" });
    const plan = bulk.planAdjust(list, r.opts);
    const summary = {
      matched: list.filter((p) => !r.opts.brand || p.brand === r.opts.brand).length,
      changed: plan.items.length, skipped: plan.skipped, percent: r.opts.percent,
      sumOld: plan.items.reduce((a, i) => a + i.old, 0), sumNew: plan.items.reduce((a, i) => a + i.next, 0),
      sample: plan.items.slice(0, 8).map(({ brand, name, old, next }) => ({ brand, name, old, next })),
    };
    if (req.body?.dry === true) return res.json({ dry: true, ...summary });
    if (!plan.items.length) return res.status(400).json({ error: "مفيش موبايل هيتغيّر سعره بالإعدادات دي" });
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const cur = new Map(list.map((p) => [p.key, p]));
    const snapshot = plan.items.map((i) => {
      const p = cur.get(i.key);
      return { key: i.key, old: i.old, next: i.next, pp: p.prevPrice ?? null, pa: p.priceChangedAt ?? null, pd: p.priceDate ?? null };
    });
    const w = await phones.bulkWrite(
      plan.items.map((i) => ({
        updateOne: {
          filter: { key: i.key, price: i.old },
          update: { $set: { price: i.next, prevPrice: i.old, priceChangedAt: now, updatedAt: now, ...(r.opts.touchDate ? { priceDate: today } : {}) } },
        },
      })),
      { ordered: false }
    );
    await priceHistory.insertMany(plan.items.map((i) => ({ key: i.key, price: i.next, prev: i.old, at: now, src: "bulk" })), { ordered: false })
      .catch((e) => console.error("priceHistory:", e.message));
    await meta.updateOne(
      { _id: "lastBulk" },
      { $set: { at: now, percent: r.opts.percent, brand: r.opts.brand, round: r.opts.round, touchDate: r.opts.touchDate, count: w.modifiedCount, items: snapshot } },
      { upsert: true }
    );
    res.json({ dry: false, ...summary, applied: w.modifiedCount });
  } catch (e) { next(e); }
});

app.get("/api/admin/bulk-price", requireAdmin, async (req, res, next) => {
  try {
    const b = await meta.findOne({ _id: "lastBulk" }, { projection: { items: 0 } });
    res.json({ last: b ? { at: b.at, percent: b.percent, brand: b.brand || "", count: b.count || 0 } : null });
  } catch (e) { next(e); }
});

app.post("/api/admin/bulk-price/undo", requireAdmin, async (req, res, next) => {
  try {
    const b = await meta.findOne({ _id: "lastBulk" });
    if (!b?.items?.length) return res.status(404).json({ error: "مفيش تعديل جماعي تتراجع عنه" });
    const now = new Date();
    const w = await phones.bulkWrite(
      b.items.map((i) => {
        const set = { price: i.old, updatedAt: now }, unset = {};
        if (i.pp != null) set.prevPrice = i.pp; else unset.prevPrice = "";
        if (i.pa != null) set.priceChangedAt = i.pa; else unset.priceChangedAt = "";
        if (b.touchDate) { if (i.pd != null) set.priceDate = i.pd; else unset.priceDate = ""; }
        const update = { $set: set };
        if (Object.keys(unset).length) update.$unset = unset;
        return { updateOne: { filter: { key: i.key, price: i.next }, update } };
      }),
      { ordered: false }
    );
    if (w.modifiedCount) {
      await priceHistory.insertMany(b.items.map((i) => ({ key: i.key, price: i.old, prev: i.next, at: now, src: "undo" })), { ordered: false })
        .catch((e) => console.error("priceHistory:", e.message));
    }
    await meta.deleteOne({ _id: "lastBulk" });
    res.json({ ok: true, restored: w.modifiedCount, skipped: b.items.length - w.modifiedCount });
  } catch (e) { next(e); }
});

/* ---------- «اختيار المدير»: موبايل مميّز بيظهر في الصفحة الرئيسية فوق النتائج مع ملاحظة منك ---------- */
app.get("/api/admin/featured", requireAdmin, async (req, res, next) => {
  try {
    const f = await meta.findOne({ _id: "featured" });
    const p = f?.key ? await phones.findOne({ key: f.key }, { projection: { brand: 1, name: 1, price: 1 } }) : null;
    res.json({ note: f?.note || "", phone: p ? { id: String(p._id), brand: p.brand, name: p.name, price: p.price } : null });
  } catch (e) { next(e); }
});
app.put("/api/admin/featured", requireAdmin, async (req, res, next) => {
  try {
    const id = req.body?.id;
    if (!id) { await meta.deleteOne({ _id: "featured" }); return res.json({ ok: true, phone: null, note: "" }); }
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: "معرّف غير صالح" });
    const note = String(req.body?.note ?? "").replace(/\s+/g, " ").trim();
    if (note.length > 140) return res.status(400).json({ error: "الملاحظة أطول من 140 حرف" });
    const p = await phones.findOne({ _id: new ObjectId(id) }, { projection: { key: 1, brand: 1, name: 1, price: 1 } });
    if (!p) return res.status(404).json({ error: "الموبايل مش موجود" });
    await meta.updateOne({ _id: "featured" }, { $set: { key: p.key, note, at: new Date() } }, { upsert: true });
    res.json({ ok: true, note, phone: { id: String(p._id), brand: p.brand, name: p.name, price: p.price } });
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
// مراقبة تأخّر حلقة الأحداث (علامة إن السيرفر مشغول): بنحتفظ بأعلى تأخّر في آخر دقيقتين
const lagLog = [];
let lagLast = Date.now();
setInterval(() => {
  const now = Date.now();
  lagLog.push([now, Math.max(0, now - lagLast - 500)]);
  lagLast = now;
  while (lagLog.length && now - lagLog[0][0] > 120000) lagLog.shift();
}, 500).unref();

/* ---------- أماكن الاستضافة: منطقة Vercel وبلد قاعدة البيانات ---------- */
const VR = { iad1: ["واشنطن", "US", 38.9, -77], cle1: ["كليفلاند", "US", 41.5, -81.7], sfo1: ["سان فرانسيسكو", "US", 37.8, -122.4], pdx1: ["بورتلاند", "US", 45.5, -122.7],
  fra1: ["فرانكفورت", "DE", 50.1, 8.7], cdg1: ["باريس", "FR", 48.9, 2.4], lhr1: ["لندن", "GB", 51.5, -0.1], dub1: ["دبلن", "IE", 53.3, -6.3], arn1: ["ستوكهولم", "SE", 59.3, 18.1],
  dxb1: ["دبي", "AE", 25.2, 55.3], bom1: ["مومباي", "IN", 19.1, 72.9], sin1: ["سنغافورة", "SG", 1.35, 103.8], hkg1: ["هونغ كونغ", "HK", 22.3, 114.2], hnd1: ["طوكيو", "JP", 35.7, 139.7],
  kix1: ["أوساكا", "JP", 34.7, 135.5], icn1: ["سول", "KR", 37.6, 127], syd1: ["سيدني", "AU", -33.9, 151.2], gru1: ["ساو باولو", "BR", -23.5, -46.6], cpt1: ["كيب تاون", "ZA", -33.9, 18.4] };
const kmBetween = (a, b, c, d) => { const r = (x) => (x * Math.PI) / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return Math.round(12742 * Math.asin(Math.sqrt(h))); };
let locCache = null;
app.get("/api/admin/locations", requireAdmin, async (req, res, next) => {
  try {
    const you = String(req.headers["x-vercel-ip-country"] || "").toUpperCase().slice(0, 2) || null;
    if (locCache && Date.now() - locCache.at < 6 * 36e5) return res.json({ ...locCache.body, you });
    const code = process.env.VERCEL_REGION || process.env.FLY_REGION || "", vr = VR[code];
    const server = { platform: process.env.VERCEL ? "Vercel" : process.env.FLY_REGION ? "Fly.io" : process.env.RENDER ? "Render" : "محلي / استضافة أخرى", region: code, city: vr?.[0] || "", country: vr?.[1] || "", lat: vr?.[2] ?? null, lon: vr?.[3] ?? null };
    let db = null;
    try {
      const h = await dbh.admin().command({ hello: 1 });
      const { address } = await require("dns").promises.lookup(String(h.me || "").split(":")[0]);
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 4000);
      const j = await (await fetch("https://ipwho.is/" + address, { signal: ctl.signal })).json();
      clearTimeout(tm);
      if (j.success) db = { country: j.country_code, city: j.city || "", org: j.connection?.org || j.connection?.isp || "", lat: j.latitude, lon: j.longitude };
    } catch { /* تحديد المكان اختياري: ممكن الاستضافة تمنع الطلب الخارجي */ }
    const km = server.lat != null && db?.lat != null ? kmBetween(server.lat, server.lon, db.lat, db.lon) : null;
    const body = { server, db, km };
    locCache = { at: Date.now(), body };
    res.json({ ...body, you });
  } catch (e) { next(e); }
});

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
      server: {
        uptimeSec: Math.round(process.uptime()), rssBytes: mem.rss, heapBytes: mem.heapUsed, heapTotal: mem.heapTotal, node: process.version,
        lagMs: Math.round(Math.max(0, ...lagLog.map((x) => x[1]))), load1: require("os").loadavg()[0], cpus: require("os").cpus().length || 1,
      },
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
    const _id = new ObjectId(req.params.id);
    const cur = await phones.findOne({ _id }, { projection: { key: 1 } });
    const r = await phones.deleteOne({ _id });
    if (cur) await priceHistory.deleteMany({ key: cur.key }).catch(() => {});
    res.json({ deleted: r.deletedCount });
  } catch (e) { next(e); }
});

app.get("/api/admin/template.csv", requireAdmin, (req, res) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="phones-template.csv"');
  res.send(
    "﻿brand,name,price,ram,storage,cpu,camera,battery,5g,chinese,url,image,date,screen size,refresh rate,panel\n" +
    "samsung,Galaxy A17 5G,19850,8,256,Exynos 1330,50,5000,1,0,https://mobilemasr.com/en/products/show/samsung-galaxy-a17-5g-ram-8-gb-256-gb-blue-new-sn002114,https://example.com/phone.jpg,2026-12-06,6.7,90,Super AMOLED\n"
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
  const [o, p, h, bn, ft] = await Promise.all([
    meta.findOne({ _id: "owner" }),
    meta.findOne({ _id: "ownerPhoto" }, { projection: { at: 1 } }),
    meta.findOne({ _id: "heroImage" }, { projection: { kind: 1, url: 1, at: 1 } }),
    meta.findOne({ _id: "banner" }),
    meta.findOne({ _id: "featured" }),
  ]);
  return {
    // «اختيار المدير»: مفتاح الموبايل + ملاحظة، والواجهة بتدوّر عليه في القائمة
    featured: ft?.key ? { key: ft.key, note: ft.note || "" } : null,
    name: o?.name || OWNER_NAME, bio: o?.bio ?? OWNER_BIO, hasPhoto: !!p, photoV: p?.at ? new Date(p.at).getTime() : 0,
    // صورة شاشة الهاتف في الهيرو: file (مرفوعة) أو url (رابط https) أو فاضي (الافتراضية)
    banner: bn?.on ? bn.text || "" : "",
    hero: h?.kind || "", heroUrl: h?.kind === "url" ? h.url : "", heroV: h?.at ? new Date(h.at).getTime() : 0,
  };
}

let siteCache = { at: 0, body: null };
app.get("/api/site", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30, stale-while-revalidate=120");
    if (!siteCache.body || Date.now() - siteCache.at > 15000) siteCache = { at: Date.now(), body: await ownerInfo() };
    res.json(siteCache.body);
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

/* ---------- السيو: robots و sitemap وصفحات الموبايلات والشركات والميزانيات ---------- */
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

// قائمة الموبايلات للصفحات العامة، مخزّنة دقيقة واحدة عشان ما نضغطش على القاعدة
let phoneCache = { at: 0, list: [], last: null };
async function publicPhones() {
  if (Date.now() - phoneCache.at < 60000) return phoneCache;
  await getDb();
  const [list, m] = await Promise.all([
    phones.find({}, { projection: { _id: 0, key: 0, uploadId: 0 } }).sort({ price: 1 }).limit(2000).toArray(),
    meta.findOne({ _id: "lastUpload" }),
  ]);
  const ok = list.filter((p) => p.name && p.brand && Number.isFinite(p.price) && Number.isFinite(p.ram) && Number.isFinite(p.storage))
    .map((p) => ({ ...p, cpuScore: chipScore(p.cpu) }));
  const last = m?.at && !Number.isNaN(new Date(m.at).getTime()) ? new Date(m.at).toISOString().slice(0, 10) : null;
  phoneCache = { at: Date.now(), list: ok, last };
  return phoneCache;
}
const PAGE_CACHE = "public, max-age=300, s-maxage=600, stale-while-revalidate=86400";
const sendPage = (res, html, status = 200) => res.status(status).type("html").set("Cache-Control", status === 200 ? PAGE_CACHE : "no-store").send(html);

app.get("/robots.txt", (req, res) => {
  const o = siteOrigin(req);
  res.type("text/plain; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(
    ["User-agent: *", "Allow: /", "Disallow: /admin", "Disallow: /api/", o ? `Sitemap: ${o}/sitemap.xml` : ""].filter(Boolean).join("\n") + "\n"
  );
});

app.get("/sitemap.xml", async (req, res, next) => {
  try {
    const { list, last } = await publicPhones();
    res.type("application/xml; charset=utf-8").set("Cache-Control", "public, max-age=3600").send(seo.sitemap(siteOrigin(req), list, last));
  } catch (e) { next(e); }
});

// مجتمع التجارب ومركز السوق: مسارات منفصلة في lib/ بتستخدم نفس الجلسة والقاعدة
const community = communityRoutes.mount({ app, requireAdmin, getDb, ipHash, safeEq, publicPhones, keyOf, db: () => dbh });
marketRoutes.mount({ app, requireAdmin, keyOf, chipScore, db: () => dbh });

app.get("/phone/:slug", async (req, res, next) => {
  try {
    const { list } = await publicPhones();
    const p = list.find((x) => seo.phoneSlug(x) === req.params.slug);
    let pts = [];
    if (p) { try { pts = history.toPoints(await priceHistory.find({ key: keyOf(p) }, { projection: { at: 1, price: 1 } }).sort({ at: 1 }).limit(200).toArray(), p.price); } catch { /* الرسم اختياري */ } }
    let cm = null;
    if (p) { try { cm = await community.summary(keyOf(p)); } catch { /* التقييم اختياري في الصفحة */ } }
    sendPage(res, p ? seo.phonePage(siteOrigin(req), p, list, pts, cm) : seo.notFoundPage(siteOrigin(req)), p ? 200 : 404);
  } catch (e) { next(e); }
});
app.get("/advisor", (req, res) => sendPage(res, seo.advisorPage(siteOrigin(req))));
app.get("/brands", async (req, res, next) => {
  try {
    const { list } = await publicPhones();
    sendPage(res, seo.brandsPage(siteOrigin(req), list));
  } catch (e) { next(e); }
});
app.get("/brand/:slug", async (req, res, next) => {
  try {
    const { list } = await publicPhones();
    const g = list.filter((x) => seo.brandSlug(x.brand) === req.params.slug);
    sendPage(res, g.length ? seo.brandPage(siteOrigin(req), g[0].brand, g) : seo.notFoundPage(siteOrigin(req)), g.length ? 200 : 404);
  } catch (e) { next(e); }
});
app.get("/budget/:amount", async (req, res, next) => {
  try {
    const n = Number(req.params.amount);
    if (!seo.BUDGETS.includes(n)) return sendPage(res, seo.notFoundPage(siteOrigin(req)), 404);
    const { list } = await publicPhones();
    sendPage(res, seo.budgetPage(siteOrigin(req), n, list));
  } catch (e) { next(e); }
});

// إعدادات السيو بتتغيّر من لوحة المدير (مخزّنة في meta)، والافتراضي في SEO_DEFAULTS
const SEO_DEFAULTS = {
  title: "أفضل موبايل بسعرك | أفضل موبايل في ميزانيتك بالجنيه المصري",
  description: "اكتب ميزانيتك بالجنيه المصري وشوف أفضل الموبايلات الجديدة في السوق المصري مرتبة بالمعالج والرام والتخزين والكاميرا، بأسعار حقيقية ورابط مصدر لكل موبايل.",
  keywords: "أفضل موبايل, موبايل حسب الميزانية, أسعار الموبايلات في مصر, مقارنة موبايلات, موبايلات جديدة, موبايل بسعر",
  ogImage: "",
};
let seoCache = { at: 0, v: null };
async function seoSettings() {
  if (seoCache.v && Date.now() - seoCache.at < 30000) return seoCache.v;
  const d = await meta.findOne({ _id: "seo" });
  const v = { ...SEO_DEFAULTS, ...Object.fromEntries(Object.entries(d || {}).filter(([k, v]) => k in SEO_DEFAULTS && typeof v === "string" && v)) };
  seoCache = { at: Date.now(), v };
  return v;
}

/* ---------- مظهر الموقع: رسالة التنبيه + اللون الرئيسي ---------- */
let lookCache = { at: 0, v: null };
async function lookSettings() {
  if (lookCache.v && Date.now() - lookCache.at < 15000) return lookCache.v;
  const v = appearance.fromDoc(await meta.findOne({ _id: "appearance" }));
  lookCache = { at: Date.now(), v };
  return v;
}
app.get("/brand.css", async (req, res) => {
  let css = "";
  try { await getDb(); css = appearance.brandCss((await lookSettings()).color); } catch { /* الافتراضي */ }
  res.set("Cache-Control", "public, max-age=0, s-maxage=30").type("css").send(css);
});
app.get("/api/admin/appearance", requireAdmin, async (req, res, next) => {
  try {
    lookCache.v = null;
    res.json({ ...(await lookSettings()), defaults: appearance.DEFAULTS });
  } catch (e) { next(e); }
});
app.put("/api/admin/appearance", requireAdmin, async (req, res, next) => {
  try {
    const r = appearance.validate(req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    await meta.updateOne({ _id: "appearance" }, { $set: r.value }, { upsert: true });
    lookCache.v = null;
    res.json({ ok: true, ...r.value });
  } catch (e) { next(e); }
});

// الصفحة الرئيسية: بنملا __SITE__ وإعدادات السيو والروابط الداخلية قبل ما تتبعت
let indexHtml = null;
app.get(["/", "/index.html"], async (req, res, next) => {
  try {
    if (indexHtml === null) indexHtml = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");
    let cfg = SEO_DEFAULTS, links = "", look = appearance.DEFAULTS;
    try {
      await getDb();
      cfg = await seoSettings();
      look = await lookSettings();
      links = seo.homeLinks((await publicPhones()).list);
    } catch { /* لو القاعدة وقعت نعرض الصفحة بالافتراضي */ }
    const o = siteOrigin(req);
    const img = /^https:\/\/\S+$/.test(cfg.ogImage) ? cfg.ogImage : o + "/og-image.png";
    const html = indexHtml
      .replace(/__SEO_TITLE__/g, () => seo.esc(cfg.title))
      .replace(/__SEO_DESC__/g, () => seo.esc(cfg.description))
      .replace(/__SEO_KEYWORDS__/g, () => seo.esc(cfg.keywords))
      .replace(/__SEO_IMAGE__/g, () => seo.esc(img))
      .replace("<!--SEO_LINKS-->", () => links)
      .replace("<!--PRICE_NOTE-->", () => appearance.noteHtml(look))
      .replace(/__SITE__/g, () => o);
    res.set("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=60").type("html").send(html);
  } catch (e) { next(e); }
});

app.get("/api/admin/seo", requireAdmin, async (req, res, next) => {
  try {
    const { list } = await publicPhones();
    const brands = new Set(list.map((p) => p.brand)).size;
    res.json({ ...(await seoSettings()), defaults: SEO_DEFAULTS, site: siteOrigin(req), siteFromEnv: !!process.env.SITE_URL, pages: 1 + seo.BUDGETS.length + brands + list.length, phones: list.length, brands });
  } catch (e) { next(e); }
});
app.put("/api/admin/seo", requireAdmin, async (req, res, next) => {
  try {
    const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    const set = { title: clean(req.body?.title, 120), description: clean(req.body?.description, 320), keywords: clean(req.body?.keywords, 300), ogImage: clean(req.body?.ogImage, 500) };
    if (set.ogImage && !/^https:\/\/\S+$/i.test(set.ogImage)) return res.status(400).json({ error: "رابط صورة المشاركة لازم يبدأ بـ https://" });
    await meta.updateOne({ _id: "seo" }, { $set: set }, { upsert: true });
    res.json({ ok: true, ...(await seoSettings()) });
  } catch (e) { next(e); }
});

/* ---------- شريط إعلان أعلى الموقع + نسخة احتياطية ---------- */
app.put("/api/admin/banner", requireAdmin, async (req, res, next) => {
  try {
    const text = String(req.body?.text ?? "").replace(/\s+/g, " ").trim();
    if (text.length > 160) return res.status(400).json({ error: "نص الإعلان أطول من 160 حرف" });
    const on = !!req.body?.on && !!text;
    await meta.updateOne({ _id: "banner" }, { $set: { text, on, at: new Date() } }, { upsert: true });
    res.json({ ok: true, text, on });
  } catch (e) { next(e); }
});
app.get("/api/admin/banner", requireAdmin, async (req, res, next) => {
  try { const b = await meta.findOne({ _id: "banner" }); res.json({ text: b?.text || "", on: !!b?.on }); } catch (e) { next(e); }
});
app.get("/api/admin/backup.json", requireAdmin, async (req, res, next) => {
  try {
    const [list, owner, seoDoc, banner, last, maintDoc, featDoc, lookDoc] = await Promise.all([
      phones.find({}, { projection: { _id: 0, key: 0, uploadId: 0 } }).limit(5000).toArray(),
      meta.findOne({ _id: "owner" }), meta.findOne({ _id: "seo" }), meta.findOne({ _id: "banner" }), meta.findOne({ _id: "lastUpload" }), meta.findOne({ _id: "maintenance" }), meta.findOne({ _id: "featured" }), meta.findOne({ _id: "appearance" }),
    ]);
    const strip = (d) => (d ? Object.fromEntries(Object.entries(d).filter(([k]) => k !== "_id")) : null);
    res.setHeader("Content-Disposition", `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({ exportedAt: new Date(), phones: list, owner: strip(owner), seo: strip(seoDoc), banner: strip(banner), maintenance: strip(maintDoc), featured: strip(featDoc), appearance: strip(lookDoc), lastUpload: strip(last) });
  } catch (e) { next(e); }
});

/* ---------- الرسائل: الزائر يكتب اسمه ويراسل المدير (نص / صورة / رسالة صوتية) ----------
   - الزائر مش بيسجّل دخول: بيبدأ محادثة باسمه فياخد معرّف + سر عشوائي بيتخزّن في متصفحه (والسيرفر بيحتفظ بالبصمة بس).
   - المدير بيشوف كل المحادثات من لوحة المدير ويرد بنفس الأنواع.
   - التحديث بالاستعلام الدوري (polling) عشان يشتغل على Vercel من غير WebSocket.
   - الملفات (صور وصوت) محفوظة في MongoDB مع الرسالة، ورابط كل ملف موقّع (HMAC) فينفع في <img> و<audio>. */
const chatStartLimiter = createLimiter(6, 3600 * 1000);
const chatSendLimiter = createLimiter(40, 600 * 1000);
const chatFileLimiter = createLimiter(15, 3600 * 1000);
const chatUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: chat.LIMITS.fileMax, files: 1, fields: 6, fieldSize: 8 * 1024 } });
const chatFile = (req, res, next) =>
  chatUpload.single("file")(req, res, (e) => {
    if (!e) return next();
    if (e instanceof multer.MulterError) return res.status(400).json({ error: e.code === "LIMIT_FILE_SIZE" ? "الملف أكبر من 3 ميجا" : "مشكلة في رفع الملف" });
    next(e);
  });
const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const fileTok = (mid) => sign("chatfile|" + mid).slice(0, 24);
const noStore = (res) => res.setHeader("Cache-Control", "no-store");

const chatMsgOut = (m) => ({
  n: m.n, from: m.from, type: m.type, text: m.text || "", at: m.at, dur: m.dur || 0,
  url: m.type === "text" ? null : `/api/chat/file/${m._id}?t=${fileTok(String(m._id))}`,
});

// يحفظ رسالة جديدة في محادثة ويحدّث عدّادات غير المقروء
async function chatSave(c, from, built) {
  const upd = await chats.findOneAndUpdate({ _id: c._id }, { $inc: { seq: 1 } }, { returnDocument: "after", projection: { seq: 1 } });
  if (!upd) return null;
  const at = new Date();
  const doc = { cid: c._id, n: upd.seq, from, at, ...built.doc };
  if (built.bin) doc.bin = new Binary(built.bin);
  await chatMsgs.insertOne(doc);
  await chats.updateOne(
    { _id: c._id },
    { $set: { last: at, lastText: chat.previewOf(built.doc), lastFrom: from, ...(from === "v" ? { arch: false } : {}) }, $inc: from === "v" ? { unA: 1 } : { unV: 1 } }
  );
  return doc;
}

async function chatAuth(req, res, next) {
  try {
    const id = req.params.cid;
    const secret = String(req.headers["x-chat-secret"] || "");
    const c = ObjectId.isValid(id) && secret ? await chats.findOne({ _id: new ObjectId(id) }) : null;
    if (!c || !safeEq(sha256(secret), c.sh)) return res.status(404).json({ error: "المحادثة مش موجودة", gone: true });
    req.chat = c;
    next();
  } catch (e) { next(e); }
}

// بداية محادثة: الزائر بيكتب اسمه
app.post("/api/chat/start", async (req, res, next) => {
  try {
    noStore(res);
    if (chat.cleanName(req.body?.website)) return res.json({ ok: true }); // حقل مخفي ضد الروبوتات
    const name = chat.cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: "اكتب اسمك (من " + chat.LIMITS.nameMin + " لـ " + chat.LIMITS.nameMax + " حرف)" });
    const ih = ipHash(req.ip);
    if (!chatStartLimiter(ih)) return res.status(429).json({ error: "محاولات كتير، جرّب بعد ساعة" });
    if ((await chats.estimatedDocumentCount()) >= 3000) return res.status(503).json({ error: "الرسائل مش متاحة حاليًا، جرّب بعد شوية" });
    const secret = crypto.randomBytes(24).toString("hex");
    const now = new Date();
    const r = await chats.insertOne({ name, sh: sha256(secret), ih, at: now, last: now, lastText: "", lastFrom: "", seq: 0, unA: 0, unV: 0, aSeen: 0, vSeen: 0 });
    res.status(201).json({ ok: true, cid: String(r.insertedId), secret, name });
  } catch (e) { next(e); }
});

// رسائل المحادثة للزائر (after = رقم آخر رسالة معروفة، open=1 يعني الزائر فاتح النافذة فنعتبرها مقروءة)
app.get("/api/chat/:cid/messages", chatAuth, async (req, res, next) => {
  try {
    noStore(res);
    const c = req.chat;
    const after = Math.max(0, parseInt(req.query.after, 10) || 0);
    const list = await chatMsgs.find({ cid: c._id, n: { $gt: after } }, { projection: { bin: 0 } }).sort({ n: 1 }).limit(100).toArray();
    const open = req.query.open === "1";
    // الزائر شاف كل الرسائل لحد after (اللي عرضها قبل كده) وآخر رسالة رجعت دلوقتي
    const seenTo = Math.min(Math.max(after, list.length ? list[list.length - 1].n : 0), c.seq || 0);
    if (open && (c.unV || seenTo > (c.vSeen || 0))) await chats.updateOne({ _id: c._id }, { $set: { unV: 0 }, $max: { vSeen: seenTo } });
    res.json({ name: c.name, messages: list.map(chatMsgOut), unread: open ? 0 : c.unV || 0, adminSeen: c.aSeen || 0 });
  } catch (e) { next(e); }
});

app.post("/api/chat/:cid/messages", chatAuth, chatFile, async (req, res, next) => {
  try {
    noStore(res);
    const c = req.chat;
    const ih = ipHash(req.ip);
    if (!chatSendLimiter(ih)) return res.status(429).json({ error: "بعتّ رسائل كتير، استنى شوية" });
    if ((c.seq || 0) >= chat.LIMITS.maxMsgsPerChat) return res.status(400).json({ error: "المحادثة وصلت للحد الأقصى من الرسائل" });
    const built = chat.buildMessage({ text: req.body?.text, file: req.file, dur: req.body?.dur });
    if (built.error) return res.status(400).json({ error: built.error });
    if (built.bin && !chatFileLimiter(ih)) return res.status(429).json({ error: "رفعت ملفات كتير، جرّب بعد ساعة" });
    const m = await chatSave(c, "v", built);
    res.status(201).json({ ok: true, message: chatMsgOut(m) });
  } catch (e) { next(e); }
});

// ملف الرسالة (صورة أو صوت): الرابط موقّع، وبندعم Range عشان Safari
app.get("/api/chat/file/:mid", async (req, res, next) => {
  try {
    const mid = req.params.mid;
    if (!ObjectId.isValid(mid) || !safeEq(String(req.query.t || ""), fileTok(mid))) return res.status(404).end();
    const m = await chatMsgs.findOne({ _id: new ObjectId(mid) }, { projection: { bin: 1, mime: 1 } });
    if (!m?.bin) return res.status(404).end();
    const buf = Buffer.from(m.bin.buffer);
    res.setHeader("Content-Type", m.mime || "application/octet-stream");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("Content-Disposition", "inline");
    const rg = chat.parseRange(req.headers.range, buf.length);
    if (rg?.bad) { res.setHeader("Content-Range", `bytes */${buf.length}`); return res.status(416).end(); }
    if (rg) {
      res.status(206).setHeader("Content-Range", `bytes ${rg.start}-${rg.end}/${buf.length}`);
      res.setHeader("Content-Length", rg.end - rg.start + 1);
      return res.end(buf.subarray(rg.start, rg.end + 1));
    }
    res.setHeader("Content-Length", buf.length);
    res.end(buf);
  } catch (e) { next(e); }
});

/* ----- جهة المدير ----- */
const adminChatId = (req, res) => {
  if (!ObjectId.isValid(req.params.id)) { res.status(400).json({ error: "معرّف غير صالح" }); return null; }
  return new ObjectId(req.params.id);
};

app.get("/api/admin/chats/unread", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const r = await chats.aggregate([{ $group: { _id: null, unread: { $sum: "$unA" }, chats: { $sum: { $cond: [{ $gt: ["$unA", 0] }, 1, 0] } } } }]).toArray();
    res.json({ unread: r[0]?.unread || 0, chats: r[0]?.chats || 0 });
  } catch (e) { next(e); }
});

app.get("/api/admin/chats", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const list = await chats.find({ seq: { $gt: 0 } }, { projection: { sh: 0, ih: 0 } }).sort({ last: -1 }).limit(200).toArray();
    res.json({
      unread: list.reduce((a, c) => a + (c.unA || 0), 0),
      items: list.map((c) => ({ id: String(c._id), name: c.name, at: c.at, last: c.last, lastText: c.lastText || "", lastFrom: c.lastFrom || "", unread: c.unA || 0, total: c.seq || 0, arch: !!c.arch })),
    });
  } catch (e) { next(e); }
});

app.get("/api/admin/chats/:id/messages", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const _id = adminChatId(req, res);
    if (!_id) return;
    const c = await chats.findOne({ _id }, { projection: { sh: 0, ih: 0 } });
    if (!c) return res.status(404).json({ error: "المحادثة مش موجودة", gone: true });
    const after = Math.max(0, parseInt(req.query.after, 10) || 0);
    const list = await chatMsgs.find({ cid: _id, n: { $gt: after } }, { projection: { bin: 0 } }).sort({ n: 1 }).limit(200).toArray();
    const seenTo = Math.min(Math.max(after, list.length ? list[list.length - 1].n : 0), c.seq || 0);
    if (req.query.open === "1" && (c.unA || seenTo > (c.aSeen || 0))) await chats.updateOne({ _id }, { $set: { unA: 0 }, $max: { aSeen: seenTo } });
    res.json({ id: String(_id), name: c.name, at: c.at, messages: list.map(chatMsgOut), visitorSeen: c.vSeen || 0 });
  } catch (e) { next(e); }
});

app.post("/api/admin/chats/:id/messages", requireAdmin, chatFile, async (req, res, next) => {
  try {
    noStore(res);
    const _id = adminChatId(req, res);
    if (!_id) return;
    const c = await chats.findOne({ _id }, { projection: { seq: 1 } });
    if (!c) return res.status(404).json({ error: "المحادثة مش موجودة (يمكن اتحذفت)", gone: true });
    if ((c.seq || 0) >= chat.LIMITS.maxMsgsPerChat) return res.status(400).json({ error: "المحادثة وصلت للحد الأقصى من الرسائل" });
    const built = chat.buildMessage({ text: req.body?.text, file: req.file, dur: req.body?.dur });
    if (built.error) return res.status(400).json({ error: built.error });
    const m = await chatSave(c, "a", built);
    res.status(201).json({ ok: true, message: chatMsgOut(m) });
  } catch (e) { next(e); }
});

app.delete("/api/admin/chats/:id", requireAdmin, async (req, res, next) => {
  try {
    const _id = adminChatId(req, res);
    if (!_id) return;
    await chatMsgs.deleteMany({ cid: _id });
    const r = await chats.deleteOne({ _id });
    if (!r.deletedCount) return res.status(404).json({ error: "المحادثة مش موجودة" });
    res.json({ ok: true });
  } catch (e) { next(e); }
});


/* ---------- تاريخ سعر موبايل (عام): بيرسم المنحنى في كارت الموبايل ---------- */
// المفتاح بيتركّب من بيانات عامة (الشركة|الاسم|الرام|التخزين)، فمفيش حاجة سرية. بنقبل بس موبايل موجود فعلًا في القائمة.
app.get("/api/history", async (req, res, next) => {
  try {
    const k = String(req.query.k || "").trim().toLowerCase().slice(0, 200);
    const { list } = await publicPhones();
    const p = k ? list.find((x) => keyOf(x) === k) : null;
    if (!p) return res.status(404).json({ error: "الموبايل مش موجود" });
    const rows = await priceHistory.find({ key: k }, { projection: { at: 1, price: 1 } }).sort({ at: 1 }).limit(200).toArray();
    const points = history.toPoints(rows, p.price);
    res.setHeader("Cache-Control", "public, max-age=120, s-maxage=300, stale-while-revalidate=600");
    res.json({ points, stats: history.stats(points) });
  } catch (e) { next(e); }
});

/* ---------- إشعارات المدير: أرقام خفيفة (رسائل جديدة + بلاغات مفتوحة) بيسألها المتصفح كل شوية ---------- */
app.get("/api/admin/notify", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const [u, open] = await Promise.all([
      chats.aggregate([{ $group: { _id: null, unread: { $sum: "$unA" }, chats: { $sum: { $cond: [{ $gt: ["$unA", 0] }, 1, 0] } } } }]).toArray(),
      reports.countDocuments({ status: "open" }),
    ]);
    const cm = await community.pending().catch(() => ({ pending: 0, reports: 0, proofs: 0 })); // تجارب بانتظار المراجعة + بلاغات مجتمع
    res.json({ unread: u[0]?.unread || 0, chats: u[0]?.chats || 0, reports: open, community: cm.pending + cm.reports + cm.proofs });
  } catch (e) { next(e); }
});

/* ---------- ردود سريعة جاهزة للدردشة ---------- */
const QR_DEFAULT = ["أهلًا بيك 👋 إزاي أقدر أساعدك؟", "هراجع السعر وأرد عليك في أقرب وقت.", "شكرًا لتواصلك معانا 🙏"];
app.get("/api/admin/quick-replies", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const d = await meta.findOne({ _id: "quickReplies" });
    res.json({ items: Array.isArray(d?.items) ? d.items : QR_DEFAULT });
  } catch (e) { next(e); }
});
app.put("/api/admin/quick-replies", requireAdmin, async (req, res, next) => {
  try {
    const raw = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!raw) return res.status(400).json({ error: "الشكل غير صالح" });
    const items = [...new Set(raw.map((t) => String(t ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean))].slice(0, 20);
    await meta.updateOne({ _id: "quickReplies" }, { $set: { items, at: new Date() } }, { upsert: true });
    res.json({ ok: true, items });
  } catch (e) { next(e); }
});

/* ---------- أرشفة محادثة + بحث في نصوص الرسائل ---------- */
app.put("/api/admin/chats/:id/archive", requireAdmin, async (req, res, next) => {
  try {
    const _id = adminChatId(req, res);
    if (!_id) return;
    const r = await chats.updateOne({ _id }, { $set: { arch: !!req.body?.archived } });
    if (!r.matchedCount) return res.status(404).json({ error: "المحادثة مش موجودة" });
    res.json({ ok: true, archived: !!req.body?.archived });
  } catch (e) { next(e); }
});
app.get("/api/admin/chats-search", requireAdmin, async (req, res, next) => {
  try {
    noStore(res);
    const q = String(req.query.q ?? "").trim().slice(0, 60);
    if (q.length < 2) return res.json({ items: [] });
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const msgs = await chatMsgs.find({ text: re }, { projection: { cid: 1, text: 1, at: 1 }, maxTimeMS: 3000 }).sort({ at: -1 }).limit(80).toArray();
    const seen = new Map();
    for (const m of msgs) if (!seen.has(String(m.cid))) seen.set(String(m.cid), { id: String(m.cid), snippet: String(m.text).replace(/\s+/g, " ").slice(0, 120), at: m.at });
    res.json({ items: [...seen.values()] });
  } catch (e) { next(e); }
});

/* ---------- الملفات الثابتة ---------- */
// no-cache: المتصفح يتأكد من النسخة الجديدة في كل مرة (بيستخدم ETag فمفيش تحميل زيادة لو مفيش تغيير)
app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"],
  setHeaders: (res, file) => {
    const ext = path.extname(file);
    // ملفات الواجهة بتتحمّل بـ ?v=رقم: لو غيّرت ملف زوّد الرقم في HTML. بدون رقم: المتصفح يتأكد بـ ETag.
    if (/\.(html)$/.test(ext)) res.setHeader("Cache-Control", "no-cache");
    else if (/\.(js|css)$/.test(ext)) {
      const versioned = !!(res.req && res.req.query && res.req.query.v);
      res.setHeader("Cache-Control", versioned ? "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=86400" : "no-cache");
    }
    else res.setHeader("Cache-Control", "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400");
  },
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
