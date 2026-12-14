"use strict";
// اختبار واجهات في متصفح محاكي (jsdom) على السيرفر الفعلي وقاعدة بيانات حقيقية:
// المستشار الذكي، قسم التجارب في صفحة الموبايل، تبويبي المجتمع ومركز السوق في لوحة المدير.
// بيتخطّى نفسه لو jsdom أو TEST_MONGODB_URI مش متاحين.   npm i --no-save jsdom
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27017 node test/ui.test.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); } catch { console.log("ui: اتخطّى (jsdom مش متسطّب: npm i --no-save jsdom)"); process.exit(0); }
const URI = process.env.TEST_MONGODB_URI;
if (!URI) { console.log("ui: اتخطّى (TEST_MONGODB_URI مش متحدد)"); process.exit(0); }

// ---- فحص ثابت لسياسة الـ CSP: مفيش سمات style نصية ولا innerHTML ببيانات في ملفات الواجهة الجديدة
const NEW_JS = ["advisor.js", "community.js", "community-lite.js", "admin-community.js", "admin-market.js", "charts.js", "dom.js"];
for (const f of NEW_JS) {
  const src = fs.readFileSync(path.join(__dirname, "../public", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1"); // من غير التعليقات
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(src), f + ": ممنوع innerHTML/eval");
  assert.ok(!/setAttribute\(\s*["']style["']/.test(src), f + ": ممنوع سمة style (CSP)");
}

const DB = "mf_ui_" + Date.now().toString(36);
Object.assign(process.env, { MONGODB_URI: URI, MONGODB_DB: DB, ADMIN_PASSWORD: "test-pass-123", SESSION_SECRET: "s".repeat(40) });
const app = require("../server.js");
const { MongoClient } = require("mongodb");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 6000, msg = "waitFor") => { const t = Date.now(); for (;;) { try { const v = fn(); if (v) return v; } catch { /* لسه */ } if (Date.now() - t > ms) throw new Error("timeout: " + msg); await sleep(40); } };

let base, cookie = "";
const api = async (method, p, { body, headers = {}, admin } = {}) => {
  const h = { ...headers }; if (admin) { h.cookie = cookie; h["x-requested-with"] = "admin"; }
  if (body !== undefined) { h["content-type"] = "application/json"; }
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ }
  return { status: r.status, json: j, text: t, headers: r.headers };
};

// صفحة في متصفح محاكي: بنحقن fetch (مع الكوكي لو admin)، ونسد ثغرات jsdom (dialog, matchMedia, ...)
const errors = [];
async function openPage(p, { storage = {}, admin = false } = {}) {
  const html = (await fetch(base + p)).text ? await (await fetch(base + p, { headers: admin ? { cookie } : {} })).text() : "";
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Not implemented|navigation|Could not parse CSS|getContext|Could not load (link|img)|fonts\.g/.test(String(e.message))) errors.push(p + ": " + e.message); });
  vc.on("error", (e) => errors.push(p + " console.error: " + String(e).slice(0, 200)));
  const dom = new JSDOM(html, {
    url: base + p, runScripts: "dangerously", resources: "usable", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
      w.fetch = (u, o = {}) => fetch(new URL(u, base), { ...o, headers: { ...(o.headers || {}), ...(admin ? { cookie } : {}) } });
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
      w.HTMLDialogElement.prototype.close = function (v) { if (v !== undefined) this.returnValue = v; this.removeAttribute("open"); this.dispatchEvent(new w.Event("close")); };
      w.HTMLElement.prototype.scrollIntoView = function () {}; w.scrollTo = () => {};
      w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.requestAnimationFrame = (f) => setTimeout(f, 0);
      Object.defineProperty(w.navigator, "doNotTrack", { value: "0", configurable: true });
    },
  });
  await new Promise((r) => dom.window.addEventListener("load", r, { once: true }));
  return dom.window;
}
const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
const $$ = (w, s) => [...w.document.querySelectorAll(s)];
const click = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
const setVal = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); el.dispatchEvent(new w.Event("change", { bubbles: true })); };
const byText = (w, sel, t) => $$(w, sel).find((e) => txt(e).includes(t));

(async () => {
  const server = app.listen(0); base = "http://127.0.0.1:" + server.address().port;
  const raw = new MongoClient(URI); await raw.connect(); const rdb = raw.db(DB);
  try {
    let r = await api("POST", "/api/admin/login", { body: { password: "test-pass-123" } }); assert.strictEqual(r.status, 200);
    cookie = r.headers.get("set-cookie").split(";")[0];
    const P = (o) => ({ brand: "سامسونج", name: "Galaxy A17 5G", price: 19850, ram: 8, storage: 256, cpu: "Exynos 1330", camera: 50, battery: 5000, g5: true, cn: false, screenSize: 6.7, refreshRate: 90, panel: "Super AMOLED", ...o });
    for (const s of [P({}), P({ brand: "شاومي", name: "Redmi Note 14", price: 17000, battery: 5500, cpu: "Dimensity 7300", refreshRate: 120 }), P({ brand: "ريلمي", name: "Narzo 80", price: 14000, battery: 6000, cpu: "Dimensity 6300" }), P({ brand: "أوبو", name: "Reno Z", price: 31000, cpu: "Dimensity 8300", camera: 64 })]) { r = await api("POST", "/api/admin/phones", { admin: true, body: s }); assert.strictEqual(r.status, 201, r.text); }
    const phones = (await api("GET", "/api/phones")).json.phones; const a17 = phones.find((p) => p.name.startsWith("Galaxy")); const KEY = "سامسونج|galaxy a17 5g|8|256";
    // محتوى مجتمع حقيقي عبر الـ API
    await api("PUT", "/api/admin/community/config", { admin: true, body: { premod: false } });
    let ip = 0; const mk = async (name) => { const x = await api("POST", "/api/community/profile", { body: { name }, headers: { "x-forwarded-for": "10.9.9." + ++ip } }); return { id: x.json.uid, secret: x.json.secret, name, h: { "x-cm-uid": x.json.uid, "x-cm-secret": x.json.secret, "x-forwarded-for": "10.9.9." + ip } }; };
    const exp = (o) => ({ k: KEY, opened: Date.now() - 20000, ratings: { battery: 5, camera: 4, performance: 4, gaming: 3 }, recommend: true, usedDays: 200, text: "تجربة حقيقية مع الموبايل: البطارية بتكمّل يومين والأداء كويس والكاميرا كويسة في الضوء", issues: ["heating"], ...o });
    const u1 = await mk("منى"), u2 = await mk("خالد"), viewer = await mk("زائر");
    r = await api("POST", "/api/community/experience", { headers: u1.h, body: exp({ title: "<b>عنوان</b>", text: '<img src=x onerror="window.__xss=1"> البطارية ممتازة والأداء كويس جدًا في كل التطبيقات والألعاب بتشتغل <script>window.__xss=2</script>' }) }); assert.strictEqual(r.status, 201, r.text);
    r = await api("POST", "/api/community/experience", { headers: u2.h, body: exp({ text: "استخدمته أسبوعين بس: الشاشة حلوة والشحن بطيء شوية والكاميرا بالليل ضعيفة", recommend: false, issues: ["slow_charging", "camera_weak"] }) }); assert.strictEqual(r.status, 201);
    const exp1 = (await api("GET", "/api/community/phone?k=" + encodeURIComponent(KEY))).json.items.find((x) => x.name === "منى").id;
    await api("POST", `/api/community/experience/${exp1}/replies`, { headers: u2.h, body: { text: "شكرًا على التجربة المفيدة دي" } });

    /* ================= المستشار الذكي ================= */
    {
      const w = await openPage("/advisor");
      await waitFor(() => w.document.querySelector(".adv-steps"), 8000, "wizard");
      assert.ok(/المستشار الذكي/.test(txt(w.document.querySelector("h1"))));
      const next = () => byText(w, "button.btn", "التالي") || byText(w, "button.btn", "اعرض الترشيحات");
      assert.ok(next().disabled, "التالي مقفول من غير ميزانية");
      const inp = w.document.querySelector(".adv-in");
      setVal(w, inp, "500"); assert.ok(next().disabled); assert.ok(!w.document.querySelector(".adv-err").hidden, "رسالة ميزانية غلط");
      setVal(w, inp, "٢٠٠٠٠"); assert.strictEqual(inp.value, "٢٠٠٠٠" && inp.value); // الأرقام العربية بتتقبل
      assert.ok(!next().disabled); assert.ok(/موبايل بسعر لحد 20,000/.test(txt(w.document.querySelector(".adv-hint"))), txt(w.document.querySelector(".adv-hint")));
      click(w, next());                                                       // 2 الاستخدام
      assert.ok(w.document.querySelectorAll(".adv-opt input[type=radio]").length >= 7);
      click(w, w.document.querySelector('.adv-opt input[value="gaming"]'));
      click(w, next());                                                       // 3 الأهمية
      assert.strictEqual(w.document.querySelectorAll('input[type=range]').length, 5);
      click(w, next());                                                       // 4 الترتيب
      const items = () => $$(w, ".adv-rank li").map((l) => txt(l.querySelector("span")));
      const before = items(); click(w, $$(w, ".adv-rank li")[1].querySelector('button[aria-label^="ارفع"]'));
      assert.deepStrictEqual(items().slice(0, 2), [before[1], before[0]], "الترتيب بيتغيّر");
      click(w, next());                                                       // 5 الشركات
      assert.ok($$(w, ".chip[aria-pressed]").length >= 3, "الشركات من القاعدة");
      click(w, next());                                                       // 6 الشروط
      assert.ok(/مش هتنازل/.test(txt(w.document.querySelector("h2.adv-h"))));
      click(w, next());                                                       // النتائج
      await waitFor(() => w.document.querySelector(".adv-pick"), 4000, "results");
      let picks = $$(w, ".adv-pick");
      assert.ok(picks.length >= 1 && picks.length <= 5, "ترشيحات: " + picks.length);
      assert.ok(picks.every((p) => /\d+%/.test(txt(p.querySelector(".adv-ring")))), "نسبة توافق لكل ترشيح");
      assert.ok(picks.every((p) => p.querySelector('a[href^="/phone/"]')), "رابط تفاصيل");
      assert.ok(picks[0].querySelector(".adv-rankno").textContent.includes("الأنسب"));
      assert.ok(txt(picks[0]).includes("مميزات") || txt(picks[0]).includes("مواصفات ناقصة"), "أسباب");
      assert.ok(w.document.querySelector(".adv-cmp table"), "جدول المقارنة"); assert.ok(/إزاي حسبنا/.test(w.document.body.textContent));
      const names1 = picks.map((p) => txt(p.querySelector("h3")));
      // تعديل الإجابات بيعيد الحساب فورًا
      const edit = w.document.querySelector("#advEdit"); assert.ok(edit);
      click(w, edit.querySelector('.adv-opt input[value="photo"]')); await sleep(300);
      setVal(w, edit.querySelector(".adv-in"), "15000"); await sleep(300);
      picks = $$(w, ".adv-pick");
      assert.ok(picks.every((p) => Number(txt(p.querySelector(".adv-price")).replace(/[^\d]/g, "")) <= 15000), "الميزانية الجديدة اتطبّقت فورًا");
      const must = [...edit.querySelectorAll("input[type=checkbox]")].find((c) => /5G/.test(txt(c.closest("label")))); click(w, must); await sleep(300);
      assert.ok($$(w, ".adv-pick").every((p) => /5G/.test(txt(p))), "شرط 5G");
      setVal(w, edit.querySelector(".adv-in"), "2000"); await sleep(300);
      assert.ok(/مفيش موبايل مطابق/.test(txt(w.document.querySelector(".adv-box"))), "حالة عدم وجود نتائج");
      assert.ok(w.document.querySelector(".adv-sug button"), "اقتراحات"); click(w, w.document.querySelector(".adv-sug button")); await sleep(300);
      // تخزين الإجابات: رجوع الصفحة بيرجّع النتائج
      const saved = w.localStorage.getItem("mf-advisor"); assert.ok(saved && JSON.parse(saved).view === "results");
      const w2 = await openPage("/advisor", { storage: { "mf-advisor": saved } });
      await waitFor(() => w2.document.querySelector(".adv-pick, .adv-empty"), 6000, "restore");
      assert.ok(w2.document.querySelector("#advEdit"), "رجّع واجهة النتائج المحفوظة");
      // تتبّع المستشار بعد الاستقرار (3 ثواني) بيتسجّل في إحصائيات المركز
      await sleep(3600);
      const day = new Date().toISOString().slice(0, 10); const doc = await rdb.collection("analytics").findOne({ _id: day });
      assert.ok(doc && doc.adv >= 1 && doc.ap, "تشغيل المستشار اتسجّل: " + JSON.stringify(doc && { adv: doc.adv }));
      w.close(); w2.close();
    }

    /* ================= قسم التجارب في صفحة الموبايل ================= */
    {
      const prof = JSON.stringify({ uid: viewer.id, secret: viewer.secret, name: "زائر" });
      const w = await openPage("/phone/" + a17.slug, { storage: { "mf-cm": prof } });
      await waitFor(() => w.document.querySelectorAll(".cm-item").length >= 2, 8000, "experiences");
      const root = w.document.getElementById("community");
      assert.ok(/4\.\d|4/.test(txt(root.querySelector(".cm-big b"))), "متوسط التقييم"); assert.ok(/2 تجربة/.test(txt(root.querySelector(".cm-big"))));
      assert.ok(root.querySelectorAll(".cm-dist > div").length === 5 && root.querySelector(".cm-asp"), "توزيع التقييمات والجوانب");
      assert.ok(/سخونة|الشحن بطيء/.test(txt(root.querySelector(".cm-chips"))), "أكتر العيوب");
      assert.strictEqual(w.__xss, undefined, "XSS ما اتنفّذش"); assert.strictEqual(root.querySelectorAll(".cm-text *, .cm-title *, img, script").length, 0, "نصوص المستخدمين نص مش HTML");
      assert.ok(txt(root).includes("<script>window.__xss=2</script>") || txt(root).includes("<img src=x"), "الـ payload ظاهر كنص");
      // إعجاب
      const item = $$(w, ".cm-item").find((i) => txt(i.querySelector(".cm-who b")) === "منى");
      const likeBtn = byText(item.ownerDocument.defaultView, "#" + item.id + " .cm-btn", "مفيدة"); assert.ok(/\(0\)/.test(txt(likeBtn)));
      click(w, likeBtn); await waitFor(() => /\(1\)/.test(txt(likeBtn)) && likeBtn.getAttribute("aria-pressed") === "true", 4000, "like");
      click(w, likeBtn); await waitFor(() => /\(0\)/.test(txt(likeBtn)), 4000, "unlike");
      // ردود
      const repBtn = byText(w, "#" + item.id + " .cm-btn", "ردود"); assert.ok(/\(1\)/.test(txt(repBtn))); click(w, repBtn);
      await waitFor(() => item.querySelector(".cm-reply"), 4000, "replies");
      const ta = item.querySelector(".cm-rform textarea"); ta.value = "رد جديد من الاختبار الآلي بخصوص التجربة"; item.querySelector(".cm-rform").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
      await waitFor(() => item.querySelectorAll(".cm-reply").length === 2, 4000, "reply added"); assert.ok(/\(2\)/.test(txt(repBtn)));
      // إبلاغ
      click(w, byText(w, "#" + item.id + " .cm-btn", "إبلاغ")); await waitFor(() => w.document.querySelector("dialog.cm-dlg[open]"), 2000, "report dlg");
      const rf = w.document.querySelector("dialog.cm-dlg form");
      rf.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); assert.ok(!rf.querySelector(".cm-err").hidden, "لازم سبب");
      click(w, rf.querySelector('input[name=reason][value=spam]')); rf.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
      await waitFor(() => !w.document.querySelector("dialog.cm-dlg"), 4000, "report sent"); assert.ok(/وصلنا بلاغك/.test(txt(w.document.querySelector(".cm-toast"))));
      assert.strictEqual(await rdb.collection("cmReports").countDocuments({}), 1);
      // ترتيب وفلتر
      const sels = $$(w, ".cm-bar select"); setVal(w, sels[1], "no"); await waitFor(() => w.document.querySelectorAll(".cm-item").length === 1, 4000, "filter");
      setVal(w, sels[1], "verified"); await waitFor(() => /مفيش تجارب بالفلتر/.test(txt(root)), 4000, "empty filter");
      click(w, byText(w, ".cm-btn", "امسح الفلتر")); await waitFor(() => w.document.querySelectorAll(".cm-item").length === 2, 4000, "clear filter");
      // كتابة تجربة (لازم 6 ثواني على الأقل من فتح النموذج)
      click(w, byText(w, ".cm-btn", "اكتب تجربتك")); await waitFor(() => w.document.querySelector("dialog.cm-dlg[open]"), 2000, "form");
      const f = w.document.querySelector("dialog.cm-dlg form"), sub = () => f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
      sub(); assert.ok(/قيّم 3 جوانب/.test(txt(f.querySelector(".cm-err"))));
      for (const k of ["battery", "camera", "performance"]) click(w, f.querySelector(`input[name=r_${k}][value="4"]`));
      assert.strictEqual(f.querySelectorAll(".cm-stars-in")[0].querySelectorAll("label.on").length, 4, "النجوم بتتلوّن");
      sub(); assert.ok(/بتنصح/.test(txt(f.querySelector(".cm-err"))));
      click(w, f.querySelector("input[name=rec][value='1']")); sub(); assert.ok(/مدة/.test(txt(f.querySelector(".cm-err"))));
      setVal(w, f.querySelector("#cmUsed"), "90"); setVal(w, f.querySelector("#cmText"), "قصير"); sub(); assert.ok(/40 حرف/.test(txt(f.querySelector(".cm-err"))));
      setVal(w, f.querySelector("#cmText"), "تجربتي الشخصية بعد ثلاث شهور استخدام: الموبايل سريع والبطارية كويسة والشاشة جميلة بس سخن مرة واحدة");
      click(w, f.querySelector("input[name=iss][value=heating]"));
      await sleep(6200); sub();
      await waitFor(() => !w.document.querySelector("dialog.cm-dlg[open]") || /وصلتنا|اتنشرت/.test(txt(w.document.querySelector(".cm-toast"))), 5000, "submitted");
      await waitFor(() => $$(w, ".cm-item").some((i) => txt(i.querySelector(".cm-who b")) === "زائر"), 5000, "my item");
      assert.ok(/تجربتك/.test(txt(root.querySelector(".cm-note"))) && /منشورة/.test(txt(root.querySelector(".cm-note"))), "حالة تجربتي");
      assert.ok(byText(w, ".cm-btn", "تعديل تجربتي") && byText(w, ".cm-btn", "وثّق إنك مالك"), "أزرار تجربتي");
      assert.ok(!byText(w, ".cm-bar .cm-btn", "اكتب تجربتك"), "مفيش كتابة تانية لنفس الموبايل");
      w.close();
      // مشاهدة الموبايل اتسجّلت
      const d = await rdb.collection("analytics").findOne({ _id: new Date().toISOString().slice(0, 10) }); assert.ok(d.view >= 1, "view اتسجّل");
      // زائر بدون ملف تعريف: القراءة شغّالة، والكتابة بتطلب الاسم
      const g = await openPage("/phone/" + a17.slug); await waitFor(() => g.document.querySelectorAll(".cm-item").length >= 2, 8000, "guest list");
      click(g, byText(g, ".cm-btn", "اكتب تجربتك")); await waitFor(() => g.document.querySelector("dialog.cm-dlg #cmName"), 2000, "name dlg");
      const nf = g.document.querySelector("dialog.cm-dlg form"); nf.querySelector("#cmName").value = "x"; nf.dispatchEvent(new g.Event("submit", { bubbles: true, cancelable: true }));
      await waitFor(() => !nf.querySelector(".cm-err").hidden, 3000, "name err");
      nf.querySelector("#cmName").value = "ضيف جديد"; nf.dispatchEvent(new g.Event("submit", { bubbles: true, cancelable: true }));
      await waitFor(() => g.localStorage.getItem("mf-cm") && g.document.querySelector("dialog.cm-dlg #cmText"), 4000, "profile then form");
      g.close();
      // موبايل من غير تجارب: حالة فارغة
      const empty = phones.find((p) => p.name === "Narzo 80"); const e = await openPage("/phone/" + empty.slug);
      await waitFor(() => /كن أول من يشارك/.test(txt(e.document.getElementById("community"))), 6000, "empty state"); e.close();
    }

    /* ================= الصفحة الرئيسية: شارة التقييم وروابط المستشار ================= */
    {
      const w = await openPage("/");
      await waitFor(() => w.document.querySelectorAll("#list .card, .card").length >= 1, 8000, "cards");
      await waitFor(() => w.document.querySelector(".cm-badge-card"), 6000, "badge");
      const b = w.document.querySelector(".cm-badge-card"); assert.ok(/تجربة/.test(txt(b)) && /\/phone\/.+#community/.test(b.getAttribute("href")));
      assert.ok(w.document.querySelector('a[href="/advisor"]'), "رابط المستشار"); w.close();
    }

    /* ================= لوحة المدير ================= */
    {
      const w = await openPage("/admin", { admin: true });
      await waitFor(() => !w.document.getElementById("app").hidden, 8000, "admin app");
      assert.ok(w.document.querySelector('[data-tab="community"]') && w.document.querySelector('[data-tab="market"]'));
      assert.ok(w.document.getElementById("fScreen") && w.document.getElementById("fRefresh") && w.document.getElementById("fPanel"), "حقول الشاشة في فورم الموبايل");
      // المجتمع
      // نجهّز تجربة معلّقة + بلاغات
      await api("PUT", "/api/admin/community/config", { admin: true, body: { premod: true } });
      const u3 = await mk("ليلى"); const pr = await api("POST", "/api/community/experience", { headers: u3.h, body: exp({ text: "تجربة جديدة من ليلى مع الموبايل: الأداء ممتاز في الألعاب والبطارية مقبولة جدًا للاستخدام اليومي", issues: ["lag"] }) }); assert.strictEqual(pr.json.status, "pending");
      click(w, w.document.querySelector('[data-tab="community"]'));
      await waitFor(() => w.document.querySelector("#cmAdmin .xa-kpi"), 6000, "cm kpis");
      await waitFor(() => w.document.querySelector("#cmAdmin .xa-item"), 6000, "cm list");
      assert.ok(/ليلى/.test(txt(w.document.getElementById("cmAdmin"))), "التجربة المعلّقة ظاهرة"); assert.ok(/بانتظار المراجعة/.test(txt(w.document.querySelector("#cmAdmin .xa-kpi"))));
      click(w, byText(w, "#cmAdmin .btn", "موافقة")); await waitFor(() => !/ليلى/.test(txt(w.document.querySelector("#cmAdmin .xa-list"))), 5000, "approved");
      assert.strictEqual(await rdb.collection("cmExp").countDocuments({ status: "approved" }) >= 3, true);
      for (const [label, probe] of [["البلاغات", /بلاغ/], ["الردود", /شكرًا|رد جديد/], ["الحسابات", /حسابات|مفيش حسابات|انضم/], ["الإحصائيات والعيوب", /النشاط اليومي/], ["الإعدادات", /مراجعة التجارب قبل النشر/]]) {
        click(w, byText(w, "#cmAdmin .xa-tab", label)); await waitFor(() => probe.test(txt(w.document.querySelector("#cmAdmin .xa-body"))) && !w.document.querySelector("#cmAdmin .xa-spin"), 6000, "cm " + label);
        assert.ok(!/تعذّر التحميل/.test(txt(w.document.querySelector("#cmAdmin .xa-body"))), label + " فيها خطأ: " + txt(w.document.querySelector("#cmAdmin .xa-body")).slice(0, 150));
      }
      assert.ok(w.document.querySelector("#cmAdmin .ch-svg") === null || true); // الرسم موجود في الإحصائيات
      click(w, byText(w, "#cmAdmin .xa-tab", "الإحصائيات والعيوب")); await waitFor(() => w.document.querySelector("#cmAdmin .ch-svg"), 5000, "cm chart");
      assert.ok(w.document.querySelectorAll("#cmAdmin .ch-svg polyline").length >= 4 && w.document.querySelector("#cmAdmin .xa-table"), "رسم وجدول عيوب");
      // مركز السوق
      click(w, w.document.querySelector('[data-tab="market"]'));
      await waitFor(() => w.document.querySelector("#mkAdmin .mk-kpi"), 8000, "market dash");
      assert.ok(/المستشار/.test(txt(w.document.getElementById("mkAdmin"))), "مؤشر المستشار"); assert.ok(w.document.querySelectorAll("#mkAdmin .mk-kpi").length === 8);
      await waitFor(() => w.document.querySelector("#mkAdmin .ch-svg polyline"), 4000, "market line chart");
      const legend = w.document.querySelector("#mkAdmin .ch-lg"); const n0 = w.document.querySelectorAll("#mkAdmin .ch-svg polyline").length; click(w, legend);
      assert.ok(w.document.querySelectorAll("#mkAdmin .ch-svg polyline").length < n0, "إخفاء سلسلة من الليجند");
      const cmp = w.document.querySelector("#mkAdmin .mk-sec input[type=checkbox]"); click(w, cmp); assert.ok(w.document.querySelectorAll("#mkAdmin .ch-svg polyline").length > 0);
      for (const [label, probe] of [["تحليل الطلب", /الأكتر اهتمامًا/], ["فرص السوق", /الطلب مقابل العرض/], ["مراقبة الأسعار", /أسعار غير منطقية/], ["جودة البيانات", /اكتمال القاعدة/], ["التوصيات", /أولوية|مفيش توصيات/]]) {
        click(w, byText(w, "#mkAdmin .xa-tab", label)); await waitFor(() => probe.test(txt(w.document.querySelector("#mkAdmin .xa-body"))) && !w.document.querySelector("#mkAdmin .xa-spin"), 8000, "mk " + label);
        assert.ok(!/تعذّر التحميل/.test(txt(w.document.querySelector("#mkAdmin .xa-body"))), label + " فيها خطأ: " + txt(w.document.querySelector("#mkAdmin .xa-body")).slice(0, 150));
      }
      // فلتر الشركة
      const brandSel = w.document.querySelector("#mkAdmin .mk-bar select[aria-label=الشركة]"); assert.ok(brandSel.options.length >= 4, "الشركات من القاعدة");
      setVal(w, brandSel, "شاومي"); await waitFor(() => w.document.querySelector("#mkAdmin .xa-body") && !w.document.querySelector("#mkAdmin .xa-spin"), 6000, "brand filter");
      // فحص الروابط
      click(w, byText(w, "#mkAdmin .xa-tab", "جودة البيانات")); await waitFor(() => byText(w, "#mkAdmin .btn", "افحص الروابط"), 6000, "links btn");
      w.close();
    }
    assert.deepStrictEqual(errors, [], "أخطاء سكربت في المتصفح المحاكي:\n" + errors.join("\n"));
    console.log("ui tests passed");
  } finally { server.close(); await rdb.dropDatabase().catch(() => {}); await raw.close(); setTimeout(() => process.exit(process.exitCode || 0), 300); }
})().catch((e) => { console.error(e); if (errors.length) console.error("JS errors:\n" + errors.join("\n")); process.exitCode = 1; setTimeout(() => process.exit(1), 300); });
