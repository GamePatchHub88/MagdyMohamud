"use strict";
// مسارات مجتمع التجارب: واجهة الزائر (/api/community/*) وواجهة المدير (/api/admin/community/*).
// الهوية: ملف تعريف خفيف (اسم + سرّ عشوائي في متصفح الزائر، والسيرفر بيحتفظ ببصمة السرّ بس) زي نظام الرسائل.
// شارة «مالك موثّق» ما بتتمنحش غير بعد ما المدير يراجع إثبات ملكية (صورة) بنفسه.
// الاعتماديات بتتحقن من server.js (ctx) عشان ما نكرّرش الجلسة والاتصال بالقاعدة.

const crypto = require("crypto");
const multer = require("multer");
const { ObjectId, Binary } = require("mongodb");
const C = require("./community");
const chat = require("./chat");
const { createLimiter } = require("./reports");

const DAY = 864e5;
const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");
const IMG_OK = new Set(["image/jpeg", "image/png", "image/webp"]);
const SORTS = { newest: { at: -1 }, helpful: { lk: -1, at: -1 }, high: { overall: -1, at: -1 }, low: { overall: 1, at: -1 } };
const oid = (v) => (ObjectId.isValid(v) && String(v).length === 24 ? new ObjectId(String(v)) : null);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const int = (v, d, lo, hi) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// الفهارس (بتتعمل مرة في الخلفية). كل فهرس لوحده: لو واحد فشل (مثلًا استضافة بتمنع TTL) الباقي يكمّل.
function ensureIndexes(db) {
  const x = (col, spec, opt) => db.collection(col).createIndex(spec, opt).catch((e) => console.error("community index " + col + ":", e.message));
  return Promise.all([
    x("cmUsers", { sh: 1 }), x("cmUsers", { ih: 1, at: -1 }), x("cmUsers", { status: 1 }),
    x("cmExp", { uid: 1, key: 1 }, { unique: true }),                 // تجربة واحدة لكل مستخدم لكل موبايل (حتى مع السباق)
    x("cmExp", { key: 1, status: 1, at: -1 }), x("cmExp", { key: 1, status: 1, lk: -1, at: -1 }), x("cmExp", { key: 1, status: 1, overall: -1, at: -1 }),
    x("cmExp", { status: 1, at: -1 }), x("cmExp", { fp: 1, at: -1 }), x("cmExp", { uid: 1, at: -1 }), x("cmExp", { ih: 1, at: -1 }),
    x("cmReplies", { eid: 1, status: 1, at: 1 }), x("cmReplies", { uid: 1, at: -1 }), x("cmReplies", { status: 1, at: -1 }),
    x("cmLikes", { eid: 1, uid: 1 }, { unique: true }),               // إعجاب واحد لكل مستخدم لكل تجربة: مفيش تلاعب بالعدّاد
    x("cmLikes", { uid: 1, at: -1 }),
    x("cmReports", { tid: 1, uid: 1 }, { unique: true }), x("cmReports", { status: 1, at: -1 }),
    x("cmProofs", { at: 1 }, { expireAfterSeconds: 60 * DAY / 1000 }), // إثبات غير مراجَع بيتمسح بعد 60 يوم
    x("cmReports", { doneAt: 1 }, { expireAfterSeconds: 90 * DAY / 1000 }),
  ]);
}

function mount(ctx) {
  const { app, requireAdmin, getDb, ipHash, safeEq, publicPhones, keyOf, setCacheBust } = ctx;
  let cols = null;
  const c = () => {
    if (!cols) { const d = ctx.db(); const g = (n) => d.collection(n); cols = { users: g("cmUsers"), exp: g("cmExp"), replies: g("cmReplies"), likes: g("cmLikes"), reports: g("cmReports"), proofs: g("cmProofs"), meta: g("meta") }; }
    return cols;
  };
  const profileLim = createLimiter(6, 3600e3), postLim = createLimiter(10, 3600e3), editLim = createLimiter(10, 24 * 3600e3),
    likeLim = createLimiter(60, 3600e3), likeIpLim = createLimiter(200, 3600e3), replyLim = createLimiter(20, 3600e3),
    reportLim = createLimiter(20, 24 * 3600e3), proofLim = createLimiter(5, 24 * 3600e3);
  const proofUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: chat.LIMITS.fileMax, files: 1, fields: 2, fieldSize: 1024 } });
  const noStore = (res) => res.setHeader("Cache-Control", "no-store");

  /* ---------- إعدادات المجتمع (المدير بيغيّرها) ---------- */
  let cfgCache = { at: 0, v: null };
  async function cfg(force) {
    if (!force && cfgCache.v && Date.now() - cfgCache.at < 15000) return cfgCache.v;
    const d = await c().meta.findOne({ _id: "communityCfg" });
    const v = { premod: d?.premod !== false, autoHide: Math.min(20, Math.max(2, Number(d?.autoHide) || C.LIMITS.autoHideReports)) };
    cfgCache = { at: Date.now(), v };
    return v;
  }

  /* ---------- هوية الزائر ---------- */
  async function authUser(req) {
    const id = oid(req.headers["x-cm-uid"]), secret = String(req.headers["x-cm-secret"] || "");
    if (!id || secret.length < 20 || secret.length > 100) return null;
    const u = await c().users.findOne({ _id: id });
    return u && safeEq(sha256(secret), u.sh) ? u : null;
  }
  const optUser = wrap(async (req, res, next) => { req.cm = await authUser(req); next(); });
  const needUser = wrap(async (req, res, next) => {
    const u = await authUser(req);
    if (!u) return res.status(401).json({ error: "اكتب اسمك الأول عشان تشارك", needProfile: true });
    if (u.status === "blocked") return res.status(403).json({ error: "الحساب ده موقوف عن المشاركة" });
    u.__ih = ipHash(req.ip);
    req.cm = u;
    next();
  });

  /* ---------- أدوات ---------- */
  const phoneByKey = async (k) => {
    k = String(k || "").trim().toLowerCase().slice(0, 200);
    if (!k) return null;
    const { list } = await publicPhones();
    return list.find((p) => keyOf(p) === k) || null;
  };
  const nameOfKey = (k, byKey) => { const p = byKey && byKey.get(k); return p ? `${p.brand} ${p.name} ${p.ram}/${p.storage}` : String(k).split("|").slice(0, 2).join(" ") + " (محذوف)"; };
  const pubExp = (e, o = {}) => ({
    id: String(e._id), name: e.name, verified: !!e.verified, at: e.at, age: C.ageClass(e.at), used: C.usedLabel(e.usedDays), usedDays: e.usedDays,
    ratings: e.ratings, overall: e.overall, recommend: e.recommend, title: e.title || "", text: e.text,
    issues: (e.issues || []).map((t) => ({ tag: t, label: C.ISSUES[t] || t })), issuesText: e.issuesText || "",
    likes: e.lk || 0, replies: e.rc || 0, liked: !!o.liked, mine: !!o.mine, edited: !!e.edited,
    ...(o.mine ? { status: e.status, reason: e.reason || "", proof: e.proof || "none" } : {}),
  });
  const pubReply = (r, o = {}) => ({ id: String(r._id), name: r.admin ? "فريق الموقع" : r.name, admin: !!r.admin, at: r.at, text: r.text, mine: !!o.mine });
  // أعداد الإعجابات والردود الظاهرة بتتحسب من السجلات الفريدة نفسها (الأدق)، والعدّاد المخزّن في التجربة للترتيب بس
  const countBy = async (col, ids, match = {}) => {
    if (!ids.length) return new Map();
    const rows = await col.aggregate([{ $match: { eid: { $in: ids }, ...match } }, { $group: { _id: "$eid", n: { $sum: 1 } } }]).toArray();
    return new Map(rows.map((r) => [String(r._id), r.n]));
  };
  const syncLikes = async (eid) => { const n = await c().likes.countDocuments({ eid }); await c().exp.updateOne({ _id: eid }, { $set: { lk: n } }); return n; };
  const bumpUser = (uid, inc) => c().users.updateOne({ _id: uid }, { $inc: inc }).catch(() => {});

  // ملخصات (مخزّنة 30-60 ثانية): بنحسبها في الذاكرة من تجارب موافَق عليها بس
  const sumCache = new Map();
  let allCache = { at: 0, body: null };
  const dropSummaries = () => { sumCache.clear(); allCache = { at: 0, body: null }; };
  const SUM_PROJ = { overall: 1, ratings: 1, recommend: 1, verified: 1, at: 1, issues: 1, usedDays: 1 };
  async function summaryOf(k) {
    const hit = sumCache.get(k);
    if (hit && Date.now() - hit.at < 30000) return hit.v;
    const items = await c().exp.find({ key: k, status: "approved" }, { projection: SUM_PROJ }).limit(3000).toArray();
    const v = C.summarize(items);
    if (sumCache.size > 500) sumCache.clear();
    sumCache.set(k, { at: Date.now(), v });
    return v;
  }

  /* =================== واجهة الزائر =================== */
  app.post("/api/community/profile", wrap(async (req, res) => {
    noStore(res);
    if (C.cleanLine(req.body?.website, 50)) return res.json({ ok: true });
    const v = C.validateName(req.body?.name);
    if (v.error) return res.status(400).json({ error: v.error });
    const ih = ipHash(req.ip);
    if (!profileLim(ih) || (await c().users.countDocuments({ ih, at: { $gt: new Date(Date.now() - DAY) } })) >= 5) return res.status(429).json({ error: "محاولات كتير من نفس الشبكة، جرّب بكرة" });
    const secret = crypto.randomBytes(24).toString("hex"), now = new Date();
    const r = await c().users.insertOne({ name: v.name, sh: sha256(secret), ih, at: now, last: now, status: "active", n: { exp: 0, appr: 0, rej: 0, rep: 0, dup: 0, hid: 0 } });
    res.status(201).json({ ok: true, uid: String(r.insertedId), secret, name: v.name });
  }));
  app.get("/api/community/me", needUser, (req, res) => { noStore(res); res.json({ name: req.cm.name, trusted: C.isTrusted(req.cm) }); });
  app.put("/api/community/profile", needUser, wrap(async (req, res) => {
    noStore(res);
    const v = C.validateName(req.body?.name);
    if (v.error) return res.status(400).json({ error: v.error });
    await c().users.updateOne({ _id: req.cm._id }, { $set: { name: v.name } });
    res.json({ ok: true, name: v.name });
  }));

  // ملخصات مختصرة لكل الموبايلات (للكروت والمستشار)
  app.get("/api/community/summaries", wrap(async (req, res) => {
    if (!allCache.body || Date.now() - allCache.at > 60000) {
      const items = await c().exp.find({ status: "approved" }, { projection: { ...SUM_PROJ, key: 1 } }).limit(20000).toArray();
      const by = new Map();
      for (const it of items) (by.get(it.key) || by.set(it.key, []).get(it.key)).push(it);
      const out = {};
      for (const [k, arr] of by) out[k] = C.brief(C.summarize(arr));
      allCache = { at: Date.now(), body: out };
    }
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=300");
    res.json(allCache.body);
  }));

  // صفحة تجارب موبايل: ملخص + قائمة بصفحات
  app.get("/api/community/phone", optUser, wrap(async (req, res) => {
    noStore(res);
    const k = String(req.query.k || "").trim().toLowerCase().slice(0, 200);
    const p = await phoneByKey(k);
    if (!p) return res.status(404).json({ error: "الموبايل مش موجود" });
    const q = { key: k, status: "approved" };
    const f = String(req.query.filter || "");
    if (f === "verified") q.verified = true;
    else if (f === "issues") q["issues.0"] = { $exists: true };
    else if (f === "yes") q.recommend = true;
    else if (f === "no") q.recommend = false;
    else if (f === "recent") q.at = { $gt: new Date(Date.now() - C.LIMITS.recentDays * DAY) };
    const sort = SORTS[req.query.sort] || SORTS.newest;
    const limit = int(req.query.limit, 8, 1, 20), page = int(req.query.page, 1, 1, 200);
    const [summary, total] = await Promise.all([summaryOf(k), c().exp.countDocuments(q)]);
    const items = await c().exp.find(q).sort(sort).skip((page - 1) * limit).limit(limit).toArray();
    const ids0 = items.map((e) => e._id);
    const [lc, rcnt] = await Promise.all([countBy(c().likes, ids0), countBy(c().replies, ids0, { status: "approved" })]);
    items.forEach((e) => { e.lk = lc.get(String(e._id)) || 0; e.rc = rcnt.get(String(e._id)) || 0; });
    let liked = new Set(), mine = null;
    if (req.cm) {
      const ids = items.map((e) => e._id);
      if (ids.length) liked = new Set((await c().likes.find({ uid: req.cm._id, eid: { $in: ids } }, { projection: { eid: 1 } }).toArray()).map((l) => String(l.eid)));
      const m = await c().exp.findOne({ uid: req.cm._id, key: k });
      if (m) mine = pubExp(m, { mine: true });
    }
    res.json({ summary, items: items.map((e) => pubExp(e, { liked: liked.has(String(e._id)), mine: !!req.cm && String(e.uid) === String(req.cm._id) })), total, page, pages: Math.max(1, Math.ceil(total / limit)), mine, me: req.cm ? { name: req.cm.name } : null });
  }));

  // نشر تجربة
  app.post("/api/community/experience", needUser, wrap(async (req, res) => {
    noStore(res);
    const u = req.cm;
    const v = C.validateExperience(req.body);
    if (v.spam) return res.json({ ok: true });
    if (v.error) return res.status(400).json({ error: v.error });
    const p = await phoneByKey(req.body?.k);
    if (!p) return res.status(404).json({ error: "الموبايل مش موجود (يمكن اتحدّث). حدّث الصفحة." });
    const k = keyOf(p);
    if (!postLim(String(u._id))) return res.status(429).json({ error: "بعتّ تجارب كتير، جرّب بعد ساعة" });
    const day = new Date(Date.now() - DAY);
    const [mineToday, ipToday, exists] = await Promise.all([
      c().exp.countDocuments({ uid: u._id, at: { $gt: day } }), c().exp.countDocuments({ ih: u.__ih, at: { $gt: day } }), c().exp.findOne({ uid: u._id, key: k }, { projection: { _id: 1 } }),
    ]);
    if (exists) return res.status(409).json({ error: "كتبت تجربة عن الموبايل ده قبل كده. تقدر تعدّلها من مكانها." });
    if (mineToday >= 3 || ipToday >= 8) return res.status(429).json({ error: "وصلت للحد اليومي من التجارب، جرّب بكرة" });
    // نص مكرر (نسخ ولصق) من أي مستخدم في آخر 30 يوم، أو شبه تجاربك السابقة
    const fp = C.fingerprint(v.doc.text);
    const dup = await c().exp.findOne({ fp, at: { $gt: new Date(Date.now() - 30 * DAY) } }, { projection: { _id: 1 } });
    const prev = await c().exp.find({ uid: u._id }, { projection: { text: 1 } }).sort({ at: -1 }).limit(5).toArray();
    if (dup || prev.some((e) => C.similarity(e.text, v.doc.text) > 0.85)) { bumpUser(u._id, { "n.dup": 1 }); return res.status(409).json({ error: "التجربة دي شبه تجربة اتنشرت قبل كده. اكتب تجربتك الشخصية بكلامك." }); }
    const premod = (await cfg()).premod;
    const status = !premod || C.isTrusted(u) ? "approved" : "pending";
    const now = new Date();
    let r;
    try { r = await c().exp.insertOne({ ...v.doc, key: k, uid: u._id, ih: u.__ih, name: u.name, status, at: now, fp, lk: 0, rc: 0, rp: 0, verified: false, proof: "none" }); }
    catch (e) { if (e && e.code === 11000) return res.status(409).json({ error: "كتبت تجربة عن الموبايل ده قبل كده." }); throw e; }
    bumpUser(u._id, { "n.exp": 1, ...(status === "approved" ? { "n.appr": 1 } : {}) });
    dropSummaries();
    const doc = await c().exp.findOne({ _id: r.insertedId });
    res.status(201).json({ ok: true, status, experience: pubExp(doc, { mine: true }), message: status === "approved" ? "اتنشرت تجربتك. شكرًا لمشاركتك!" : "وصلتنا تجربتك وهتظهر بعد ما المدير يراجعها." });
  }));

  // تعديل تجربتي (بتترجع للمراجعة لو الحساب مش موثوق)
  app.put("/api/community/experience/:id", needUser, wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    const e = _id && (await c().exp.findOne({ _id, uid: req.cm._id }));
    if (!e) return res.status(404).json({ error: "التجربة مش موجودة" });
    if (e.status === "hidden") return res.status(403).json({ error: "التجربة دي اتخفت ومش ممكن تتعدّل" });
    const v = C.validateExperience(req.body);
    if (v.spam) return res.json({ ok: true });
    if (v.error) return res.status(400).json({ error: v.error });
    if (!editLim(String(req.cm._id))) return res.status(429).json({ error: "عدّلت كتير النهارده، جرّب بكرة" });
    const fp = C.fingerprint(v.doc.text);
    if (fp !== e.fp && (await c().exp.findOne({ fp, _id: { $ne: _id }, at: { $gt: new Date(Date.now() - 30 * DAY) } }, { projection: { _id: 1 } }))) return res.status(409).json({ error: "النص ده شبه تجربة تانية اتنشرت." });
    const status = !(await cfg()).premod || C.isTrusted(req.cm) ? "approved" : "pending";
    await c().exp.updateOne({ _id }, { $set: { ...v.doc, fp, status, edited: true, editedAt: new Date() }, $unset: { reason: "" } });
    if (e.status !== "approved" && status === "approved") bumpUser(req.cm._id, { "n.appr": 1 });
    dropSummaries();
    res.json({ ok: true, status, experience: pubExp(await c().exp.findOne({ _id }), { mine: true }), message: status === "approved" ? "اتحدّثت تجربتك." : "اتحدّثت تجربتك وهتظهر بعد المراجعة." });
  }));

  const cascade = async (ids) => {
    if (!ids.length) return;
    await Promise.all([c().likes.deleteMany({ eid: { $in: ids } }), c().replies.deleteMany({ eid: { $in: ids } }), c().reports.deleteMany({ $or: [{ tid: { $in: ids } }, { eid: { $in: ids } }] }), c().proofs.deleteMany({ _id: { $in: ids } })]);
  };
  app.delete("/api/community/experience/:id", needUser, wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    const r = _id && (await c().exp.deleteOne({ _id, uid: req.cm._id }));
    if (!r || !r.deletedCount) return res.status(404).json({ error: "التجربة مش موجودة" });
    await cascade([_id]); dropSummaries();
    res.json({ ok: true });
  }));

  // إثبات ملكية (صورة): بيتراجع يدويًا من المدير، وبتتمسح الصورة بعد القرار
  app.post("/api/community/experience/:id/proof", needUser, (req, res, next) => proofUpload.single("file")(req, res, (e) => {
    if (!e) return next();
    res.status(400).json({ error: e.code === "LIMIT_FILE_SIZE" ? "الصورة أكبر من 3 ميجا" : "مشكلة في رفع الصورة" });
  }), wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    const e = _id && (await c().exp.findOne({ _id, uid: req.cm._id }));
    if (!e) return res.status(404).json({ error: "التجربة مش موجودة" });
    if (e.verified || e.proof === "pending") return res.status(409).json({ error: e.verified ? "تجربتك موثّقة بالفعل" : "إثباتك تحت المراجعة" });
    if (!req.file) return res.status(400).json({ error: "اختار صورة الأول" });
    const m = chat.sniffMedia(req.file.buffer);
    if (!m || m.kind !== "image" || !IMG_OK.has(m.mime)) return res.status(400).json({ error: "الصورة لازم تكون JPG أو PNG أو WebP" });
    if (!proofLim(String(req.cm._id))) return res.status(429).json({ error: "رفعت إثباتات كتير، جرّب بكرة" });
    await c().proofs.replaceOne({ _id }, { _id, uid: req.cm._id, key: e.key, bin: new Binary(req.file.buffer), mime: m.mime, at: new Date() }, { upsert: true });
    await c().exp.updateOne({ _id }, { $set: { proof: "pending" }, $unset: { proofReason: "" } });
    res.json({ ok: true, proof: "pending", message: "وصلنا الإثبات. المدير هيراجعه ويمسح الصورة بعد القرار." });
  }));

  // إعجاب (واحد لكل مستخدم، والعدّاد بيتغيّر بس لو الإدخال/الحذف نجح فعلًا)
  const targetExp = async (req, res) => {
    const _id = oid(req.params.id);
    const e = _id && (await c().exp.findOne({ _id, status: "approved" }, { projection: { uid: 1, lk: 1 } }));
    if (!e) { res.status(404).json({ error: "التجربة مش موجودة" }); return null; }
    return e;
  };
  app.post("/api/community/experience/:id/like", needUser, wrap(async (req, res) => {
    noStore(res);
    const e = await targetExp(req, res); if (!e) return;
    if (String(e.uid) === String(req.cm._id)) return res.status(400).json({ error: "مينفعش تعجب بتجربتك" });
    if (!likeLim(String(req.cm._id)) || !likeIpLim(req.cm.__ih)) return res.status(429).json({ error: "عجبت بتجارب كتير، استنى شوية" });
    try { await c().likes.insertOne({ eid: e._id, uid: req.cm._id, at: new Date() }); } catch (er) { if (!(er && er.code === 11000)) throw er; }
    res.json({ ok: true, liked: true, likes: await syncLikes(e._id) });
  }));
  app.delete("/api/community/experience/:id/like", needUser, wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    if (!_id) return res.status(404).json({ error: "التجربة مش موجودة" });
    await c().likes.deleteOne({ eid: _id, uid: req.cm._id });
    res.json({ ok: true, liked: false, likes: await syncLikes(_id) });
  }));

  // الردود
  app.get("/api/community/experience/:id/replies", optUser, wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    if (!_id || !(await c().exp.findOne({ _id, status: "approved" }, { projection: { _id: 1 } }))) return res.status(404).json({ error: "التجربة مش موجودة" });
    const limit = 10, page = int(req.query.page, 1, 1, 50);
    const [total, items] = await Promise.all([c().replies.countDocuments({ eid: _id, status: "approved" }), c().replies.find({ eid: _id, status: "approved" }).sort({ at: 1 }).skip((page - 1) * limit).limit(limit).toArray()]);
    res.json({ items: items.map((r) => pubReply(r, { mine: !!req.cm && String(r.uid) === String(req.cm._id) })), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  }));
  app.post("/api/community/experience/:id/replies", needUser, wrap(async (req, res) => {
    noStore(res);
    const v = C.validateReply(req.body);
    if (v.spam) return res.json({ ok: true });
    if (v.error) return res.status(400).json({ error: v.error });
    const e = await targetExp(req, res); if (!e) return;
    if (!replyLim(String(req.cm._id))) return res.status(429).json({ error: "رديت كتير، استنى شوية" });
    const [mine, tot] = await Promise.all([c().replies.countDocuments({ eid: e._id, uid: req.cm._id }), c().replies.countDocuments({ eid: e._id })]);
    if (mine >= 5) return res.status(429).json({ error: "وصلت للحد الأقصى من الردود على التجربة دي" });
    if (tot >= 200) return res.status(400).json({ error: "التجربة دي وصلت للحد الأقصى من الردود" });
    const last = await c().replies.findOne({ eid: e._id, uid: req.cm._id }, { sort: { at: -1 }, projection: { text: 1 } });
    if (last && C.similarity(last.text, v.text) > 0.9) return res.status(409).json({ error: "رديت بنفس الكلام قبل كده" });
    const doc = { eid: e._id, uid: req.cm._id, ih: req.cm.__ih, name: req.cm.name, text: v.text, at: new Date(), status: "approved", admin: false };
    const r = await c().replies.insertOne(doc);
    await c().exp.updateOne({ _id: e._id }, { $set: { rc: await c().replies.countDocuments({ eid: e._id, status: "approved" }) } });
    res.status(201).json({ ok: true, reply: pubReply({ ...doc, _id: r.insertedId }, { mine: true }) });
  }));
  app.delete("/api/community/reply/:id", needUser, wrap(async (req, res) => {
    noStore(res);
    const _id = oid(req.params.id);
    const r = _id && (await c().replies.findOneAndDelete({ _id, uid: req.cm._id }));
    const d = r && (r.value !== undefined ? r.value : r);
    if (!d || !d._id) return res.status(404).json({ error: "الرد مش موجود" });
    if (d.status === "approved") await c().exp.updateOne({ _id: d.eid, rc: { $gt: 0 } }, { $inc: { rc: -1 } });
    await c().reports.deleteMany({ tid: _id });
    res.json({ ok: true });
  }));

  // بلاغ عن تجربة أو رد
  app.post("/api/community/report", needUser, wrap(async (req, res) => {
    noStore(res);
    const v = C.validateReport(req.body);
    if (v.spam) return res.json({ ok: true });
    if (v.error) return res.status(400).json({ error: v.error });
    const tid = oid(req.body?.id);
    if (!tid) return res.status(400).json({ error: "معرّف غير صالح" });
    const isExp = v.type === "exp";
    const t = await (isExp ? c().exp : c().replies).findOne({ _id: tid, status: "approved" }, { projection: { uid: 1, eid: 1, rp: 1 } });
    if (!t) return res.status(404).json({ error: "المحتوى مش موجود" });
    if (String(t.uid) === String(req.cm._id)) return res.status(400).json({ error: "مينفعش تبلّغ عن محتواك" });
    if (!reportLim(String(req.cm._id))) return res.status(429).json({ error: "بلّغت كتير النهارده" });
    let added = false;
    try { await c().reports.insertOne({ type: v.type, tid, eid: isExp ? tid : t.eid, uid: req.cm._id, tuid: t.uid, reason: v.reason, note: v.note, at: new Date(), status: "open" }); added = true; } catch (er) { if (!(er && er.code === 11000)) throw er; }
    if (!added) return res.json({ ok: true, message: "بلّغت عن ده قبل كده. شكرًا." });
    const open = await c().reports.countDocuments({ tid, status: "open" });
    await (isExp ? c().exp : c().replies).updateOne({ _id: tid }, { $set: { rp: open } });
    bumpUser(t.uid, { "n.rep": 1 });
    // إخفاء مؤقت تلقائي لو بلاغات من حسابات مختلفة وصلت للحد (المدير يراجع ويرجّعه لو كان بلاغ كيدي)
    if (open >= (await cfg()).autoHide) {
      const r = await (isExp ? c().exp : c().replies).updateOne({ _id: tid, status: "approved" }, { $set: { status: "hidden", hiddenBy: "auto" } });
      if (r.modifiedCount) {
        bumpUser(t.uid, { "n.hid": 1 }); dropSummaries();
        if (!isExp) await c().exp.updateOne({ _id: t.eid, rc: { $gt: 0 } }, { $inc: { rc: -1 } });
      }
    }
    res.status(201).json({ ok: true, message: "وصلنا بلاغك وهنراجعه. شكرًا." });
  }));

  /* =================== لوحة المدير =================== */
  const A = "/api/admin/community";
  const pageOf = (req, d = 20) => ({ limit: int(req.query.limit, d, 1, 50), page: int(req.query.page, 1, 1, 500) });
  const byKeyMap = async () => new Map((await publicPhones()).list.map((p) => [keyOf(p), p]));

  app.get(A + "/overview", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const [pending, approved, hidden, rejected, openReports, proofs, users, blocked, replies, likes] = await Promise.all([
      c().exp.countDocuments({ status: "pending" }), c().exp.countDocuments({ status: "approved" }), c().exp.countDocuments({ status: "hidden" }), c().exp.countDocuments({ status: "rejected" }),
      c().reports.countDocuments({ status: "open" }), c().exp.countDocuments({ proof: "pending" }), c().users.estimatedDocumentCount(), c().users.countDocuments({ status: "blocked" }),
      c().replies.countDocuments({ status: "approved" }), c().likes.estimatedDocumentCount(),
    ]);
    res.json({ pending, approved, hidden, rejected, openReports, proofs, users, blocked, replies, likes, config: await cfg(true) });
  }));
  app.put(A + "/config", requireAdmin, wrap(async (req, res) => {
    const set = { at: new Date() };
    if (typeof req.body?.premod === "boolean") set.premod = req.body.premod;
    if (req.body?.autoHide !== undefined) { const n = Number(req.body.autoHide); if (!Number.isInteger(n) || n < 2 || n > 20) return res.status(400).json({ error: "حد الإخفاء التلقائي من 2 لـ 20 بلاغ" }); set.autoHide = n; }
    await c().meta.updateOne({ _id: "communityCfg" }, { $set: set }, { upsert: true });
    res.json({ ok: true, config: await cfg(true) });
  }));

  // التجارب
  app.get(A + "/experiences", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const q = {};
    if (C.STATUSES.includes(req.query.status)) q.status = req.query.status;
    if (req.query.proof === "pending") q.proof = "pending";
    if (req.query.flagged === "1") q.rp = { $gt: 0 };
    const text = String(req.query.q || "").trim().slice(0, 60);
    if (text.length >= 2) { const re = new RegExp(C.escapeRegex(text), "i"); q.$or = [{ text: re }, { name: re }, { title: re }, { key: re }]; }
    const { limit, page } = pageOf(req);
    const [total, items, by] = await Promise.all([c().exp.countDocuments(q, { maxTimeMS: 4000 }), c().exp.find(q, { maxTimeMS: 4000 }).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).toArray(), byKeyMap()]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), items: items.map((e) => ({ ...pubExp(e, { mine: true }), uid: String(e.uid), phone: nameOfKey(e.key, by), key: e.key, reports: e.rp || 0, hiddenBy: e.hiddenBy || "", proofReason: e.proofReason || "" })) });
  }));
  const ACTIONS = {
    approve: { status: "approved", inc: { "n.appr": 1 } }, reject: { status: "rejected", inc: { "n.rej": 1 } },
    hide: { status: "hidden", inc: { "n.hid": 1 } }, restore: { status: "approved", inc: {} },
  };
  app.put(A + "/experiences/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const e = _id && (await c().exp.findOne({ _id }));
    if (!e) return res.status(404).json({ error: "التجربة مش موجودة" });
    const a = String(req.body?.action || "");
    const reason = C.cleanLine(req.body?.reason, 200);
    if (ACTIONS[a]) {
      const t = ACTIONS[a];
      if (e.status === t.status) return res.json({ ok: true, status: e.status });
      await c().exp.updateOne({ _id }, { $set: { status: t.status, modAt: new Date(), ...(a === "reject" || a === "hide" ? { reason } : {}) }, $unset: { ...(a === "approve" || a === "restore" ? { reason: "", hiddenBy: "" } : {}) } });
      if (Object.keys(t.inc).length && !(a === "approve" && e.status === "approved")) bumpUser(e.uid, t.inc);
      if (a === "restore" || a === "approve") await c().reports.updateMany({ tid: _id, status: "open" }, { $set: { status: "done", doneAt: new Date() } });
      dropSummaries();
      return res.json({ ok: true, status: t.status });
    }
    if (a === "verify") {
      if (e.status !== "approved") return res.status(400).json({ error: "وافق على التجربة الأول" });
      await c().exp.updateOne({ _id }, { $set: { verified: true, proof: "approved", verifiedAt: new Date() }, $unset: { proofReason: "" } });
      await c().proofs.deleteOne({ _id }); dropSummaries();
      return res.json({ ok: true, verified: true });
    }
    if (a === "rejectProof") {
      await c().exp.updateOne({ _id }, { $set: { proof: "rejected", proofReason: reason || "الإثبات مش واضح" } });
      await c().proofs.deleteOne({ _id });
      return res.json({ ok: true });
    }
    if (a === "unverify") { await c().exp.updateOne({ _id }, { $set: { verified: false, proof: "none" } }); dropSummaries(); return res.json({ ok: true, verified: false }); }
    res.status(400).json({ error: "إجراء غير معروف" });
  }));
  app.delete(A + "/experiences/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const r = _id && (await c().exp.deleteOne({ _id }));
    if (!r || !r.deletedCount) return res.status(404).json({ error: "التجربة مش موجودة" });
    await cascade([_id]); dropSummaries();
    res.json({ ok: true });
  }));
  app.get(A + "/proof/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const p = _id && (await c().proofs.findOne({ _id }));
    if (!p?.bin) return res.status(404).end();
    res.setHeader("Content-Type", p.mime); res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Disposition", "inline"); res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(Buffer.from(p.bin.buffer));
  }));

  // الردود
  app.get(A + "/replies", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const q = ["approved", "hidden"].includes(req.query.status) ? { status: req.query.status } : {};
    if (req.query.flagged === "1") q.rp = { $gt: 0 };
    const { limit, page } = pageOf(req);
    const [total, items] = await Promise.all([c().replies.countDocuments(q), c().replies.find(q).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).toArray()]);
    const parents = new Map((await c().exp.find({ _id: { $in: items.map((r) => r.eid) } }, { projection: { text: 1, key: 1 } }).toArray()).map((e) => [String(e._id), e]));
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), items: items.map((r) => ({ ...pubReply(r), status: r.status, reports: r.rp || 0, uid: String(r.uid), eid: String(r.eid), parent: String(parents.get(String(r.eid))?.text || "").slice(0, 120) })) });
  }));
  app.post(A + "/replies", requireAdmin, wrap(async (req, res) => {
    const v = C.validateReply({ text: req.body?.text });
    if (v.error) return res.status(400).json({ error: v.error });
    const eid = oid(req.body?.eid);
    const e = eid && (await c().exp.findOne({ _id: eid, status: "approved" }, { projection: { key: 1 } }));
    if (!e) return res.status(404).json({ error: "التجربة مش موجودة أو مش منشورة" });
    const doc = { eid, uid: null, name: "فريق الموقع", text: v.text, at: new Date(), status: "approved", admin: true };
    const r = await c().replies.insertOne(doc);
    await c().exp.updateOne({ _id: eid }, { $inc: { rc: 1 } });
    res.status(201).json({ ok: true, reply: pubReply({ ...doc, _id: r.insertedId }) });
  }));
  app.put(A + "/replies/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const to = req.body?.action === "hide" ? "hidden" : req.body?.action === "restore" ? "approved" : null;
    const r = _id && to && (await c().replies.findOne({ _id }));
    if (!r) return res.status(404).json({ error: "الرد مش موجود" });
    if (r.status !== to) {
      await c().replies.updateOne({ _id }, { $set: { status: to } });
      await c().exp.updateOne({ _id: r.eid, ...(to === "hidden" ? { rc: { $gt: 0 } } : {}) }, { $inc: { rc: to === "hidden" ? -1 : 1 } });
      if (to === "approved") await c().reports.updateMany({ tid: _id, status: "open" }, { $set: { status: "done", doneAt: new Date() } });
    }
    res.json({ ok: true, status: to });
  }));
  app.delete(A + "/replies/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const r = _id && (await c().replies.findOne({ _id }));
    if (!r) return res.status(404).json({ error: "الرد مش موجود" });
    await c().replies.deleteOne({ _id });
    if (r.status === "approved") await c().exp.updateOne({ _id: r.eid, rc: { $gt: 0 } }, { $inc: { rc: -1 } });
    await c().reports.deleteMany({ tid: _id });
    res.json({ ok: true });
  }));

  // البلاغات: متجمّعة حسب المحتوى المبلَّغ عنه
  app.get(A + "/reports", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const status = req.query.status === "done" ? "done" : "open";
    const rows = await c().reports.find({ status }).sort({ at: -1 }).limit(600).toArray();
    const groups = new Map();
    for (const r of rows) {
      const g = groups.get(String(r.tid)) || { tid: String(r.tid), type: r.type, eid: String(r.eid), tuid: String(r.tuid), count: 0, reasons: {}, last: r.at, notes: [] };
      g.count++; g.reasons[r.reason] = (g.reasons[r.reason] || 0) + 1;
      if (r.note && g.notes.length < 3) g.notes.push(r.note);
      groups.set(g.tid, g);
    }
    const list = [...groups.values()].sort((a, b) => b.count - a.count || new Date(b.last) - new Date(a.last));
    const { limit, page } = pageOf(req, 15);
    const slice = list.slice((page - 1) * limit, page * limit);
    const expIds = slice.filter((g) => g.type === "exp").map((g) => oid(g.tid)), repIds = slice.filter((g) => g.type === "reply").map((g) => oid(g.tid));
    const [exps, reps, by] = await Promise.all([c().exp.find({ _id: { $in: expIds } }).toArray(), c().replies.find({ _id: { $in: repIds } }).toArray(), byKeyMap()]);
    const em = new Map(exps.map((e) => [String(e._id), e])), rm = new Map(reps.map((r) => [String(r._id), r]));
    res.json({
      total: list.length, page, pages: Math.max(1, Math.ceil(list.length / limit)),
      items: slice.map((g) => {
        const t = g.type === "exp" ? em.get(g.tid) : rm.get(g.tid);
        return { ...g, reasons: Object.entries(g.reasons).map(([k, n]) => ({ k, label: C.REPORT_REASONS[k] || k, n })), target: t ? { text: String(t.text).slice(0, 300), name: t.name, status: t.status, phone: g.type === "exp" ? nameOfKey(t.key, by) : "" } : null };
      }),
    });
  }));
  app.put(A + "/reports", requireAdmin, wrap(async (req, res) => {
    const tid = oid(req.body?.tid);
    const a = String(req.body?.action || "");
    if (!tid || !["dismiss", "hide", "delete", "block"].includes(a)) return res.status(400).json({ error: "طلب غير صالح" });
    const rep = await c().reports.findOne({ tid });
    if (!rep) return res.status(404).json({ error: "البلاغ مش موجود" });
    const T = rep.type === "exp" ? c().exp : c().replies;
    const t = await T.findOne({ _id: tid });
    const close = () => c().reports.updateMany({ tid, status: "open" }, { $set: { status: "done", doneAt: new Date() } });
    if (a === "dismiss") {
      if (t) {
        const back = t.hiddenBy === "auto" && t.status === "hidden";
        await T.updateOne({ _id: tid }, { $set: { rp: 0, ...(back ? { status: "approved" } : {}) }, $unset: { hiddenBy: "" } });
        if (back && rep.type === "reply") await c().exp.updateOne({ _id: t.eid }, { $inc: { rc: 1 } });
      }
      await close(); dropSummaries();
      return res.json({ ok: true });
    }
    if (a === "hide" && t) { if (t.status === "approved" && rep.type === "reply") await c().exp.updateOne({ _id: t.eid, rc: { $gt: 0 } }, { $inc: { rc: -1 } }); await T.updateOne({ _id: tid }, { $set: { status: "hidden", hiddenBy: "admin" } }); }
    if (a === "delete" && t) { await T.deleteOne({ _id: tid }); if (rep.type === "exp") await cascade([tid]); else if (t.status === "approved") await c().exp.updateOne({ _id: t.eid, rc: { $gt: 0 } }, { $inc: { rc: -1 } }); }
    if (a === "block" && t?.uid) await blockUser(t.uid);
    await close(); dropSummaries();
    res.json({ ok: true });
  }));

  // الحسابات
  async function blockUser(uid) {
    await c().users.updateOne({ _id: uid }, { $set: { status: "blocked", blockedAt: new Date() } });
    const own = await c().exp.find({ uid, status: "approved" }, { projection: { _id: 1 } }).toArray();
    if (own.length) await c().exp.updateMany({ _id: { $in: own.map((e) => e._id) } }, { $set: { status: "hidden", hiddenBy: "block" } });
    await c().replies.updateMany({ uid, status: "approved" }, { $set: { status: "hidden", hiddenBy: "block" } });
    // إعجاباته بتتشال والعدّادات بتتصحّح (عشان حساب مشبوه ما يزوّدش إعجابات)
    const likes = await c().likes.find({ uid }, { projection: { eid: 1 } }).toArray();
    const per = new Map(); likes.forEach((l) => per.set(String(l.eid), (per.get(String(l.eid)) || 0) + 1));
    await c().likes.deleteMany({ uid });
    await Promise.all([...per.keys()].map((eid) => syncLikes(new ObjectId(eid))));
    dropSummaries();
  }
  async function unblockUser(uid) {
    await c().users.updateOne({ _id: uid }, { $set: { status: "active" }, $unset: { blockedAt: "" } });
    await c().exp.updateMany({ uid, hiddenBy: "block" }, { $set: { status: "approved" }, $unset: { hiddenBy: "" } });
    await c().replies.updateMany({ uid, hiddenBy: "block" }, { $set: { status: "approved" }, $unset: { hiddenBy: "" } });
    dropSummaries();
  }
  app.get(A + "/users", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const now = Date.now();
    const text = String(req.query.q || "").trim().slice(0, 40);
    const only = req.query.suspicious !== "0";
    let users;
    if (text.length >= 2) users = await c().users.find({ name: new RegExp(C.escapeRegex(text), "i") }, { maxTimeMS: 4000 }).limit(100).toArray();
    else if (req.query.blocked === "1") users = await c().users.find({ status: "blocked" }).limit(200).toArray();
    else {
      // مرشحين للاشتباه: عدّادات عالية + شبكات فيها حسابات كتير + تجارب كتير في ساعة
      const week = new Date(now - 7 * DAY), hour = new Date(now - 3600e3);
      const recent = await c().users.find({ at: { $gt: week } }, { projection: { ih: 1 } }).limit(3000).toArray();
      const ipCount = new Map(); recent.forEach((u) => ipCount.set(u.ih, (ipCount.get(u.ih) || 0) + 1));
      const ips = [...ipCount].filter(([, n]) => n >= 3).map(([ih]) => ih);
      const burst = new Map(); (await c().exp.find({ at: { $gt: hour } }, { projection: { uid: 1 } }).limit(2000).toArray()).forEach((e) => burst.set(String(e.uid), (burst.get(String(e.uid)) || 0) + 1));
      const burstIds = [...burst].filter(([, n]) => n >= 3).map(([id]) => new ObjectId(id));
      const or = [{ "n.rej": { $gte: 2 } }, { "n.rep": { $gte: 3 } }, { "n.dup": { $gte: 1 } }, { "n.hid": { $gte: 2 } }];
      if (ips.length) or.push({ ih: { $in: ips } });
      if (burstIds.length) or.push({ _id: { $in: burstIds } });
      users = await c().users.find({ $or: or }).limit(300).toArray();
      users.forEach((u) => { u.__same = ipCount.get(u.ih) || 0; u.__burst = burst.get(String(u._id)) || 0; });
    }
    const week = new Date(now - 7 * DAY);
    for (const u of users) {
      if (u.__same === undefined) u.__same = await c().users.countDocuments({ ih: u.ih, at: { $gt: week } });
      if (u.__burst === undefined) u.__burst = await c().exp.countDocuments({ uid: u._id, at: { $gt: new Date(now - 3600e3) } });
    }
    let rows = users.map((u) => ({ id: String(u._id), name: u.name, at: u.at, status: u.status, counts: u.n || {}, trusted: C.isTrusted(u), ...C.suspicion(u, { sameIp: u.__same, burst: u.__burst }) }));
    if (only && !text && req.query.blocked !== "1") rows = rows.filter((r) => r.score > 0);
    rows.sort((a, b) => b.score - a.score || new Date(b.at) - new Date(a.at));
    const { limit, page } = pageOf(req);
    res.json({ total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / limit)), items: rows.slice((page - 1) * limit, page * limit), note: "الإشارات مؤشر للمراجعة مش إثبات: ممكن أكتر من مستخدم يشاركوا نفس الشبكة (زي إنترنت الموبايل)." });
  }));
  app.put(A + "/users/:id", requireAdmin, wrap(async (req, res) => {
    const _id = oid(req.params.id);
    const u = _id && (await c().users.findOne({ _id }, { projection: { _id: 1 } }));
    if (!u) return res.status(404).json({ error: "الحساب مش موجود" });
    const a = req.body?.action;
    if (a === "block") await blockUser(_id);
    else if (a === "unblock") await unblockUser(_id);
    else if (a === "purge") {
      const ids = (await c().exp.find({ uid: _id }, { projection: { _id: 1 } }).toArray()).map((e) => e._id);
      await c().exp.deleteMany({ uid: _id }); await cascade(ids);
      await c().replies.deleteMany({ uid: _id }); await c().likes.deleteMany({ uid: _id }); dropSummaries();
    } else return res.status(400).json({ error: "إجراء غير معروف" });
    res.json({ ok: true });
  }));

  // إحصائيات التفاعل + أكتر العيوب
  app.get(A + "/stats", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const since = new Date(Date.now() - days * DAY);
    const [exps, reps, likes, reports, approvedAll, by] = await Promise.all([
      c().exp.find({ at: { $gt: since } }, { projection: { at: 1, status: 1 } }).limit(20000).toArray(), c().replies.find({ at: { $gt: since } }, { projection: { at: 1 } }).limit(20000).toArray(),
      c().likes.find({ at: { $gt: since } }, { projection: { at: 1 } }).limit(20000).toArray(), c().reports.find({ at: { $gt: since } }, { projection: { at: 1 } }).limit(20000).toArray(),
      c().exp.find({ status: "approved" }, { projection: { key: 1, overall: 1, recommend: 1, issues: 1, ratings: 1, at: 1, verified: 1 } }).limit(20000).toArray(), byKeyMap(),
    ]);
    const dk = (d) => new Date(d).toISOString().slice(0, 10);
    const daily = [];
    for (let i = days - 1; i >= 0; i--) daily.push({ day: dk(Date.now() - i * DAY), exp: 0, replies: 0, likes: 0, reports: 0 });
    const idx = new Map(daily.map((d, i) => [d.day, i]));
    const put = (arr, f) => arr.forEach((x) => { const i = idx.get(dk(x.at)); if (i !== undefined) daily[i][f]++; });
    put(exps, "exp"); put(reps, "replies"); put(likes, "likes"); put(reports, "reports");
    const per = new Map();
    for (const e of approvedAll) (per.get(e.key) || per.set(e.key, []).get(e.key)).push(e);
    const phones = [...per].map(([key, arr]) => { const s = C.summarize(arr); return { key, name: nameOfKey(key, by), n: s.n, avg: s.avg, recommendPct: s.recommendPct, verified: s.verified, issues: s.issues.slice(0, 5) }; }).sort((a, b) => b.n - a.n);
    const all = C.summarize(approvedAll);
    res.json({ days, daily, totals: { exp: exps.length, replies: reps.length, likes: likes.length, reports: reports.length }, ratingDist: all.dist, avg: all.avg, recommendPct: all.recommendPct, verified: all.verified, approved: all.n, topPhones: phones.slice(0, 15), defects: phones.filter((p) => p.issues.length).sort((a, b) => (b.issues[0]?.count || 0) - (a.issues[0]?.count || 0)).slice(0, 30), truncated: approvedAll.length >= 20000 });
  }));
  app.get(A + "/defects", requireAdmin, wrap(async (req, res) => {
    noStore(res);
    const k = String(req.query.key || "").trim().toLowerCase();
    if (!k) return res.status(400).json({ error: "اختار موبايل" });
    const s = await summaryOf(k);
    res.json({ n: s.n, issues: s.issues, avg: s.avg });
  }));

  return {
    summary: summaryOf,
    // بيتنادى من server.js لما اسم/مواصفات موبايل بتتغيّر (المفتاح بيتغيّر) عشان التجارب ما تتيتّمش
    async rekey(oldKey, newKey) { if (oldKey === newKey) return; await Promise.all([c().exp.updateMany({ key: oldKey }, { $set: { key: newKey } }), c().proofs.updateMany({ key: oldKey }, { $set: { key: newKey } })]); dropSummaries(); },
    async pending() {
      const [p, r, pr] = await Promise.all([c().exp.countDocuments({ status: "pending" }), c().reports.countDocuments({ status: "open" }), c().exp.countDocuments({ proof: "pending" })]);
      return { pending: p, reports: r, proofs: pr };
    },
  };
}

module.exports = { mount, ensureIndexes };
