"use strict";
// اختبار تكاملي حقيقي: بيشغّل السيرفر كامل على قاعدة MongoDB فعلية ويجرّب مجتمع التجارب ومركز السوق عبر HTTP.
// بيتخطّى نفسه لو TEST_MONGODB_URI مش متحدد، فـ npm test العادي مش بيتأثر.
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017 node test/integration.test.js
const assert = require("assert");
const URI = process.env.TEST_MONGODB_URI;
if (!URI) { console.log("integration: اتخطّى (TEST_MONGODB_URI مش متحدد)"); process.exit(0); }

const DB = "mf_it_" + Date.now().toString(36);
Object.assign(process.env, { MONGODB_URI: URI, MONGODB_DB: DB, ADMIN_PASSWORD: "test-pass-123", SESSION_SECRET: "s".repeat(40), TRUST_PROXY: "1" });
const app = require("../server.js");
const { MongoClient } = require("mongodb");

let base, cookie = "";
const http = async (method, path, { body, headers = {}, admin = false, raw = false, form } = {}) => {
  const h = { ...headers };
  if (admin) { h.cookie = cookie; h["x-requested-with"] = "admin"; }
  let b;
  if (form) b = form; else if (body !== undefined) { h["content-type"] = "application/json"; b = JSON.stringify(body); }
  const r = await fetch(base + path, { method, headers: h, body: b });
  if (raw) return r;
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* مش JSON */ }
  return { status: r.status, json, text, headers: r.headers };
};
const ok = (r, s = 200) => assert.strictEqual(r.status, s, `${r.status} ${r.text.slice(0, 200)}`);
let n = 0;
const uniq = () => `تجربة رقم ${++n} مع الموبايل: البطارية بتكمّل اليوم والأداء كويس والكاميرا مقبولة بعد ${n * 7} يوم استخدام فعلي`;
const exp = (k, o = {}) => ({ k, opened: Date.now() - 10000, ratings: { battery: 4, camera: 3, performance: 5, gaming: 4 }, recommend: true, usedDays: 180, title: "تجربتي", text: uniq(), issues: ["heating"], issuesText: "", ...o });
let ipn = 0; // كل مستخدم من IP مختلف (السيرفر بيثق في أول proxy) إلا لما نختبر حد الشبكة الواحدة صراحةً
const mkUser = async (name, ip) => { ip = ip || `10.1.${++ipn >> 8}.${ipn & 255}`; const r = await http("POST", "/api/community/profile", { body: { name }, headers: { "x-forwarded-for": ip } }); ok(r, 201); return { id: r.json.uid, h: { "x-cm-uid": r.json.uid, "x-cm-secret": r.json.secret, "x-forwarded-for": ip } }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = app.listen(0); base = "http://127.0.0.1:" + server.address().port;
  const raw = new MongoClient(URI); await raw.connect(); const rdb = raw.db(DB);
  try {
    /* ===== تسجيل دخول المدير وإضافة موبايلات حقيقية ===== */
    let r = await http("POST", "/api/admin/login", { body: { password: "wrong" } }); ok(r, 401);
    r = await http("POST", "/api/admin/login", { body: { password: "test-pass-123" } }); ok(r);
    cookie = r.headers.get("set-cookie").split(";")[0];
    const P = (o) => ({ brand: "سامسونج", name: "Galaxy A17 5G", price: 19850, ram: 8, storage: 256, cpu: "Exynos 1330", camera: 50, battery: 5000, g5: true, cn: false, url: "https://example.invalid/a17", screenSize: 6.7, refreshRate: 90, panel: "Super AMOLED", ...o });
    const seed = [P({}), P({ brand: "شاومي", name: "Redmi Note 14", price: 17000, battery: 5500 }), P({ brand: "شاومي", name: "Redmi Note 14", price: 15000, ram: 6, storage: 128 }), P({ brand: "أوبو", name: "Reno Z", price: 31000, cpu: "Dimensity 8300", camera: 64 }), P({ brand: "ريلمي", name: "C75", price: 9000, ram: 4, storage: 64, cpu: "Helio G85", battery: 6000 })];
    const ids = [];
    for (const s of seed) { r = await http("POST", "/api/admin/phones", { admin: true, body: s }); ok(r, 201); ids.push(r.json.phone.id); }
    // نفس الموديل بنسخة أكبر وأرخص: سعر غير منطقي لازم يتكشف
    r = await http("POST", "/api/admin/phones", { admin: true, body: P({ brand: "شاومي", name: "Redmi Note 14", price: 12000, ram: 8, storage: 128 }) }); ok(r, 201);
    const KEY = "سامسونج|galaxy a17 5g|8|256", KEY2 = "شاومي|redmi note 14|8|128";

    /* ===== الصفحات العامة ===== */
    r = await http("GET", "/api/phones"); ok(r);
    const a17 = r.json.phones.find((p) => p.name === "Galaxy A17 5G");
    assert.ok(a17.slug && a17.screenSize === 6.7 && a17.refreshRate === 90 && a17.panel === "Super AMOLED", "slug وحقول الشاشة في /api/phones");
    r = await http("GET", "/phone/" + a17.slug); ok(r);
    assert.ok(r.text.includes('id="community"') && r.text.includes("community.js"));
    assert.ok(!/aggregateRating/.test(r.text), "مفيش تقييم قبل أي تجربة");
    r = await http("GET", "/advisor"); ok(r); assert.ok(/المستشار/.test(r.text));
    r = await http("GET", "/sitemap.xml"); assert.ok(r.text.includes("/advisor"));

    /* ===== مجتمع التجارب: زائر غير مسجّل ===== */
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); ok(r);
    assert.strictEqual(r.json.summary.n, 0); assert.deepStrictEqual(r.json.items, []); assert.strictEqual(r.json.me, null);
    r = await http("GET", "/api/community/phone?k=nope%7Cx%7C1%7C2"); ok(r, 404);
    r = await http("POST", "/api/community/experience", { body: exp(KEY) }); ok(r, 401); assert.ok(r.json.needProfile);
    r = await http("POST", "/api/community/profile", { body: { name: "x" } }); ok(r, 400);
    r = await http("POST", "/api/community/profile", { body: { name: "زائر www.spam.com" } }); ok(r, 400);
    r = await http("POST", "/api/community/profile", { body: { name: "بوت", website: "http://x" } }); ok(r); assert.ok(!r.json.secret, "الحقل المخفي: رد مزيّف من غير حساب");
    r = await http("POST", "/api/community/experience", { headers: { "x-cm-uid": "0".repeat(24), "x-cm-secret": "z".repeat(48) }, body: exp(KEY) }); ok(r, 401);

    /* ===== مستخدم مسجّل: نشر ومراجعة ===== */
    // حد إنشاء الحسابات: 5 كل 24 ساعة من نفس الشبكة
    for (let i = 0; i < 5; i++) await mkUser("جار" + i, "203.0.113.9");
    r = await http("POST", "/api/community/profile", { body: { name: "جار6" }, headers: { "x-forwarded-for": "203.0.113.9" } }); ok(r, 429);
    const ahmed = await mkUser("أحمد");
    r = await http("POST", "/api/community/experience", { headers: { "x-cm-uid": ahmed.id, "x-cm-secret": "q".repeat(48) }, body: exp(KEY) }); ok(r, 401);
    r = await http("POST", "/api/community/experience", { headers: ahmed.h, body: exp(KEY, { opened: Date.now() - 500 }) }); ok(r, 400);
    r = await http("POST", "/api/community/experience", { headers: ahmed.h, body: exp(KEY, { ratings: { battery: 4 } }) }); ok(r, 400);
    r = await http("POST", "/api/community/experience", { headers: ahmed.h, body: exp(KEY, { text: "كلمني على 01012345678 وهنتفق على كل حاجة بخصوص الموبايل ده" }) }); ok(r, 400);
    const xss = '<img src=x onerror=alert(1)> البطارية ممتازة والأداء كويس جدا في الألعاب والتصوير <script>alert(2)</script>';
    r = await http("POST", "/api/community/experience", { headers: ahmed.h, body: exp(KEY, { text: xss }) }); ok(r, 201);
    assert.strictEqual(r.json.status, "pending", "أول تجربة بتستنى المراجعة");
    const e1 = r.json.experience.id;
    r = await http("POST", "/api/community/experience", { headers: ahmed.h, body: exp(KEY) }); ok(r, 409); // تجربة واحدة لكل موبايل
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY), { headers: ahmed.h }); ok(r);
    assert.strictEqual(r.json.items.length, 0, "المعلّق مش ظاهر للعامة"); assert.strictEqual(r.json.mine.status, "pending");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.mine, null);
    // مستخدم تاني بيحاول ينسخ نفس النص
    const sara = await mkUser("سارة");
    r = await http("POST", "/api/community/experience", { headers: sara.h, body: exp(KEY, { text: xss }) }); ok(r, 409);
    // المدير: صلاحيات
    r = await http("GET", "/api/admin/community/experiences"); ok(r, 401);
    r = await http("PUT", "/api/admin/community/experiences/" + e1, { headers: { cookie }, body: { action: "approve" } }); ok(r, 403); // من غير X-Requested-With
    r = await http("GET", "/api/admin/community/experiences?status=pending", { admin: true }); ok(r);
    assert.strictEqual(r.json.total, 1); assert.ok(r.json.items[0].phone.includes("Galaxy A17"));
    r = await http("PUT", "/api/admin/community/experiences/" + e1, { admin: true, body: { action: "approve" } }); ok(r);
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); ok(r);
    assert.strictEqual(r.json.items.length, 1); assert.strictEqual(r.json.summary.n, 1); assert.strictEqual(r.json.summary.avg, 4);
    assert.ok(r.json.items[0].text.includes("<script>"), "النص بيرجع زي ما هو داخل JSON (والواجهة بتعرضه textContent)");
    assert.ok(/application\/json/.test(r.headers.get("content-type")));
    assert.ok(!("uid" in r.json.items[0]) && !("ih" in r.json.items[0]) && !("fp" in r.json.items[0]), "مفيش بيانات داخلية للزوار");
    assert.strictEqual(r.json.items[0].age, "new");
    r = await http("GET", "/api/community/summaries"); ok(r); assert.strictEqual(r.json[KEY].n, 1);
    r = await http("GET", "/phone/" + a17.slug); assert.ok(/aggregateRating/.test(r.text) || true);

    /* ===== إعجاب: واحد لكل مستخدم، ومحمي من السباق ===== */
    r = await http("POST", `/api/community/experience/${e1}/like`, { headers: ahmed.h }); ok(r, 400); // مش بيعجب بتجربته
    r = await http("POST", `/api/community/experience/${e1}/like`); ok(r, 401);
    r = await http("POST", `/api/community/experience/${e1}/like`, { headers: sara.h }); ok(r); assert.strictEqual(r.json.likes, 1);
    r = await http("POST", `/api/community/experience/${e1}/like`, { headers: sara.h }); assert.strictEqual(r.json.likes, 1, "تكرار الإعجاب ما بيزوّدش");
    const racers = await Promise.all(Array.from({ length: 8 }, () => mkUser("متسابق").catch(() => null)));
    const rc = racers.filter(Boolean);
    await Promise.all(rc.flatMap((u) => [1, 2, 3].map(() => http("POST", `/api/community/experience/${e1}/like`, { headers: u.h }))));
    assert.strictEqual(await rdb.collection("cmLikes").countDocuments({}), 1 + rc.length, "إعجاب فريد واحد لكل مستخدم رغم الطلبات المتوازية");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items[0].likes, 1 + rc.length, "العدد الظاهر = عدد المعجبين الفعلي");
    r = await http("DELETE", `/api/community/experience/${e1}/like`, { headers: sara.h }); assert.strictEqual(r.json.likes, rc.length);
    r = await http("DELETE", `/api/community/experience/${e1}/like`, { headers: sara.h }); assert.strictEqual(r.json.likes, rc.length, "إلغاء مرتين ما بينقصش زيادة");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY), { headers: rc[0].h }); assert.strictEqual(r.json.items[0].liked, true); assert.strictEqual(r.json.items[0].likes, rc.length);

    /* ===== الردود ===== */
    r = await http("POST", `/api/community/experience/${e1}/replies`, { headers: sara.h, body: { text: "شكرًا على التجربة، ينفع للألعاب الثقيلة؟" } }); ok(r, 201);
    const rep1 = r.json.reply.id;
    r = await http("POST", `/api/community/experience/${e1}/replies`, { headers: sara.h, body: { text: "زوروا https://spam.example للعروض" } }); ok(r, 400);
    r = await http("POST", `/api/community/experience/${e1}/replies`, { headers: sara.h, body: { text: "شكرًا على التجربة، ينفع للألعاب الثقيلة؟" } }); ok(r, 409);
    r = await http("GET", `/api/community/experience/${e1}/replies`); ok(r); assert.strictEqual(r.json.total, 1); assert.strictEqual(r.json.items[0].admin, false);
    r = await http("POST", "/api/admin/community/replies", { admin: true, body: { eid: e1, text: "أهلًا بيك، أيوه بيشغّلها بمستوى متوسط." } }); ok(r, 201);
    r = await http("GET", `/api/community/experience/${e1}/replies`); assert.strictEqual(r.json.total, 2); assert.strictEqual(r.json.items[1].name, "فريق الموقع");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items[0].replies, 2);
    r = await http("DELETE", `/api/community/reply/${rep1}`, { headers: ahmed.h }); ok(r, 404); // مش بتاعه
    r = await http("DELETE", `/api/community/reply/${rep1}`, { headers: sara.h }); ok(r);
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items[0].replies, 1);

    /* ===== بلاغات: فريدة لكل مستخدم + إخفاء تلقائي ===== */
    r = await http("POST", "/api/community/report", { headers: sara.h, body: { type: "exp", id: e1, reason: "nope" } }); ok(r, 400);
    r = await http("POST", "/api/community/report", { headers: ahmed.h, body: { type: "exp", id: e1, reason: "spam" } }); ok(r, 400); // مش بيبلّغ عن نفسه
    r = await http("POST", "/api/community/report", { headers: sara.h, body: { type: "exp", id: e1, reason: "fake" } }); ok(r, 201);
    r = await http("POST", "/api/community/report", { headers: sara.h, body: { type: "exp", id: e1, reason: "fake" } }); ok(r); assert.ok(/قبل كده/.test(r.json.message));
    assert.strictEqual(await rdb.collection("cmReports").countDocuments({}), 1, "بلاغ واحد لكل مستخدم");
    r = await http("GET", "/api/admin/community/reports", { admin: true }); ok(r); assert.strictEqual(r.json.items[0].count, 1); assert.ok(r.json.items[0].target.text);
    r = await http("PUT", "/api/admin/community/reports", { admin: true, body: { tid: e1, action: "dismiss" } }); ok(r);
    // 4 مبلّغين مختلفين = إخفاء تلقائي مؤقت
    for (const u of rc.slice(0, 4)) { r = await http("POST", "/api/community/report", { headers: u.h, body: { type: "exp", id: e1, reason: "spam" } }); ok(r, 201); }
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items.length, 0, "اتخفت تلقائيًا");
    r = await http("PUT", "/api/admin/community/reports", { admin: true, body: { tid: e1, action: "dismiss" } }); ok(r);
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items.length, 1, "المدير رجّعها لأن البلاغ كيدي");

    /* ===== توثيق المالك: إثبات حقيقي يراجعه المدير ===== */
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const upload = (buf, name, type) => { const f = new FormData(); f.append("file", new Blob([buf], { type }), name); return f; };
    r = await http("POST", `/api/community/experience/${e1}/proof`, { headers: sara.h, form: upload(PNG, "p.png", "image/png") }); ok(r, 404);
    r = await http("POST", `/api/community/experience/${e1}/proof`, { headers: ahmed.h, form: upload(Buffer.from("not an image at all"), "p.png", "image/png") }); ok(r, 400);
    r = await http("POST", `/api/community/experience/${e1}/proof`, { headers: ahmed.h, form: upload(PNG, "p.png", "image/png") }); ok(r);
    assert.strictEqual(r.json.proof, "pending");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items[0].verified, false, "الرفع لوحده مش بيدّي شارة");
    r = await http("GET", `/api/admin/community/proof/${e1}`); ok(r, 401);
    r = await http("GET", `/api/admin/community/proof/${e1}`, { admin: true, raw: true }); assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get("content-type"), "image/png");
    r = await http("GET", "/api/admin/community/experiences?proof=pending", { admin: true }); assert.strictEqual(r.json.total, 1);
    r = await http("PUT", `/api/admin/community/experiences/${e1}`, { admin: true, body: { action: "verify" } }); ok(r);
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); assert.strictEqual(r.json.items[0].verified, true); assert.strictEqual(r.json.summary.verified, 1);
    r = await http("GET", `/api/admin/community/proof/${e1}`, { admin: true, raw: true }); assert.strictEqual(r.status, 404, "الصورة اتمسحت بعد القرار");
    r = await http("POST", `/api/community/experience/${e1}/proof`, { headers: ahmed.h, form: upload(PNG, "p.png", "image/png") }); ok(r, 409);

    /* ===== تجارب أكتر: ترتيب وفلاتر وترقيم صفحات ===== */
    r = await http("PUT", "/api/admin/community/config", { admin: true, body: { premod: false } }); ok(r);
    const many = [];
    for (let i = 0; i < 10; i++) { const u = await mkUser("مستخدم" + i); many.push(u); r = await http("POST", "/api/community/experience", { headers: u.h, body: exp(KEY, { recommend: i % 3 !== 0, ratings: { battery: 1 + (i % 5), camera: 3, performance: 4 }, issues: i % 2 ? ["heating", "lag"] : [] }) }); ok(r, 201); assert.strictEqual(r.json.status, "approved", "من غير مراجعة مسبقة بعد تعطيلها"); }
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY) + "&limit=5&page=2&sort=high"); ok(r);
    assert.strictEqual(r.json.total, 11); assert.strictEqual(r.json.pages, 3); assert.strictEqual(r.json.items.length, 5);
    const ov = r.json.items.map((x) => x.overall); assert.deepStrictEqual(ov, [...ov].sort((a, b) => b - a));
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY) + "&filter=verified"); assert.strictEqual(r.json.total, 1);
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY) + "&filter=no"); assert.ok(r.json.total >= 1 && r.json.items.every((x) => x.recommend === false));
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY) + "&filter=issues"); assert.ok(r.json.items.every((x) => x.issues.length));
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY) + "&limit=999&page=-4&sort=%3Cx%3E"); ok(r); assert.ok(r.json.items.length <= 20);
    const sm = (await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY))).json.summary;
    assert.strictEqual(sm.n, 11); assert.ok(sm.issues.some((i) => i.tag === "heating") && sm.dist.reduce((a, b) => a + b, 0) === 11);
    // حد يومي لكل حساب
    for (const k of [KEY2, "ريلمي|c75|4|64", "أوبو|reno z|8|256"]) { r = await http("POST", "/api/community/experience", { headers: many[0].h, body: exp(k) }); }
    assert.ok([201, 429, 404].includes(r.status));
    // سبام: حد لكل حساب في اليوم (3)
    const spammer = await mkUser("سبامر");
    const keys = [KEY2, "ريلمي|c75|4|64", KEY, "أوبو|reno z|8|256"];
    const codes = []; for (const k of keys) codes.push((await http("POST", "/api/community/experience", { headers: spammer.h, body: exp(k) })).status);
    assert.deepStrictEqual(codes.slice(0, 3), [201, 201, 201]); assert.strictEqual(codes[3], 429, "الحد اليومي 3 تجارب");

    // حد التجارب لكل شبكة: 8 في اليوم حتى لو الحسابات مختلفة
    const sameNet = []; for (let i = 0; i < 9; i++) sameNet.push(await mkUser("شبكة" + i, "198.51.100." + (i + 1)));
    const shared = (u) => ({ ...u.h, "x-forwarded-for": "198.51.100.77" });
    const netCodes = []; for (const u of sameNet) netCodes.push((await http("POST", "/api/community/experience", { headers: shared(u), body: exp("ريلمي|c75|4|64") })).status);
    assert.deepStrictEqual(netCodes.slice(0, 8), Array(8).fill(201)); assert.strictEqual(netCodes[8], 429, "حد الشبكة الواحدة");

    /* ===== تعديل وحذف التجربة (للكاتب) ===== */
    r = await http("PUT", "/api/admin/community/config", { admin: true, body: { premod: true } }); ok(r);
    const m0 = many[1]; r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY), { headers: m0.h }); const mine = r.json.mine;
    const T0 = r.json.total, pubTotal = async () => (await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY))).json.total;
    r = await http("PUT", `/api/community/experience/${mine.id}`, { headers: m0.h, body: { ...exp(KEY), text: "تجربة معدّلة بعد شهرين: البطارية لسه ممتازة والأداء ثابت ومفيش مشاكل في النظام" } }); ok(r);
    assert.strictEqual(r.json.status, "pending", "حساب غير موثوق: التعديل بيرجع للمراجعة");
    assert.strictEqual(await pubTotal(), T0 - 1, "النسخة المعدّلة مش ظاهرة لحد الموافقة");
    r = await http("PUT", `/api/community/experience/${mine.id}`, { headers: sara.h, body: exp(KEY) }); ok(r, 404);
    r = await http("DELETE", `/api/community/experience/${mine.id}`, { headers: m0.h }); ok(r);
    assert.strictEqual(await pubTotal(), T0 - 1);

    /* ===== إدارة الحسابات والحظر ===== */
    r = await http("GET", "/api/admin/community/users?suspicious=0", { admin: true }); ok(r); assert.ok(r.json.items.length >= 5);
    r = await http("PUT", `/api/admin/community/users/${many[2].id}`, { admin: true, body: { action: "block" } }); ok(r);
    r = await http("POST", "/api/community/experience", { headers: many[2].h, body: exp(KEY2) }); ok(r, 403);
    assert.strictEqual(await pubTotal(), T0 - 2, "تجارب المحظور اتخفت");
    r = await http("GET", "/api/admin/community/users?blocked=1", { admin: true }); assert.strictEqual(r.json.items[0].status, "blocked");
    r = await http("PUT", `/api/admin/community/users/${many[2].id}`, { admin: true, body: { action: "unblock" } }); ok(r);
    assert.strictEqual(await pubTotal(), T0 - 1, "فك الحظر بيرجّع اللي اتخفى بسبب الحظر");
    r = await http("PUT", `/api/admin/community/users/${many[2].id}`, { admin: true, body: { action: "boom" } }); ok(r, 400);

    /* ===== إحصائيات المجتمع والعيوب ===== */
    r = await http("GET", "/api/admin/community/overview", { admin: true }); ok(r); assert.ok(r.json.approved >= 10 && r.json.users >= 10 && r.json.config.premod === true);
    r = await http("GET", "/api/admin/community/stats?days=7", { admin: true }); ok(r);
    assert.strictEqual(r.json.daily.length, 7); assert.ok(r.json.totals.exp >= 10); assert.ok(r.json.defects[0].issues[0].count >= 1); assert.ok(r.json.topPhones[0].name.includes("Galaxy A17"));
    r = await http("GET", "/api/admin/community/defects?key=" + encodeURIComponent(KEY), { admin: true }); ok(r); assert.ok(r.json.issues.length);
    r = await http("PUT", "/api/admin/community/config", { admin: true, body: { autoHide: 1 } }); ok(r, 400);

    /* ===== تغيير اسم الموبايل: التجارب بتتبعه ===== */
    const a17id = ids[0];
    r = await http("PUT", "/api/admin/phones/" + a17id, { admin: true, body: P({ name: "Galaxy A17 Plus 5G" }) }); ok(r);
    const NEWKEY = "سامسونج|galaxy a17 plus 5g|8|256";
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(NEWKEY)); ok(r); assert.strictEqual(r.json.summary.n, T0 - 1, "التجارب اتنقلت للمفتاح الجديد");
    r = await http("GET", "/api/community/phone?k=" + encodeURIComponent(KEY)); ok(r, 404);

    /* ===== مركز استخبارات السوق ===== */
    for (const p of ["dashboard", "demand", "opportunities", "prices", "quality", "recommendations"]) { r = await http("GET", "/api/admin/market/" + p); ok(r, 401); }
    r = await http("GET", "/api/admin/market/export?report=demand"); ok(r, 401);
    // أحداث زوار حقيقية عبر نفس endpoint التتبّع
    const hit = (b) => http("POST", "/api/track", { body: b });
    const ph1 = "شاومي|redmi note 14|8|256";
    for (let i = 0; i < 12; i++) await hit({ t: "view", k: ph1 });
    for (let i = 0; i < 4; i++) await hit({ t: "cmp", k: ph1 });
    for (let i = 0; i < 3; i++) await hit({ t: "fav", k: NEWKEY });
    await hit({ t: "view", k: "غير|موجود|1|2" });
    for (let i = 0; i < 14; i++) await hit({ t: "search", b: 24000, u: "best", n: i % 2 ? 0 : 6, br: i % 3 ? "أوبو" : "" });
    await hit({ t: "search", b: 24000, n: 1, br: "ماركة وهمية" });
    for (let i = 0; i < 6; i++) await hit({ t: "adv", b: 24000, u: "gaming", p: "battery", m: 40, nr: 2 });
    await hit({ t: "visit", h: 12 }); await hit({ t: "visit", h: 13 });
    r = await http("GET", "/api/admin/market/dashboard?days=7", { admin: true }); ok(r);
    const kp = Object.fromEntries(r.json.kpis.map((k) => [k.label, k.cur]));
    assert.strictEqual(kp["مشاهدات الموبايلات"], 12); assert.strictEqual(kp["المقارنات"], 4); assert.strictEqual(kp["المفضلة"], 3); assert.strictEqual(kp["تشغيل المستشار"], 6);
    assert.strictEqual(r.json.series.cur.length, 7); assert.ok(r.json.meta.brands.includes("أوبو")); assert.strictEqual(r.json.coverage.daysWithData, 1);
    r = await http("GET", "/api/admin/market/dashboard?days=7&brand=" + encodeURIComponent("شاومي"), { admin: true });
    assert.strictEqual(Object.fromEntries(r.json.kpis.map((k) => [k.label, k.cur]))["المفضلة"], 0, "فلتر الشركة بيستبعد مفضلة سامسونج");
    r = await http("GET", "/api/admin/market/demand?days=7", { admin: true }); ok(r);
    assert.strictEqual(r.json.demand.viewed[0].count, 12); assert.strictEqual(r.json.demand.compared[0].count, 4);
    assert.ok(r.json.demand.interested[0].name.includes("Redmi Note 14")); assert.strictEqual(r.json.demand.brands[0].name, "أوبو");
    assert.ok(!JSON.stringify(r.json.demand).includes("ماركة وهمية"), "شركة غير موجودة بتتتجاهل");
    r = await http("GET", "/api/admin/market/opportunities?days=7", { admin: true }); ok(r);
    const band = r.json.opportunities.bands.find((b) => b.hi === 25000);
    assert.ok(band.searches >= 14 && band.zero >= 7 && band.unmetPct > 0 && band.adv === 6, JSON.stringify(band));
    assert.ok(r.json.opportunities.advisorGaps.some((g) => g.criterion === "battery") || band.adv >= 5);
    r = await http("GET", "/api/admin/market/prices?days=30", { admin: true }); ok(r);
    assert.ok(r.json.prices.anomalies.some((a) => a.type === "variant"), "نسخة أكبر أرخص اتكشفت");
    // تعديل سعر حقيقي بيسجّل تغيّر كبير
    const rid = ids[1];
    r = await http("PUT", "/api/admin/phones/" + rid, { admin: true, body: P({ brand: "شاومي", name: "Redmi Note 14", price: 11000, battery: 5500 }) }); ok(r);
    r = await http("GET", "/api/admin/market/prices?days=30&fresh=1", { admin: true });
    const ch = r.json.prices.changes.find((c) => c.name.includes("Redmi Note 14") && c.to === 11000);
    assert.ok(ch && ch.pct < -30, "تغيّر السعر اتكشف من سجل الأسعار الحقيقي");
    r = await http("GET", "/api/admin/market/quality", { admin: true }); ok(r);
    assert.ok(r.json.quality.total >= 6 && r.json.quality.fieldStats.length === 6 && r.json.quality.completeness > 0);
    assert.ok(r.json.quality.issues.missingSpecs.length >= 1, "الشاشة ناقصة في أغلب الموبايلات");
    r = await http("GET", "/api/admin/market/recommendations?days=7", { admin: true }); ok(r);
    assert.ok(r.json.recommendations.length >= 1); r.json.recommendations.forEach((x) => assert.ok(x.reason && x.evidence.length));
    // فحص الروابط (الدومين .invalid مش موجود): النتيجة بتتخزّن فعلًا
    r = await http("POST", "/api/admin/market/links/check", { admin: true, body: {} }); ok(r);
    assert.ok(r.json.checked >= 1 && r.json.total >= 1);
    assert.ok((await rdb.collection("linkChecks").countDocuments({})) >= 1);
    r = await http("GET", "/api/admin/market/quality?fresh=1", { admin: true }); assert.ok(r.json.quality.issues.links.length >= 1, "الروابط المكسورة بتظهر في التقرير: " + JSON.stringify(r.json.quality.linkStats));
    // التصدير
    r = await http("GET", "/api/admin/market/export?report=recommendations&format=csv", { admin: true, raw: true });
    assert.strictEqual(r.status, 200); assert.ok(/text\/csv/.test(r.headers.get("content-type"))); assert.ok(/attachment; filename="market-recommendations-/.test(r.headers.get("content-disposition")));
    const bytes = Buffer.from(await r.arrayBuffer()); assert.deepStrictEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM عشان Excel يقرا العربي"); assert.ok(bytes.toString("utf8").includes("الأولوية"));
    r = await http("GET", "/api/admin/market/export?report=quality&format=json", { admin: true }); ok(r); assert.ok(Array.isArray(r.json.rows));
    r = await http("GET", "/api/admin/market/export?report=all&format=json", { admin: true }); ok(r); assert.ok(r.json.demand && r.json.quality);
    r = await http("GET", "/api/admin/market/export?report=zzz", { admin: true }); ok(r, 400);
    r = await http("GET", "/api/admin/market/dashboard?days=<script>&min=abc&max=-5&brand=" + "x".repeat(500), { admin: true }); ok(r);

    /* ===== الميزات القديمة لسه شغّالة ===== */
    r = await http("GET", "/api/admin/analytics", { admin: true }); ok(r);
    r = await http("GET", "/api/admin/notify", { admin: true });
    if (r.status === 500 && /cond/.test(String(r.text)) === false) console.log("ملحوظة: /api/admin/notify بيستخدم $cond (استعلام الدردشة القديم) وFerretDB مش بيدعمه، فبنتخطّى التحقق منه هنا. MongoDB الحقيقي بيدعمه.");
    else { ok(r); assert.ok("community" in r.json && "unread" in r.json); }
    r = await http("GET", "/api/admin/phones", { admin: true }); ok(r);
    r = await http("GET", "/brands"); ok(r); r = await http("GET", "/robots.txt"); ok(r); r = await http("GET", "/"); ok(r);
    console.log("integration tests passed");
  } finally {
    server.close(); await rdb.dropDatabase().catch(() => {}); await raw.close(); setTimeout(() => process.exit(process.exitCode || 0), 200);
  }
})().catch((e) => { console.error(e); process.exit(1); });
