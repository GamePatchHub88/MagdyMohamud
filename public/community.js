"use strict";
// قسم «تجارب المستخدمين» في صفحة الموبايل: عرض، كتابة تجربة، ردود، إعجاب، بلاغ، وإثبات ملكية.
// الهوية: ملف تعريف خفيف (اسم + سرّ عشوائي في المتصفح). كل نصوص المستخدمين بتتعرض بـ textContent (مفيش XSS).
(function () {
  const root = document.getElementById("community");
  if (!root || !window.H) return;
  const { h, clear, fmt, stars, ago } = window.H;
  const LB = window.CM_LABELS || { ASPECTS: {}, ISSUES: {}, REPORT_REASONS: {} };
  const KEY = root.dataset.key;
  const PKEY = "mf-cm";
  const USED = [[7, "أقل من أسبوعين"], [30, "حوالي شهر"], [90, "3 شهور"], [180, "6 شهور"], [365, "سنة تقريبًا"], [730, "سنتين تقريبًا"], [1095, "3 سنين أو أكتر"]];
  const SORTS = [["newest", "الأحدث"], ["helpful", "الأكتر فائدة"], ["high", "الأعلى تقييمًا"], ["low", "الأقل تقييمًا"]];
  const FILTERS = [["", "كل التجارب"], ["verified", "مالك موثّق بس"], ["recent", "آخر 90 يوم"], ["issues", "فيها عيوب"], ["yes", "بينصحوا بالشراء"], ["no", "مش بينصحوا"]];

  /* ---------- الهوية والاتصال ---------- */
  const profile = () => { try { const p = JSON.parse(localStorage.getItem(PKEY) || "null"); return p && p.uid && p.secret ? p : null; } catch { return null; } };
  const setProfile = (p) => { try { p ? localStorage.setItem(PKEY, JSON.stringify(p)) : localStorage.removeItem(PKEY); } catch { /* تخزين غير متاح */ } };
  async function api(path, { method = "GET", body, form } = {}) {
    const headers = {}, p = profile();
    if (p) { headers["x-cm-uid"] = p.uid; headers["x-cm-secret"] = p.secret; }
    let b;
    if (form) b = form; else if (body !== undefined) { headers["content-type"] = "application/json"; b = JSON.stringify(body); }
    let r;
    try { r = await fetch(path, { method, headers, body: b }); } catch { throw { error: "مفيش اتصال بالنت. جرّب تاني." }; }
    let j = null; try { j = await r.json(); } catch { /* مش JSON */ }
    if (!r.ok) {
      if (r.status === 401 && p) setProfile(null); // السرّ القديم مبقاش صالح
      throw { status: r.status, error: (j && j.error) || (r.status === 429 ? "طلبات كتير، استنى شوية" : "حصل خطأ، جرّب تاني"), needProfile: !!(j && j.needProfile) };
    }
    return j;
  }

  /* ---------- أدوات واجهة ---------- */
  let toastEl, toastT;
  function toast(msg) {
    if (!toastEl) { toastEl = h("div", { class: "cm-toast", role: "status", "aria-live": "polite" }); document.body.append(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("show"), 4200);
  }
  function dialog(title, build) {
    const d = h("dialog", { class: "cm-dlg", "aria-label": title });
    const close = () => { try { d.close(); } catch { /* ignore */ } d.remove(); };
    d.addEventListener("click", (e) => { if (e.target === d) close(); });
    d.addEventListener("cancel", () => setTimeout(() => d.remove(), 0));
    d.append(build(close));
    document.body.append(d);
    d.showModal();
    return { d, close };
  }
  const hp = () => h("div", { class: "cm-hp", "aria-hidden": "true" }, h("label", null, "الموقع", h("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off" })));
  const hpVal = (form) => (form.querySelector("[name=website]") || {}).value || "";
  const errBox = () => h("div", { class: "cm-err", role: "alert", hidden: true });
  const showErr = (box, m) => { box.textContent = m; box.hidden = !m; if (m) box.scrollIntoView({ block: "nearest" }); };
  const pending = (btn, on, txt) => { btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.textContent = txt || "جاري الإرسال..."; } else if (btn.dataset.t) btn.textContent = btn.dataset.t; };

  function needProfile(cb) {
    if (profile()) return cb();
    dialog("اكتب اسمك", (close) => {
      const err = errBox(), inp = h("input", { type: "text", id: "cmName", maxlength: 30, autocomplete: "nickname", placeholder: "مثلًا: أحمد" });
      const ok = h("button", { class: "cm-btn primary", type: "submit", text: "تمام" });
      const f = h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); showErr(err, ""); pending(ok, true, "ثانية...");
        try { const r = await api("/api/community/profile", { method: "POST", body: { name: inp.value, website: hpVal(f) } }); if (r.secret) { setProfile({ uid: r.uid, secret: r.secret, name: r.name }); close(); cb(); } else close(); }
        catch (x) { showErr(err, x.error); pending(ok, false); }
      } },
      h("h3", { text: "اكتب اسمك الأول" }), h("p", { class: "cm-static", text: "الاسم ده هيظهر مع تجاربك وردودك (ممكن اسم مستعار). مفيش إيميل ولا باسورد، والاسم بيتحفظ في متصفحك." }),
      h("div", { class: "cm-field" }, h("label", { for: "cmName", text: "اسمك" }), inp), hp(), err,
      h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: "إلغاء" }), ok));
      setTimeout(() => inp.focus(), 30);
      return f;
    });
  }

  /* ---------- الحالة ---------- */
  const S = { sort: "newest", filter: "", page: 1, data: null, items: [], loading: false };
  const sumBox = h("div"), myBox = h("div"), barBox = h("div"), listBox = h("div", { class: "cm-list", "aria-live": "polite" }), moreBox = h("div", { class: "cm-state" });
  const staticP = root.querySelector(".cm-static"); if (staticP) staticP.remove();
  root.querySelectorAll("noscript").forEach((n) => n.remove());
  root.append(sumBox, myBox, barBox, listBox, moreBox);

  async function load(reset) {
    if (S.loading) return;
    S.loading = true;
    if (reset) { S.page = 1; clear(listBox).append(h("div", { class: "cm-skel" }), h("div", { class: "cm-skel" })); clear(moreBox); }
    try {
      const d = await api(`/api/community/phone?k=${encodeURIComponent(KEY)}&sort=${S.sort}&filter=${S.filter}&page=${S.page}&limit=8`);
      S.data = d;
      S.items = reset || S.page === 1 ? d.items : S.items.concat(d.items);
      draw();
    } catch (x) {
      clear(sumBox); clear(listBox); clear(moreBox);
      listBox.append(h("div", { class: "cm-card cm-state", role: "alert" }, h("p", { text: x.error || "مقدرناش نحمّل التجارب." }), h("button", { class: "cm-btn", type: "button", text: "حاول تاني", onclick: () => load(true) })));
    } finally { S.loading = false; }
  }

  function draw() {
    const d = S.data, s = d.summary;
    drawSummary(s); drawMine(d.mine); drawBar(s);
    clear(listBox);
    if (!S.items.length) listBox.append(h("div", { class: "cm-card cm-state" }, h("p", { text: S.filter ? "مفيش تجارب بالفلتر ده." : "لسه مفيش تجارب منشورة للموبايل ده." }), S.filter ? h("button", { class: "cm-btn", type: "button", text: "امسح الفلتر", onclick: () => { S.filter = ""; load(true); } }) : null));
    S.items.forEach((e) => listBox.append(card(e)));
    clear(moreBox);
    if (S.page < d.pages) moreBox.append(h("button", { class: "cm-btn cm-more", type: "button", text: `عرض المزيد (${fmt(d.total - S.items.length)})`, onclick: () => { S.page++; load(false); } }));
  }

  function drawSummary(s) {
    clear(sumBox);
    if (!s.n) { sumBox.append(h("div", { class: "cm-card cm-state" }, h("b", { text: "كن أول من يشارك تجربته مع الموبايل ده" }), h("p", { text: "تجربتك الحقيقية بتساعد غيرك يقرر صح." }), writeBtn())); return; }
    const max = Math.max(...s.dist, 1);
    sumBox.append(h("div", { class: "cm-card cm-sum", role: "region", "aria-label": "ملخص التقييمات" },
      h("div", { class: "cm-big" }, h("b", { text: String(s.avg) }), h("div", { class: "cm-stars", "aria-hidden": "true", text: stars(s.avg) }), h("small", { text: `${fmt(s.n)} تجربة` })),
      h("div", { class: "cm-dist", "aria-label": "توزيع التقييمات" }, [5, 4, 3, 2, 1].map((n) => h("div", null, h("span", { text: `${n}★` }), h("div", { class: "cm-meter" }, h("i", { style: { width: (s.dist[n - 1] / max) * 100 + "%" } })), h("span", { text: fmt(s.dist[n - 1]) })))),
      h("div", { class: "cm-asp" }, Object.entries(LB.ASPECTS).filter(([k]) => s.aspects[k]).map(([k, l]) => h("div", null, h("span", null, l, h("b", { text: `${s.aspects[k].avg}/5` })), h("div", { class: "cm-meter" }, h("i", { style: { width: (s.aspects[k].avg / 5) * 100 + "%" } }))))),
      h("div", { class: "cm-chips" },
        h("span", { class: "cm-chip good", text: `${s.recommendPct}% بينصحوا بشرائه` }),
        s.verified ? h("span", { class: "cm-chip", text: `${fmt(s.verified)} مالك موثّق` }) : null,
        s.recent.n ? h("span", { class: "cm-chip", text: `آخر 90 يوم: ${s.recent.avg}/5 (${fmt(s.recent.n)})` }) : h("span", { class: "cm-chip", text: "مفيش تجارب في آخر 90 يوم" }),
        s.weightedAvg !== null && s.weightedAvg !== s.avg ? h("span", { class: "cm-chip", title: "التجارب الأحدث ليها وزن أكبر", text: `المتوسط بالحداثة: ${s.weightedAvg}` }) : null,
        s.issues.slice(0, 4).map((i) => h("span", { class: "cm-chip bad", text: `${i.label}: ${i.pct}%` })))));
  }

  const writeBtn = () => h("button", { class: "cm-btn primary", type: "button", text: "اكتب تجربتك", onclick: () => needProfile(() => form(S.data && S.data.mine)) });
  function drawBar() {
    clear(barBox);
    const sel = (opts, cur, on, label) => h("label", { class: "grp" }, label, h("select", { "aria-label": label, onchange: (e) => on(e.target.value) }, opts.map(([v, t]) => h("option", { value: v, selected: v === cur, text: t }))));
    const p = profile();
    barBox.append(h("div", { class: "cm-bar" },
      h("div", { class: "grp" }, S.data.mine ? null : writeBtn(), p ? h("button", { class: "cm-btn", type: "button", title: "غيّر اسمك", text: `بإسم: ${p.name}`, onclick: renameDlg }) : null),
      h("div", { class: "grp" }, sel(SORTS, S.sort, (v) => { S.sort = v; load(true); }, "ترتيب:"), sel(FILTERS, S.filter, (v) => { S.filter = v; load(true); }, "عرض:"))));
  }

  function renameDlg() {
    dialog("غيّر اسمك", (close) => {
      const err = errBox(), inp = h("input", { type: "text", id: "cmRn", maxlength: 30, value: (profile() || {}).name || "" }), ok = h("button", { class: "cm-btn primary", type: "submit", text: "حفظ" });
      return h("form", { novalidate: true, onsubmit: async (e) => { e.preventDefault(); pending(ok, true, "ثانية..."); try { const r = await api("/api/community/profile", { method: "PUT", body: { name: inp.value } }); const p = profile(); if (p) setProfile({ ...p, name: r.name }); close(); toast("اتغيّر اسمك للتجارب الجديدة"); drawBar(); } catch (x) { showErr(err, x.error); pending(ok, false); } } },
      h("h3", { text: "غيّر اسمك" }), h("div", { class: "cm-field" }, h("label", { for: "cmRn", text: "الاسم الجديد" }), inp, h("small", { text: "التجارب اللي نشرتها قبل كده هتفضل بالاسم القديم." })), err, h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: "إلغاء" }), ok));
    });
  }

  /* ---------- تجربتي ---------- */
  function drawMine(m) {
    clear(myBox);
    if (!m) return;
    const msg = { pending: "تجربتك قيد المراجعة وهتظهر بعد موافقة المدير.", approved: "تجربتك منشورة. شكرًا لمشاركتك!", rejected: "تجربتك اترفضت" + (m.reason ? `: ${m.reason}` : ".") + " تقدر تعدّلها وتبعتها تاني.", hidden: "تجربتك اتخفت من الموقع." + (m.reason ? ` السبب: ${m.reason}` : "") }[m.status] || "";
    const proofMsg = m.verified ? "تجربتك موثّقة كمالك للموبايل." : { pending: "إثبات الملكية تحت المراجعة.", rejected: "إثبات الملكية اترفض" + (m.proofReason ? `: ${m.proofReason}` : "") + ". تقدر ترفع إثبات تاني." }[m.proof] || "";
    myBox.append(h("div", { class: "cm-note " + (m.status === "approved" ? "ok" : "") },
      h("b", { text: "تجربتك" }), h("span", { text: msg }), proofMsg ? h("span", { text: proofMsg }) : null,
      h("div", { class: "cm-foot" },
        m.status !== "hidden" ? h("button", { class: "cm-btn", type: "button", text: "تعديل تجربتي", onclick: () => form(m) }) : null,
        !m.verified && m.proof !== "pending" && m.status !== "hidden" && m.status !== "rejected" ? h("button", { class: "cm-btn", type: "button", text: "وثّق إنك مالك الموبايل", onclick: () => proofDlg(m) }) : null,
        h("button", { class: "cm-btn danger", type: "button", text: "حذف تجربتي", onclick: () => confirmDlg("حذف تجربتك؟", "هتتمسح تجربتك وكل الردود والإعجابات عليها نهائيًا.", async () => { await api(`/api/community/experience/${m.id}`, { method: "DELETE" }); toast("اتحذفت تجربتك"); load(true); }) }))));
  }

  function confirmDlg(title, text, run) {
    dialog(title, (close) => {
      const err = errBox(), ok = h("button", { class: "cm-btn danger", type: "button", text: "أيوه، امسح" });
      ok.addEventListener("click", async () => { pending(ok, true, "ثانية..."); try { await run(); close(); } catch (x) { showErr(err, x.error); pending(ok, false); } });
      return h("form", { onsubmit: (e) => e.preventDefault() }, h("h3", { text: title }), h("p", { class: "cm-static", text }), err, h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: "إلغاء" }), ok));
    });
  }

  /* ---------- نموذج كتابة/تعديل تجربة ---------- */
  function form(ex) {
    const opened = Date.now();
    dialog(ex ? "تعديل تجربتك" : "اكتب تجربتك", (close) => {
      const err = errBox();
      const rates = Object.entries(LB.ASPECTS).map(([k, l]) => {
        const name = "r_" + k, wrap = h("div", { class: "cm-stars-in" });
        const paint = (v) => wrap.querySelectorAll("label").forEach((lb, i) => lb.classList.toggle("on", i < v));
        for (let n = 1; n <= 5; n++) {
          const id = `${name}_${n}`;
          wrap.append(h("input", { type: "radio", name, id, value: n, checked: ex && ex.ratings && ex.ratings[k] === n, onchange: () => paint(n) }), h("label", { for: id, title: `${n} من 5`, "aria-label": `${l}: ${n} من 5`, text: "★" }));
        }
        paint((ex && ex.ratings && ex.ratings[k]) || 0);
        return h("div", { class: "cm-rate" }, h("span", { text: l }), wrap);
      });
      const text = h("textarea", { id: "cmText", maxlength: 2000, rows: 5, placeholder: "احكي تجربتك الحقيقية: بتستخدمه في إيه؟ إيه اللي عجبك ومعجبكش؟ (من غير روابط أو أرقام تليفون)" }, ex ? ex.text : "");
      const cnt = h("div", { class: "cm-count" });
      const upd = () => { cnt.textContent = `${text.value.trim().length} / 2000 (الحد الأدنى 40)`; }; text.addEventListener("input", upd); upd();
      const used = h("select", { id: "cmUsed" }, h("option", { value: "", text: "اختار..." }), USED.map(([v, t]) => h("option", { value: v, text: t, selected: ex && Math.abs(ex.usedDays - v) < 1 })));
      if (ex && !used.value) { const near = USED.reduce((a, b) => (Math.abs(b[0] - ex.usedDays) < Math.abs(a[0] - ex.usedDays) ? b : a)); used.value = near[0]; }
      const issues = h("div", { class: "cm-iss" }, Object.entries(LB.ISSUES).map(([k, l]) => h("label", null, h("input", { type: "checkbox", name: "iss", value: k, checked: ex && ex.issues.some((i) => i.tag === k), onchange: (e) => { if (e.target.checked && issues.querySelectorAll("input:checked").length > 6) { e.target.checked = false; toast("اختار 6 عيوب على الأكتر"); } } }), l)));
      const title = h("input", { type: "text", id: "cmTitle", maxlength: 80, value: ex ? ex.title : "", placeholder: "مثلًا: موبايل ممتاز للسعر" });
      const issuesText = h("textarea", { id: "cmIssT", maxlength: 400, rows: 2, placeholder: "اكتب تفاصيل العيوب لو فيه" }, ex ? ex.issuesText : "");
      const ok = h("button", { class: "cm-btn primary", type: "submit", text: ex ? "حفظ التعديل" : "انشر تجربتي" });
      const f = h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); showErr(err, "");
        const ratings = {};
        for (const k of Object.keys(LB.ASPECTS)) { const c = f.querySelector(`input[name=r_${k}]:checked`); if (c) ratings[k] = Number(c.value); }
        const rec = f.querySelector("input[name=rec]:checked");
        if (Object.keys(ratings).length < 3) return showErr(err, "قيّم 3 جوانب على الأقل (البطارية، الكاميرا، الأداء...)");
        if (!rec) return showErr(err, "اختار: بتنصح بشراءه ولا لأ؟");
        if (!used.value) return showErr(err, "اختار مدة استخدامك للموبايل");
        if (text.value.trim().length < 40) return showErr(err, "اكتب تجربتك بتفصيل أكتر (40 حرف على الأقل)");
        pending(ok, true);
        const body = { k: KEY, opened, ratings, recommend: rec.value === "1", usedDays: Number(used.value), title: title.value, text: text.value, issues: [...f.querySelectorAll("input[name=iss]:checked")].map((i) => i.value), issuesText: issuesText.value, website: hpVal(f) };
        try {
          const r = await api(ex ? `/api/community/experience/${ex.id}` : "/api/community/experience", { method: ex ? "PUT" : "POST", body });
          close(); toast(r.message || "تمام"); await load(true);
          if (!ex && r.experience && !r.experience.verified) setTimeout(() => proofDlg(r.experience, true), 500);
        } catch (x) { if (x.needProfile) { close(); needProfile(() => form(ex)); return; } showErr(err, x.error); pending(ok, false); }
      } },
      h("h3", { text: ex ? "تعديل تجربتك" : "اكتب تجربتك الحقيقية" }),
      h("p", { class: "cm-static", text: "قيّم 3 جوانب على الأقل. التجارب بتتراجع قبل النشر، وممنوع الروابط وأرقام التليفون." }),
      h("fieldset", null, h("legend", { text: "تقييمك لكل جانب" }), rates),
      h("fieldset", null, h("legend", { text: "بتنصح بشراءه؟" }), h("div", { class: "cm-radio" },
        h("label", null, h("input", { type: "radio", name: "rec", value: "1", checked: ex && ex.recommend === true }), "أيوه، بنصح بيه"), h("label", null, h("input", { type: "radio", name: "rec", value: "0", checked: ex && ex.recommend === false }), "لأ، مش بنصح بيه"))),
      h("div", { class: "cm-field" }, h("label", { for: "cmUsed", text: "بقالك قد إيه بتستخدمه؟" }), used),
      h("div", { class: "cm-field" }, h("label", { for: "cmTitle", text: "عنوان قصير (اختياري)" }), title),
      h("div", { class: "cm-field" }, h("label", { for: "cmText", text: "تجربتك" }), text, cnt),
      h("fieldset", null, h("legend", { text: "العيوب والمشاكل اللي واجهتك (اختياري)" }), issues),
      h("div", { class: "cm-field" }, h("label", { for: "cmIssT", text: "تفاصيل العيوب (اختياري)" }), issuesText),
      hp(), err,
      h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: "إلغاء" }), ok));
      return f;
    });
  }

  /* ---------- إثبات الملكية (بيراجعه المدير يدويًا) ---------- */
  function proofDlg(m, afterPost) {
    dialog("توثيق ملكية الموبايل", (close) => {
      const err = errBox(), file = h("input", { type: "file", id: "cmProof", accept: "image/png,image/jpeg,image/webp" }), ok = h("button", { class: "cm-btn primary", type: "submit", text: "ارفع الإثبات" });
      return h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); showErr(err, "");
        const f = file.files[0];
        if (!f) return showErr(err, "اختار صورة الأول");
        if (f.size > 3 * 1024 * 1024) return showErr(err, "الصورة أكبر من 3 ميجا");
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return showErr(err, "الصورة لازم تكون JPG أو PNG أو WebP");
        pending(ok, true, "جاري الرفع...");
        const fd = new FormData(); fd.append("file", f);
        try { const r = await api(`/api/community/experience/${m.id}/proof`, { method: "POST", form: fd }); close(); toast(r.message); load(true); } catch (x) { showErr(err, x.error); pending(ok, false); }
      } },
      h("h3", { text: "وثّق إنك مالك الموبايل" }),
      h("p", { class: "cm-static", text: "شارة «مالك موثّق» بتظهر بس بعد ما المدير يراجع إثبات حقيقي بنفسه. ارفع صورة لشاشة «عن الهاتف» أو علبة الموبايل أو الفاتورة." }),
      h("ul", { class: "cm-static" }, h("li", { text: "غطّي رقم IMEI والاسم وأي بيانات شخصية قبل الرفع." }), h("li", { text: "الصورة بتتشاف من المدير بس، وبتتمسح بعد القرار." })),
      h("div", { class: "cm-field" }, h("label", { for: "cmProof", text: "صورة الإثبات (JPG/PNG/WebP، حد أقصى 3 ميجا)" }), file), err,
      h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: afterPost ? "مش دلوقتي" : "إلغاء" }), ok));
    });
  }

  /* ---------- بطاقة تجربة ---------- */
  function card(e) {
    const rep = { open: false, page: 1, loaded: false };
    const like = h("button", { class: "cm-btn", type: "button", "aria-pressed": String(e.liked), disabled: e.mine, title: e.mine ? "مينفعش تعجب بتجربتك" : "مفيدة", onclick: async () => {
      if (e.mine) return;
      needProfile(async () => {
        like.disabled = true;
        try { const r = await api(`/api/community/experience/${e.id}/like`, { method: e.liked ? "DELETE" : "POST" }); e.liked = r.liked; e.likes = r.likes; paintLike(); }
        catch (x) { toast(x.error); } finally { like.disabled = false; }
      });
    } });
    const paintLike = () => { like.setAttribute("aria-pressed", String(e.liked)); like.textContent = `👍 مفيدة (${fmt(e.likes)})`; };
    paintLike();
    const repBtn = h("button", { class: "cm-btn", type: "button", "aria-expanded": "false", onclick: () => toggleReplies() });
    const paintRep = () => { repBtn.textContent = `💬 ردود (${fmt(e.replies)})`; }; paintRep();
    const repBox = h("div", { class: "cm-replies", hidden: true });
    const toggleReplies = () => { rep.open = !rep.open; repBox.hidden = !rep.open; repBtn.setAttribute("aria-expanded", String(rep.open)); if (rep.open && !rep.loaded) loadReplies(true); };
    const list = h("div"), more = h("div"), rerr = errBox();
    async function loadReplies(first) {
      if (first) clear(list).append(h("div", { class: "cm-skel" }));
      try {
        const r = await api(`/api/community/experience/${e.id}/replies?page=${rep.page}`);
        if (first) clear(list);
        r.items.forEach((x) => list.append(replyEl(x)));
        if (!r.items.length && first) list.append(h("p", { class: "cm-static", text: "لسه مفيش ردود." }));
        rep.loaded = true; clear(more);
        if (rep.page < r.pages) more.append(h("button", { class: "cm-btn", type: "button", text: "ردود أكتر", onclick: () => { rep.page++; loadReplies(false); } }));
      } catch (x) { clear(list).append(h("p", { class: "cm-err", role: "alert", text: x.error })); }
    }
    const replyEl = (x) => { const d = h("div", { class: "cm-reply" + (x.admin ? " admin" : "") }, h("small", null, h("b", { text: x.name }), x.admin ? " · رد رسمي" : "", " · " + ago(x.at)), h("p", { text: x.text }),
      x.mine ? h("button", { class: "cm-btn danger", type: "button", text: "حذف ردي", onclick: async () => { try { await api(`/api/community/reply/${x.id}`, { method: "DELETE" }); d.remove(); e.replies = Math.max(0, e.replies - 1); paintRep(); } catch (z) { toast(z.error); } } }) : null); return d; };
    const rta = h("textarea", { maxlength: 600, rows: 2, placeholder: "اكتب ردك...", "aria-label": "ردك على التجربة" }), rbtn = h("button", { class: "cm-btn primary", type: "submit", text: "رد" });
    const rform = h("form", { class: "cm-rform", novalidate: true, onsubmit: (ev) => { ev.preventDefault(); needProfile(async () => {
      showErr(rerr, ""); pending(rbtn, true, "...");
      try { const r = await api(`/api/community/experience/${e.id}/replies`, { method: "POST", body: { text: rta.value, website: hpVal(rform) } }); if (r.reply) { if (list.querySelector(".cm-static")) clear(list); list.append(replyEl(r.reply)); e.replies++; paintRep(); } rta.value = ""; }
      catch (x) { showErr(rerr, x.error); } finally { pending(rbtn, false); }
    }); } }, rta, hp(), rbtn);
    repBox.append(list, more, rform, rerr);
    const aspects = Object.entries(LB.ASPECTS).filter(([k]) => e.ratings[k]).map(([k, l]) => h("span", null, l + ": ", h("b", { text: `${e.ratings[k]}/5` })));
    const ageB = e.age === "new" ? h("span", { class: "cm-badge new", text: "حديثة" }) : e.age === "old" ? h("span", { class: "cm-badge old", title: "اتكتبت من أكتر من سنة", text: "قديمة" }) : null;
    return h("article", { class: "cm-item" + (e.mine ? " mine" : ""), id: "cm-" + e.id },
      h("div", { class: "cm-head" }, h("div", { class: "cm-av", "aria-hidden": "true", text: [...(e.name || "؟")][0] }),
        h("div", { class: "cm-who" }, h("b", { text: e.name }), h("small", null, ago(e.at), e.edited ? " · اتعدّلت" : "", e.used ? ` · استخدمه ${e.used}` : "")),
        h("div", { class: "cm-badges" }, e.verified ? h("span", { class: "cm-badge v", title: "المدير راجع إثبات ملكية حقيقي", text: "✓ مالك موثّق" }) : null, ageB, e.mine ? h("span", { class: "cm-badge", text: "تجربتك" }) : null)),
      h("div", null, h("span", { class: "cm-stars", role: "img", "aria-label": `${e.overall} من 5`, text: stars(e.overall) }), " ", h("b", { text: String(e.overall) }), "  ", h("span", { class: "cm-chip " + (e.recommend ? "good" : "bad"), text: e.recommend ? "بينصح بشرائه" : "مش بينصح بشرائه" })),
      e.title ? h("h3", { class: "cm-title", text: e.title }) : null,
      h("p", { class: "cm-text", text: e.text }),
      aspects.length ? h("div", { class: "cm-mini" }, aspects) : null,
      e.issues.length || e.issuesText ? h("div", null, h("div", { class: "cm-chips" }, e.issues.map((i) => h("span", { class: "cm-chip bad", text: i.label }))), e.issuesText ? h("p", { class: "cm-text", text: "تفاصيل العيوب: " + e.issuesText }) : null) : null,
      h("div", { class: "cm-foot" }, like, repBtn, h("span", { class: "sp" }),
        !e.mine ? h("button", { class: "cm-btn", type: "button", text: "🚩 إبلاغ", "aria-label": "إبلاغ عن محتوى مخالف", onclick: () => needProfile(() => reportDlg("exp", e.id)) }) : null),
      repBox);
  }

  function reportDlg(type, id) {
    dialog("إبلاغ عن محتوى", (close) => {
      const err = errBox(), note = h("input", { type: "text", maxlength: 300, id: "cmRN", placeholder: "ملاحظة (اختياري)" }), ok = h("button", { class: "cm-btn primary", type: "submit", text: "ابعت البلاغ" });
      const f = h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); showErr(err, "");
        const r = f.querySelector("input[name=reason]:checked");
        if (!r) return showErr(err, "اختار سبب البلاغ");
        pending(ok, true);
        try { const res = await api("/api/community/report", { method: "POST", body: { type, id, reason: r.value, note: note.value, website: hpVal(f) } }); close(); toast(res.message || "وصلنا بلاغك"); }
        catch (x) { showErr(err, x.error); pending(ok, false); }
      } },
      h("h3", { text: "إبلاغ عن محتوى مخالف" }),
      h("fieldset", null, h("legend", { text: "السبب" }), h("div", { class: "cm-radio" }, Object.entries(LB.REPORT_REASONS).map(([k, l]) => h("label", null, h("input", { type: "radio", name: "reason", value: k }), l)))),
      h("div", { class: "cm-field" }, h("label", { for: "cmRN", text: "ملاحظة" }), note), hp(), err,
      h("div", { class: "cm-acts" }, h("button", { class: "cm-btn", type: "button", onclick: close, text: "إلغاء" }), ok));
      return f;
    });
  }

  /* ---------- إحصاء المشاهدة (مجهول، وبيحترم Do Not Track) ---------- */
  if (navigator.doNotTrack !== "1") { try { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ t: "view", k: KEY }) }).catch(() => {}); } catch { /* مش حرج */ } }

  load(true);
})();
