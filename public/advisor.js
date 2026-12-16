"use strict";
// واجهة «المستشار الذكي»: خطوات متعددة، نتائج بنسبة توافق، مقارنة، وتعديل الإجابات مع إعادة حساب فورية.
// الحساب كله في advisor-engine.js (نفس الخوارزمية المختبرة). كل النصوص بتتعرض بـ textContent (مفيش innerHTML بالبيانات).
(function () {
  const A = window.Advisor, LB = window.CM_LABELS || { ISSUES: {} };
  const root = document.getElementById("advisor");
  if (!A || !root || !window.H) return;

  const { h, clear, fmt } = window.H;
  const toLatin = (s) => String(s).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\d]/g, "");

  const KEY = "mf-advisor";
  const S = { phones: [], comm: {}, answers: A.defaults(), step: 0, view: "wizard", ranked: false };
  const store = {
    load() { try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d && typeof d === "object") return d; } catch { /* تخزين غير متاح */ } return null; },
    save() { try { localStorage.setItem(KEY, JSON.stringify({ answers: S.answers, step: S.step, view: S.view })); } catch { /* ignore */ } },
  };

  const CRIT_HINT = { camera: "جودة الصور والفيديو", gaming: "ألعاب سلسة", battery: "تكمّل اليوم", performance: "سرعة وتعدد مهام", screen: "نعومة ووضوح" };
  const LEVEL = ["مش مهم", "مهم شوية", "عادي", "مهم", "مهم جدًا", "أهم حاجة"];
  const QUICK = [8000, 12000, 15000, 20000, 30000, 50000];
  const STEPS = [
    { id: "budget", t: "الميزانية", r: secBudget }, { id: "use", t: "الاستخدام", r: secUse }, { id: "importance", t: "الأهمية", r: secImportance },
    { id: "ranking", t: "الأولويات", r: secRanking }, { id: "brands", t: "الشركات", r: secBrands }, { id: "must", t: "مش هتنازل عن", r: secMust },
  ];
  const budgetOk = () => S.answers.budget >= 1000 && S.answers.budget <= 500000;

  /* ---------- تحميل البيانات الفعلية ---------- */
  async function load() {
    clear(root).append(h("div", { class: "adv-loading", role: "status" }, h("span", { class: "adv-spin", "aria-hidden": "true" }), " جاري تجهيز المستشار..."));
    try {
      const [pr, cr] = await Promise.all([fetch("/api/phones"), fetch("/api/community/summaries").catch(() => null)]);
      if (!pr.ok) throw new Error("phones");
      const d = await pr.json();
      S.phones = (Array.isArray(d) ? d : d.phones || []).filter((p) => p && Number.isFinite(p.price));
      S.comm = cr && cr.ok ? await cr.json().catch(() => ({})) : {};
    } catch {
      clear(root).append(h("div", { class: "adv-card adv-empty" }, h("p", { class: "adv-err", role: "alert", text: "مقدرناش نحمّل الموبايلات. اتأكد من النت وجرّب تاني." }), h("button", { class: "btn", type: "button", onclick: load, text: "حاول تاني" })));
      return;
    }
    if (!S.phones.length) { clear(root).append(h("div", { class: "adv-card adv-empty" }, h("p", { text: "لسه مفيش موبايلات في الموقع. ارجع بعد شوية." }), h("a", { class: "btn ghost", href: "/", text: "الرئيسية" }))); return; }
    const saved = store.load();
    if (saved) {
      const a = A.normalizeAnswers(saved.answers);
      S.answers = a.error ? { ...A.defaults(), ...(saved.answers && typeof saved.answers === "object" ? { use: saved.answers.use } : {}) } : a;
      S.step = Number.isInteger(saved.step) ? Math.min(STEPS.length - 1, Math.max(0, saved.step)) : 0;
      S.view = saved.view === "results" && budgetOk() ? "results" : "wizard";
    }
    S.answers.ranking = S.answers.ranking || [];
    render();
  }

  /* ---------- أقسام الأسئلة (بتتستخدم في الخطوات وفي لوحة التعديل) ---------- */
  function secBudget(on) {
    const a = S.answers;
    const hint = h("p", { class: "adv-hint", "aria-live": "polite" });
    const err = h("p", { class: "adv-err", role: "alert", hidden: true });
    const range = h("input", { class: "adv-range", type: "range", min: 3000, max: 100000, step: 500, value: Math.min(100000, Math.max(3000, a.budget || 15000)), "aria-label": "الميزانية بالجنيه" });
    const input = h("input", { class: "adv-in", type: "text", inputmode: "numeric", autocomplete: "off", id: "advBudget" + Math.random().toString(36).slice(2, 6), value: a.budget ? fmt(a.budget) : "", placeholder: "مثلًا 15,000", "aria-label": "الميزانية بالجنيه" });
    const upd = () => {
      const ok = budgetOk();
      err.hidden = ok || !a.budget; err.textContent = "اكتب ميزانية بين 1,000 و500,000 جنيه";
      const lim = a.budget * (1 + a.flex);
      const n = ok ? S.phones.filter((p) => p.price <= lim && (a.allowCn || !p.cn)).length : 0;
      hint.textContent = ok ? (n ? `فيه ${fmt(n)} موبايل بسعر لحد ${fmt(Math.round(lim))} جنيه.` : "مفيش موبايلات بالسعر ده. جرّب ترفع الميزانية.") : "";
    };
    const set = (v, fromInput) => { a.budget = v; if (!fromInput) input.value = v ? fmt(v) : ""; range.value = Math.min(100000, Math.max(3000, v || 3000)); upd(); store.save(); on(); };
    input.addEventListener("input", () => { const n = parseInt(toLatin(input.value), 10); set(Number.isFinite(n) ? n : 0, true); });
    input.addEventListener("blur", () => { if (a.budget) input.value = fmt(a.budget); });
    range.addEventListener("input", () => set(Number(range.value)));
    upd();
    return h("div", { class: "adv-field" },
      h("label", { for: input.id, text: "أقصى ميزانية تقدر تدفعها (بالجنيه)" }), input, range,
      h("div", { class: "chips", role: "group", "aria-label": "ميزانيات سريعة" }, QUICK.map((q) => h("button", { class: "chip", type: "button", "aria-pressed": String(a.budget === q), onclick: (e) => { set(q); e.currentTarget.parentNode.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === e.currentTarget))); }, text: fmt(q) }))),
      err, hint,
      h("fieldset", null, h("legend", { text: "لو لقيت موبايل أحسن بزيادة بسيطة؟" }),
        h("div", { class: "adv-row" }, [[0, "في حدود ميزانيتي بس"], [0.1, "ممكن أزود 10%"], [0.2, "ممكن أزود 20%"]].map(([v, t]) => {
          const id = "fx" + v + Math.random().toString(36).slice(2, 5);
          return h("label", { class: "adv-opt" + (a.flex === v ? " sel" : ""), for: id }, h("input", { type: "radio", name: "flex" + id.slice(-3), id, checked: a.flex === v, onchange: (e) => { a.flex = v; e.target.closest(".adv-row").querySelectorAll(".adv-opt").forEach((o) => o.classList.toggle("sel", o.contains(e.target))); upd(); store.save(); on(); } }), h("span", null, t));
        }))));
  }

  function secUse(on) {
    const a = S.answers, name = "use" + Math.random().toString(36).slice(2, 6);
    return h("fieldset", { class: "adv-field" }, h("legend", { text: "هتستخدم الموبايل في إيه أكتر حاجة؟" }),
      h("div", { class: "adv-grid" }, Object.entries(A.USES).map(([k, u]) => h("label", { class: "adv-opt" + (a.use === k ? " sel" : "") },
        h("input", { type: "radio", name, value: k, checked: a.use === k, onchange: (e) => { a.use = k; e.target.closest(".adv-grid").querySelectorAll(".adv-opt").forEach((o) => o.classList.toggle("sel", o.contains(e.target))); store.save(); on(); } }),
        h("span", null, h("b", { text: u.t }), h("small", { text: u.d }))))));
  }

  function secImportance(on) {
    const a = S.answers;
    return h("div", { class: "adv-field" }, h("p", { class: "adv-hint", text: "حدّد أهمية كل جانب بالنسبة لك (من «مش مهم» لـ «أهم حاجة»)." }),
      A.CRITERIA.map((c) => {
        const out = h("output", { text: LEVEL[a.importance[c]] });
        const id = "imp" + c + Math.random().toString(36).slice(2, 5);
        const r = h("input", { class: "adv-range", type: "range", min: 0, max: 5, step: 1, id, value: a.importance[c], "aria-valuetext": LEVEL[a.importance[c]], oninput: (e) => { a.importance[c] = Number(e.target.value); out.textContent = LEVEL[a.importance[c]]; e.target.setAttribute("aria-valuetext", out.textContent); store.save(); on(); } });
        return h("div", { class: "adv-imp" }, h("label", { for: id }, h("b", { text: A.CRIT_LABEL[c] }), h("small", { class: "adv-hint", text: " " + CRIT_HINT[c] })), r, out);
      }));
  }

  const importanceOrder = () => A.CRITERIA.slice().sort((p, q) => S.answers.importance[q] - S.answers.importance[p]);
  function secRanking(on) {
    const a = S.answers;
    if (a.ranking.length !== A.CRITERIA.length) a.ranking = importanceOrder();
    const list = h("ol", { class: "adv-rank", "aria-label": "ترتيب الأولويات من الأهم للأقل" });
    const draw = () => {
      clear(list);
      a.ranking.forEach((c, i) => list.append(h("li", null, h("b", { text: String(i + 1) }), h("span", { text: A.CRIT_LABEL[c] }),
        h("button", { type: "button", "aria-label": `ارفع ${A.CRIT_LABEL[c]} لفوق`, disabled: i === 0, onclick: () => mv(i, -1), text: "↑" }),
        h("button", { type: "button", "aria-label": `نزّل ${A.CRIT_LABEL[c]} لتحت`, disabled: i === a.ranking.length - 1, onclick: () => mv(i, 1), text: "↓" }))));
    };
    const mv = (i, d) => { const j = i + d; if (j < 0 || j >= a.ranking.length) return; [a.ranking[i], a.ranking[j]] = [a.ranking[j], a.ranking[i]]; draw(); store.save(); on(); const b = list.children[j].querySelectorAll("button:not(:disabled)")[d < 0 ? 0 : 1]; if (b) b.focus(); };
    draw();
    return h("div", { class: "adv-field" }, h("p", { class: "adv-hint", text: "رتّب الجوانب من الأهم للأقل. الترتيب بيزوّد وزن الأهم في التقييم." }), list,
      h("div", { class: "adv-row" }, h("button", { class: "chip", type: "button", onclick: () => { a.ranking = importanceOrder(); draw(); store.save(); on(); }, text: "رتّبها حسب الأهمية اللي حدّدتها" })));
  }

  function secBrands(on) {
    const a = S.answers;
    const counts = new Map(); S.phones.forEach((p) => counts.set(p.brand, (counts.get(p.brand) || 0) + 1));
    const brands = [...counts].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0], "ar"));
    const mode = h("div", { class: "adv-row", hidden: !a.brands.length }, [["prefer", "أفضّلها (بس مش لازم)"], ["only", "اعرض منها بس"]].map(([v, t]) => {
      const id = "bm" + v + Math.random().toString(36).slice(2, 5);
      return h("label", { class: "adv-opt" + (a.brandMode === v ? " sel" : ""), for: id }, h("input", { type: "radio", name: "bm" + id.slice(-3), id, checked: a.brandMode === v, onchange: (e) => { a.brandMode = v; mode.querySelectorAll(".adv-opt").forEach((o) => o.classList.toggle("sel", o.contains(e.target))); store.save(); on(); } }), h("span", null, t));
    }));
    const chips = h("div", { class: "chips", role: "group", "aria-label": "الشركات المفضلة" }, brands.map(([b, n]) => h("button", { class: "chip", type: "button", "aria-pressed": String(a.brands.includes(b)), onclick: (e) => {
      a.brands = a.brands.includes(b) ? a.brands.filter((x) => x !== b) : [...a.brands, b];
      e.currentTarget.setAttribute("aria-pressed", String(a.brands.includes(b))); mode.hidden = !a.brands.length; store.save(); on();
    }, text: `${b} (${n})` })));
    return h("div", { class: "adv-field" }, h("p", { class: "adv-hint", text: "اختار الشركات اللي بتفضّلها لو فيه (اختياري)." }), chips, mode,
      h("div", { class: "adv-row" }, h("button", { class: "chip reset", type: "button", onclick: () => { a.brands = []; chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false")); mode.hidden = true; store.save(); on(); }, text: "أي شركة" })));
  }

  function secMust(on) {
    const a = S.answers;
    const box = (key, text, checked, set) => { const id = "mu" + key + Math.random().toString(36).slice(2, 5); return h("label", { class: "adv-opt" + (checked ? " sel" : ""), for: id }, h("input", { type: "checkbox", id, checked, onchange: (e) => { set(e.target.checked); e.target.closest(".adv-opt").classList.toggle("sel", e.target.checked); store.save(); on(); } }), h("span", null, h("b", { text }))); };
    return h("div", { class: "adv-field" },
      h("p", { class: "adv-hint", text: "الحاجات اللي لو مش موجودة مش هتشتري. الموبايل اللي البيان ده مش مسجّل عنده بيظهر بتحذير بدل ما نستبعده." }),
      h("div", { class: "adv-grid" }, Object.entries(A.MUST).map(([k, m]) => box(k, m.t, a.must.includes(k), (v) => { a.must = v ? [...a.must, k] : a.must.filter((x) => x !== k); }))),
      h("div", { class: "adv-grid" }, box("cn", "أقبل النسخ الصينية/غير الرسمية", a.allowCn, (v) => { a.allowCn = v; })));
  }

  /* ---------- الخطوات ---------- */
  function render() { store.save(); S.view === "results" ? renderResults() : renderWizard(); }

  function renderWizard() {
    const st = STEPS[S.step], a = S.answers;
    const nav = h("div", { class: "adv-nav" });
    const body = h("div", { class: "adv-card" });
    const heading = h("h2", { class: "adv-h", tabindex: "-1", text: `${S.step + 1}. ${{ budget: "ميزانيتك", use: "استخدامك", importance: "أهمية كل جانب", ranking: "ترتيب أولوياتك", brands: "الشركات المفضلة", must: "اللي مش هتنازل عنه" }[st.id]}` });
    const nextBtn = h("button", { class: "btn", type: "button", text: S.step === STEPS.length - 1 ? "اعرض الترشيحات" : "التالي", onclick: () => {
      if (!budgetOk()) { S.step = 0; render(); return; }
      if (S.step === STEPS.length - 1) { S.view = "results"; render(); window.scrollTo({ top: 0, behavior: "smooth" }); } else { S.step++; render(); }
    } });
    const sync = () => { nextBtn.disabled = st.id === "budget" && !budgetOk(); };
    const sec = st.r(sync);
    nav.append(h("button", { class: "btn ghost", type: "button", disabled: S.step === 0, text: "السابق", onclick: () => { S.step--; render(); } }), nextBtn);
    body.append(heading, sec, nav);
    sync();
    const tabs = h("ol", { class: "adv-steps", "aria-label": "خطوات المستشار" }, STEPS.map((s, i) => h("li", { class: i === S.step ? "on" : i < S.step ? "done" : "" },
      h("button", { type: "button", "aria-current": i === S.step ? "step" : null, disabled: i > 0 && !budgetOk(), onclick: () => { S.step = i; render(); } }, h("b", { text: i < S.step ? "✓" : String(i + 1) }), h("span", { text: s.t })))));
    clear(root).append(
      h("div", { class: "adv-card" }, h("h1", { class: "adv-h", text: "المستشار الذكي" }), h("p", { class: "adv-sub", text: "جاوب على كام سؤال، وهنقيّم موبايلات الموقع حسب احتياجك ونطلعلك أنسب الترشيحات بنسبة توافق وأسباب واضحة." }),
        tabs, h("div", { class: "adv-bar", role: "progressbar", "aria-valuemin": 1, "aria-valuemax": STEPS.length, "aria-valuenow": S.step + 1 }, h("i", { style: { width: ((S.step + 1) / STEPS.length) * 100 + "%" } }))),
      body);
    heading.focus({ preventScroll: true });
  }

  /* ---------- النتائج ---------- */
  const stars = window.H.stars;
  // الأسماء اللاتينية (المعالج) جوّه <bdi> عشان ما تلخبطش ترتيب الجملة العربية
  const specLine = (p) => [`${p.ram} جيجا رام`, `${fmt(p.storage)} جيجا تخزين`, p.cpu ? h("bdi", { text: p.cpu }) : "المعالج غير مسجّل", Number.isFinite(p.battery) ? `${fmt(p.battery)} مللي أمبير` : null, h("bdi", { text: p.g5 ? "5G" : "4G/غير محدد" })].filter(Boolean).flatMap((x, i) => (i ? [" · ", x] : [x]));
  const screenTxt = (p) => (Number.isFinite(p.refreshRate) || p.panel || Number.isFinite(p.screenSize)) ? [Number.isFinite(p.screenSize) ? p.screenSize + "\"" : null, p.panel, Number.isFinite(p.refreshRate) ? p.refreshRate + "Hz" : null].filter(Boolean).join(" ") : "غير مسجّلة";

  function pickCard(r, i) {
    const p = r.phone;
    const img = /^https:\/\//.test(p.image || "") ? h("img", { src: p.image, alt: `${p.brand} ${p.name}`, loading: "lazy", referrerpolicy: "no-referrer", onerror: (e) => e.target.replaceWith(h("span", { "aria-hidden": "true", text: "📱" })) }) : h("span", { "aria-hidden": "true", text: "📱" });
    const confTxt = { high: "ثقة البيانات: عالية", medium: "ثقة البيانات: متوسطة", low: "ثقة البيانات: منخفضة" }[r.confidence];
    const c = r.community;
    return h("article", { class: "adv-pick" + (i === 0 ? " top" : ""), "aria-label": `الترشيح ${i + 1}: ${p.brand} ${p.name}` },
      h("span", { class: "adv-rankno", text: i === 0 ? "الأنسب لك" : `الترشيح ${i + 1}` }),
      h("div", { class: "adv-img" }, img),
      h("div", { class: "adv-main" },
        h("h3", null, p.name, h("small", { text: p.brand + (r.variants ? ` · متاح بـ ${r.variants} سعة تانية` : "") })),
        h("div", { class: "adv-price" }, fmt(p.price), " ", h("small", { text: "جنيه" })),
        h("div", { class: "adv-specs" }, specLine(p)),
        h("div", { class: "adv-crit" }, A.CRITERIA.map((k) => { const x = r.criteria[k]; return h("div", null, `${A.CRIT_LABEL[k]} (وزن ${x.weight}%)`, x.score === null ? h("div", null, h("i", { class: "na", text: "غير مسجّل" })) : h("div", { class: "b", role: "img", "aria-label": `${x.score}%` }, h("i", { style: { width: x.score + "%" } }))); })),
        c ? h("div", { class: "adv-comm" }, h("span", { class: "adv-stars", "aria-hidden": "true", text: stars(c.avg) }), ` ${c.avg} من 5 · ${fmt(c.n)} تجربة مستخدمين` + (c.rec !== null ? ` · ${Math.round(c.rec * 100)}% بينصحوا` : ""), " · ", h("a", { href: `/phone/${p.slug}#community`, text: "اقرأ التجارب" })) : null,
        h("div", { class: "adv-lists" },
          r.pros.length ? h("div", { class: "pro" }, h("h4", { text: "مميزات تهمّك" }), h("ul", null, r.pros.map((t) => h("li", { text: t })))) : null,
          r.cons.length ? h("div", { class: "con" }, h("h4", { text: "عيوب تأثّر على قرارك" }), h("ul", null, r.cons.map((t) => h("li", { text: t })))) : null,
          r.missing.length ? h("div", { class: "adv-miss" }, h("h4", { text: "مواصفات ناقصة أو غير مؤكدة" }), h("ul", null, r.missing.map((t) => h("li", { text: t })))) : null),
        h("div", { class: "adv-act" }, h("a", { class: "btn small", href: `/phone/${p.slug}`, text: "تفاصيل الموبايل" }), /^https:\/\//.test(p.url || "") ? h("a", { class: "btn small ghost", href: p.url, target: "_blank", rel: "noopener noreferrer nofollow", text: "المصدر" }) : null)),
      h("div", { class: "adv-score" }, h("div", { class: "adv-ring" + (r.weak ? " weak" : ""), style: { "--p": String(r.match) }, role: "img", "aria-label": `نسبة التوافق ${r.match}%` }, h("span", { text: r.match + "%" })), h("div", null, h("div", { text: "نسبة التوافق" }), h("div", { class: "adv-conf " + r.confidence, text: confTxt }))));
  }

  function compareTable(rs) {
    const best = (vals, dir) => { const v = vals.map((x) => (Number.isFinite(x) ? x : null)); const ok = v.filter((x) => x !== null); if (ok.length < 2) return -1; const t = dir > 0 ? Math.max(...ok) : Math.min(...ok); return v.indexOf(t); };
    const rows = [
      ["نسبة التوافق", (r) => r.match + "%", (r) => r.match, 1], ["السعر (جنيه)", (r) => fmt(r.phone.price), (r) => r.phone.price, -1],
      ["المعالج", (r) => r.phone.cpu || "غير مسجّل", (r) => r.phone.cpuScore, 1], ["الرام / التخزين", (r) => `${r.phone.ram} / ${fmt(r.phone.storage)} جيجا`, (r) => r.phone.ram * 1000 + r.phone.storage, 1],
      ["الكاميرا الرئيسية", (r) => (Number.isFinite(r.phone.camera) ? r.phone.camera + " ميجابكسل" : "غير مسجّلة"), (r) => r.phone.camera, 1],
      ["البطارية", (r) => (Number.isFinite(r.phone.battery) ? fmt(r.phone.battery) + " مللي أمبير" : "غير مسجّلة"), (r) => r.phone.battery, 1],
      ["الشاشة", (r) => screenTxt(r.phone), (r) => r.phone.refreshRate, 1], ["5G", (r) => (r.phone.g5 ? "نعم" : "لا/غير محدد"), null, 0],
      ["تقييم المستخدمين", (r) => (r.community ? `${r.community.avg}/5 (${r.community.n})` : "لا يوجد بعد"), (r) => (r.community ? r.community.avg : null), 1],
      ["أهم ميزة", (r) => r.pros[0] || "—", null, 0], ["أهم عيب", (r) => r.cons[0] || "لا يوجد عيب بارز", null, 0],
    ];
    return h("div", { class: "adv-cmp", tabindex: "0", role: "region", "aria-label": "جدول مقارنة الترشيحات" }, h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col", text: "المواصفة" }), rs.map((r) => h("th", { scope: "col" }, h("a", { href: `/phone/${r.phone.slug}`, text: `${r.phone.brand} ${r.phone.name}` }))))),
      h("tbody", null, rows.map(([label, f, num, dir]) => { const b = num && dir ? best(rs.map(num), dir) : -1; return h("tr", null, h("th", { scope: "row", text: label }), rs.map((r, i) => h("td", { class: i === b ? "best" : "", text: f(r) }))); }))));
  }

  let trackT = null, tracked = "";
  function track(R) {
    clearTimeout(trackT);
    if (navigator.doNotTrack === "1" || !R.results) return;
    const w = R.weights, top = Object.keys(w).sort((p, q) => w[q] - w[p])[0];
    const sig = JSON.stringify([R.answers.budget, R.answers.use, top, R.bestMatch]);
    if (sig === tracked) return;
    trackT = setTimeout(() => { // بعد ما الزائر يستقر على النتيجة (مش كل حركة سلايدر)
      tracked = sig;
      try { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ t: "adv", b: R.answers.budget, u: R.answers.use, p: top, m: R.bestMatch, nr: R.results.length }) }).catch(() => {}); } catch { /* مش حرج */ }
    }, 3000);
  }

  function fillResults(box) {
    const R = A.recommend(S.phones, S.answers, { community: S.comm, labels: LB.ISSUES });
    clear(box);
    if (R.error) { box.append(h("p", { class: "adv-err", role: "alert", text: R.error })); return; }
    const a = R.answers;
    box.append(h("div", { class: "adv-weights", "aria-label": "وزن كل جانب في التقييم" }, h("span", { class: "adv-hint", text: "وزن كل جانب في التقييم:" }), A.CRITERIA.map((c) => h("span", { class: "adv-w" }, A.CRIT_LABEL[c] + " ", h("b", { text: R.weights[c] + "%" })))));
    if (!R.results.length) {
      box.append(h("div", { class: "adv-card adv-empty", role: "status" }, h("h2", { class: "adv-h", text: "مفيش موبايل مطابق لكل شروطك" }), h("p", { class: "adv-sub", text: `راجعنا ${fmt(R.excluded.total)} موبايل ومفيش واحد مطابق.` }),
        R.suggestions.length ? h("div", { class: "adv-sug" }, R.suggestions.map((s) => h("button", { class: "btn ghost", type: "button", text: s.text, onclick: () => {
          if (s.type === "budget") S.answers.budget = s.budget; else if (s.type === "must") S.answers.must = S.answers.must.filter((m) => m !== s.must); else if (s.type === "brand") S.answers.brandMode = "prefer";
          store.save(); renderResults(); } }))) : null));
      track(R); return;
    }
    if (R.bestMatch < A.WEAK_BELOW) box.append(h("div", { class: "adv-warn", role: "status" }, h("b", { text: "الترشيحات ضعيفة نسبيًا لأولوياتك. " }), "أفضل نسبة توافق ", h("b", { text: R.bestMatch + "%" }), " بس. ممكن ترفع الميزانية أو تخفّف شرط عشان تلاقي اختيارات أقوى."));
    box.append(h("div", { class: "adv-res" }, R.results.map((r, i) => pickCard(r, i))));
    if (R.results.length > 1) box.append(h("h2", { class: "adv-h", text: "مقارنة بين الترشيحات" }), compareTable(R.results));
    const ex = R.excluded, why = [];
    if (ex.overBudget) why.push(`${fmt(ex.overBudget)} أغلى من ميزانيتك`);
    if (ex.chinese) why.push(`${fmt(ex.chinese)} نسخة صينية`);
    if (ex.brand) why.push(`${fmt(ex.brand)} من شركات تانية`);
    for (const [m, n] of Object.entries(ex.must)) why.push(`${fmt(n)} مش مطابق لـ«${A.MUST[m].t}»`);
    box.append(h("div", { class: "adv-card" }, h("h2", { class: "adv-h", text: "إزاي حسبنا؟" }),
      h("p", { class: "adv-sub", text: `قيّمنا ${fmt(R.considered)} موبايل مناسب من ${fmt(ex.total)} في الموقع` + (why.length ? ` (استبعدنا: ${why.join("، ")})` : "") + ". النسبة بتجمع: مدى ملاءمة المواصفات لأولوياتك (70%)، السعر مقابل ميزانيتك (14%)، شركتك المفضلة (6% لو حدّدتها)، وتجارب المستخدمين الفعلية (10% لو فيه 3 تجارب على الأقل). أي مواصفة مش مسجّلة بنقولك عليها ومش بنخمّنها." }),
      R.notes.length ? h("ul", { class: "adv-notes" }, R.notes.map((n) => h("li", { text: n }))) : null));
    track(R);
  }

  function renderResults() {
    const a = S.answers;
    const box = h("div", { class: "adv-box", "aria-live": "polite" });
    const redo = () => fillResults(box);
    let t = null;
    const live = () => { clearTimeout(t); t = setTimeout(() => { store.save(); redo(); }, 120); }; // إعادة حساب فورية بعد كل تعديل
    const panel = h("details", { class: "adv-edit", id: "advEdit" }, h("summary", null, "تعديل إجاباتك (النتائج بتتحدّث فورًا)"),
      h("div", { class: "adv-edit-body" }, [["الميزانية", secBudget], ["الاستخدام", secUse], ["أهمية كل جانب", secImportance], ["ترتيب الأولويات", secRanking], ["الشركات", secBrands], ["مش هتنازل عن", secMust]].map(([t2, f]) => h("section", { class: "adv-sec" }, h("h3", { text: t2 }), f(live)))));
    const openEdit = () => { panel.open = true; panel.scrollIntoView({ behavior: "smooth", block: "start" }); };
    const tag = (txt) => h("button", { class: "adv-tag edit", type: "button", onclick: openEdit, "aria-label": `عدّل: ${txt}`, text: txt });
    clear(root).append(
      h("div", { class: "adv-card" }, h("h1", { class: "adv-h", text: "ترشيحاتك" }),
        h("div", { class: "adv-sum" }, tag(`الميزانية ${fmt(a.budget)}` + (a.flex ? ` (+${a.flex * 100}%)` : "")), tag(A.USES[a.use].t),
          a.brands.length ? tag((a.brandMode === "only" ? "من: " : "تفضيل: ") + a.brands.join("، ")) : null, a.must.length ? tag(`${a.must.length} شرط أساسي`) : null,
          h("button", { class: "chip", type: "button", text: "ابدأ من الأول", onclick: () => { S.view = "wizard"; S.step = 0; render(); window.scrollTo({ top: 0 }); } }))),
      panel, box);
    redo();
  }

  load();
})();
