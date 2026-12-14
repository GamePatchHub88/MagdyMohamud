"use strict";
// لوحة المدير لمجتمع التجارب: مراجعة التجارب، البلاغات، الردود، الحسابات المشتبه فيها، الإحصائيات، والإعدادات.
// بتستخدم أدوات admin.js (api, toast, ask, fmt) وأدوات dom.js. كل نصوص المستخدمين بتتعرض بـ textContent.
(function () {
  const { h, clear, fmt, stars, ago } = window.H;
  const LB = window.CM_LABELS;
  const root = document.getElementById("cmAdmin");
  if (!root) return;
  const A = "/api/admin/community";
  const SUB = [["experiences", "التجارب"], ["reports", "البلاغات"], ["replies", "الردود"], ["users", "الحسابات"], ["stats", "الإحصائيات والعيوب"], ["settings", "الإعدادات"]];
  const ST = { pending: "بانتظار المراجعة", approved: "منشورة", rejected: "مرفوضة", hidden: "مخفية" };
  const REASONS = ["محتوى غير مناسب", "إعلان أو سبام", "مش تجربة حقيقية", "بيانات شخصية", "تجربة مكررة"];
  const S = { sub: "experiences", built: false, f: { status: "pending", proof: false, flagged: false, q: "" }, rf: { status: "" }, uf: { mode: "suspicious", q: "" }, days: 30 };
  let body, kpis, subTabs;

  const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r || true; } catch (e) { if (e.message !== "اتلغى") toast(e.message || "حصل خطأ", "bad"); return false; } };
  const J = (m, b) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const pager = (d, go) => (d.pages > 1 ? h("div", { class: "xa-pager" }, h("button", { class: "btn ghost small", type: "button", disabled: d.page <= 1, onclick: () => go(d.page - 1), text: "السابق" }), h("span", { text: `صفحة ${d.page} من ${d.pages} · ${fmt(d.total)}` }), h("button", { class: "btn ghost small", type: "button", disabled: d.page >= d.pages, onclick: () => go(d.page + 1), text: "التالي" })) : null);
  const state = (txt, retry) => h("div", { class: "xa-state" }, h("p", { text: txt }), retry ? h("button", { class: "btn ghost small", type: "button", onclick: retry, text: "حاول تاني" }) : null);
  const loading = () => h("div", { class: "xa-state" }, h("span", { class: "xa-spin", "aria-hidden": "true" }), " جاري التحميل...");
  const btn = (t, fn, cls = "ghost") => h("button", { class: `btn ${cls} small`, type: "button", onclick: fn, text: t });

  // نافذة بسيطة بسبب (قايمة جاهزة + نص حر)
  function askReason(title, presets) {
    return new Promise((resolve) => {
      const d = h("dialog", { class: "xa-dlg", "aria-label": title });
      const sel = h("select", { "aria-label": "السبب" }, presets.map((p) => h("option", { value: p, text: p })), h("option", { value: "", text: "سبب تاني..." }));
      const txt = h("input", { type: "text", maxlength: 200, placeholder: "اكتب السبب", hidden: true, "aria-label": "السبب" });
      sel.addEventListener("change", () => { txt.hidden = sel.value !== ""; if (!txt.hidden) txt.focus(); });
      const done = (v) => { try { d.close(); } catch { /* ignore */ } d.remove(); resolve(v); };
      d.addEventListener("cancel", () => resolve(null));
      d.append(h("form", { onsubmit: (e) => { e.preventDefault(); done((sel.value || txt.value).trim() || null); } }, h("h3", { text: title }), sel, txt,
        h("div", { class: "xa-acts" }, h("button", { class: "btn ghost small", type: "button", onclick: () => done(null), text: "إلغاء" }), h("button", { class: "btn small", type: "submit", text: "تأكيد" }))));
      document.body.append(d); d.showModal();
    });
  }

  /* ---------- الهيكل ---------- */
  function build() {
    kpis = h("div", { class: "xa-kpis", "aria-live": "polite" });
    subTabs = h("div", { class: "xa-tabs", role: "tablist", "aria-label": "أقسام المجتمع" }, SUB.map(([k, t]) => h("button", { class: "xa-tab", type: "button", role: "tab", "aria-selected": String(k === S.sub), "data-k": k, onclick: () => go(k), text: t })));
    body = h("div", { class: "xa-body" });
    clear(root).append(h("div", { class: "a-card" }, h("div", { class: "a-head" }, h("div", null, h("h2", { text: "مجتمع تجارب أصحاب الهواتف" }), h("span", { class: "summary", text: "مراجعة التجارب والبلاغات والحسابات وإحصائيات التفاعل" })), h("div", { class: "a-head-act" }, btn("تحديث", () => cmAdminShow()))), kpis, subTabs, body));
    S.built = true;
  }
  function go(k) { S.sub = k; subTabs.querySelectorAll(".xa-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === k))); VIEWS[k](); }
  async function loadKpis() {
    try {
      const o = await api(A + "/overview");
      const k = (l, v, cls, to) => h("button", { class: "xa-kpi " + (cls || ""), type: "button", onclick: to, "aria-label": `${l}: ${v}` }, h("b", { text: fmt(v) }), h("span", { text: l }));
      clear(kpis).append(k("بانتظار المراجعة", o.pending, o.pending ? "hot" : "", () => { S.f = { status: "pending", proof: false, flagged: false, q: "" }; go("experiences"); }), k("بلاغات مفتوحة", o.openReports, o.openReports ? "hot" : "", () => go("reports")),
        k("إثبات ملكية للمراجعة", o.proofs, o.proofs ? "hot" : "", () => { S.f = { status: "", proof: true, flagged: false, q: "" }; go("experiences"); }), k("منشورة", o.approved, "", () => { S.f = { status: "approved", proof: false, flagged: false, q: "" }; go("experiences"); }),
        k("مخفية", o.hidden, "", () => { S.f = { status: "hidden", proof: false, flagged: false, q: "" }; go("experiences"); }), k("ردود", o.replies, "", () => go("replies")), k("حسابات", o.users, "", () => go("users")), k("إعجابات", o.likes, "", () => go("stats")));
      S.config = o.config;
    } catch (e) { clear(kpis).append(h("span", { class: "summary", text: "تعذّر تحميل الأرقام: " + e.message })); }
  }

  /* ---------- التجارب ---------- */
  async function viewExperiences(page = 1) {
    const f = S.f;
    const bar = h("div", { class: "xa-filters" },
      h("label", null, "الحالة ", h("select", { onchange: (e) => { f.status = e.target.value; viewExperiences(); } }, [["pending", "بانتظار المراجعة"], ["approved", "منشورة"], ["rejected", "مرفوضة"], ["hidden", "مخفية"], ["", "الكل"]].map(([v, t]) => h("option", { value: v, selected: f.status === v, text: t })))),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: f.proof, onchange: (e) => { f.proof = e.target.checked; viewExperiences(); } }), h("span", { text: "إثبات ملكية للمراجعة" })),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: f.flagged, onchange: (e) => { f.flagged = e.target.checked; viewExperiences(); } }), h("span", { text: "عليها بلاغات" })),
      h("input", { type: "search", placeholder: "بحث في النص أو الاسم أو الموبايل", "aria-label": "بحث", value: f.q, oninput: (() => { let t; return (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; viewExperiences(); }, 400); }; })() }));
    const list = h("div", { class: "xa-list" }, loading());
    clear(body).append(bar, list);
    const qs = new URLSearchParams({ page, limit: 15 });
    if (f.status) qs.set("status", f.status); if (f.proof) qs.set("proof", "pending"); if (f.flagged) qs.set("flagged", "1"); if (f.q.trim().length >= 2) qs.set("q", f.q.trim());
    try {
      const d = await api(`${A}/experiences?${qs}`);
      clear(list);
      if (!d.items.length) list.append(state("مفيش تجارب بالفلتر ده."));
      d.items.forEach((e) => list.append(expCard(e, () => { viewExperiences(page); loadKpis(); })));
      const p = pager(d, (n) => viewExperiences(n)); if (p) list.append(p);
    } catch (e) { clear(list).append(state("تعذّر التحميل: " + e.message, () => viewExperiences(page))); }
  }
  function expCard(e, refresh) {
    const act = (t, fn, cls) => btn(t, async () => { if (await run(fn)) refresh(); }, cls);
    const put = (action, extra) => api(`${A}/experiences/${e.id}`, J("PUT", { action, ...extra }));
    const replyBox = h("div", { class: "xa-reply", hidden: true }), rta = h("textarea", { maxlength: 600, rows: 2, placeholder: "رد باسم «فريق الموقع»", "aria-label": "رد المدير" });
    replyBox.append(rta, btn("نشر الرد", async () => { if (await run(() => api(A + "/replies", J("POST", { eid: e.id, text: rta.value })), "اتنشر الرد")) { rta.value = ""; replyBox.hidden = true; } }, ""));
    return h("article", { class: `xa-item st-${e.status}` },
      h("div", { class: "xa-top" }, h("b", { text: e.phone }), h("span", { class: `xa-st ${e.status}`, text: ST[e.status] || e.status }), e.verified ? h("span", { class: "xa-st ok", text: "✓ موثّق" }) : null, e.reports ? h("span", { class: "xa-st bad", text: `${e.reports} بلاغ` }) : null, e.hiddenBy ? h("span", { class: "xa-st", text: e.hiddenBy === "auto" ? "إخفاء تلقائي بالبلاغات" : e.hiddenBy === "block" ? "بسبب حظر الحساب" : "إخفاء من المدير" }) : null),
      h("div", { class: "xa-meta" }, `${e.name} · ${ago(e.at)} · ${e.used ? "استخدام " + e.used : ""}`, " · ", h("span", { class: "cm-stars", text: stars(e.overall) }), ` ${e.overall} · ${e.recommend ? "بينصح" : "مش بينصح"}`, e.edited ? " · معدّلة" : ""),
      e.title ? h("b", { text: e.title }) : null, h("p", { class: "xa-text", text: e.text }),
      e.issues.length || e.issuesText ? h("div", { class: "xa-chips" }, e.issues.map((i) => h("span", { class: "xa-chip bad", text: i.label })), e.issuesText ? h("span", { text: e.issuesText }) : null) : null,
      e.proof === "pending" ? h("div", { class: "xa-proof" }, h("b", { text: "إثبات الملكية المرفوع:" }), h("img", { src: `${A}/proof/${e.id}`, alt: "إثبات الملكية", loading: "lazy", class: "xa-proofimg", onerror: (ev) => ev.target.replaceWith(h("span", { class: "summary", text: "الصورة غير متاحة" })) }),
        h("div", { class: "xa-acts" }, act("توثيق كمالك", () => put("verify"), ""), act("رفض الإثبات", async () => { const r = await askReason("سبب رفض الإثبات", ["الصورة مش واضحة", "الصورة مش للموبايل ده", "بيانات شخصية ظاهرة"]); if (r === null) throw new Error("اتلغى"); return put("rejectProof", { reason: r }); }, "ghost"))) : null,
      h("div", { class: "xa-acts" },
        e.status !== "approved" ? act(e.status === "pending" ? "موافقة" : "إرجاع للنشر", () => put(e.status === "pending" ? "approve" : "restore"), "") : null,
        e.status === "pending" ? act("رفض", async () => { const r = await askReason("سبب الرفض (بيظهر للكاتب)", REASONS); if (r === null) throw new Error("اتلغى"); return put("reject", { reason: r }); }) : null,
        e.status === "approved" ? act("إخفاء", async () => { const r = await askReason("سبب الإخفاء", REASONS); if (r === null) throw new Error("اتلغى"); return put("hide", { reason: r }); }) : null,
        e.verified ? act("إلغاء التوثيق", () => put("unverify")) : null,
        e.status === "approved" ? btn("رد كفريق الموقع", () => { replyBox.hidden = !replyBox.hidden; if (!replyBox.hidden) rta.focus(); }) : null,
        btn("حذف نهائي", async () => { if (await ask("حذف التجربة نهائيًا؟", "هتتمسح مع ردودها وإعجاباتها وبلاغاتها.", "احذف")) { if (await run(() => api(`${A}/experiences/${e.id}`, { method: "DELETE" }), "اتحذفت")) refresh(); } }, "ghost danger")),
      replyBox);
  }

  /* ---------- البلاغات ---------- */
  async function viewReports(page = 1, status = "open") {
    const list = h("div", { class: "xa-list" }, loading());
    clear(body).append(h("div", { class: "xa-filters" }, h("label", null, "عرض ", h("select", { onchange: (e) => viewReports(1, e.target.value) }, [["open", "المفتوحة"], ["done", "المعالجة"]].map(([v, t]) => h("option", { value: v, selected: status === v, text: t }))))), list);
    try {
      const d = await api(`${A}/reports?status=${status}&page=${page}`);
      clear(list);
      if (!d.items.length) list.append(state(status === "open" ? "مفيش بلاغات مفتوحة. 🎉" : "مفيش بلاغات معالجة."));
      d.items.forEach((g) => {
        const act = (t, a, cls) => btn(t, async () => { if (g.type && (a === "delete" || a === "block") && !(await ask(a === "block" ? "حظر الكاتب؟" : "حذف المحتوى؟", a === "block" ? "هيتحظر الحساب وتتخفي كل تجاربه وردوده." : "هيتمسح نهائيًا.", "تأكيد"))) return; if (await run(() => api(A + "/reports", J("PUT", { tid: g.tid, action: a })), "تمت المعالجة")) { viewReports(page, status); loadKpis(); } }, cls);
        list.append(h("article", { class: "xa-item" },
          h("div", { class: "xa-top" }, h("b", { text: g.type === "exp" ? "تجربة" : "رد" }), h("span", { class: "xa-st bad", text: `${g.count} بلاغ` }), g.target ? h("span", { class: `xa-st ${g.target.status}`, text: ST[g.target.status] || g.target.status }) : h("span", { class: "xa-st", text: "المحتوى اتحذف" }), g.target && g.target.phone ? h("span", { text: g.target.phone }) : null),
          g.target ? h("div", { class: "xa-meta", text: `الكاتب: ${g.target.name}` }) : null, g.target ? h("p", { class: "xa-text", text: g.target.text }) : null,
          h("div", { class: "xa-chips" }, g.reasons.map((r) => h("span", { class: "xa-chip bad", text: `${r.label} × ${r.n}` })), g.notes.map((n) => h("span", { class: "xa-chip", text: "«" + n + "»" }))),
          status === "open" ? h("div", { class: "xa-acts" }, act("تجاهل (البلاغ غير صحيح)", "dismiss", ""), act("إخفاء", "hide"), act("حذف", "delete", "ghost danger"), act("حظر الكاتب", "block", "ghost danger")) : null));
      });
      const p = pager(d, (n) => viewReports(n, status)); if (p) list.append(p);
    } catch (e) { clear(list).append(state("تعذّر التحميل: " + e.message, () => viewReports(page, status))); }
  }

  /* ---------- الردود ---------- */
  async function viewReplies(page = 1) {
    const list = h("div", { class: "xa-list" }, loading());
    clear(body).append(h("div", { class: "xa-filters" }, h("label", null, "الحالة ", h("select", { onchange: (e) => { S.rf.status = e.target.value; viewReplies(); } }, [["", "الكل"], ["approved", "ظاهرة"], ["hidden", "مخفية"]].map(([v, t]) => h("option", { value: v, selected: S.rf.status === v, text: t })))), h("label", { class: "check" }, h("input", { type: "checkbox", checked: !!S.rf.flagged, onchange: (e) => { S.rf.flagged = e.target.checked; viewReplies(); } }), h("span", { text: "عليها بلاغات" }))), list);
    try {
      const d = await api(`${A}/replies?page=${page}${S.rf.status ? "&status=" + S.rf.status : ""}${S.rf.flagged ? "&flagged=1" : ""}`);
      clear(list);
      if (!d.items.length) list.append(state("مفيش ردود."));
      d.items.forEach((r) => {
        const act = (t, fn, cls) => btn(t, async () => { if (await run(fn)) { viewReplies(page); loadKpis(); } }, cls);
        list.append(h("article", { class: "xa-item" }, h("div", { class: "xa-top" }, h("b", { text: r.name }), h("span", { class: `xa-st ${r.status}`, text: r.status === "hidden" ? "مخفي" : "ظاهر" }), r.admin ? h("span", { class: "xa-st ok", text: "رد رسمي" }) : null, r.reports ? h("span", { class: "xa-st bad", text: `${r.reports} بلاغ` }) : null, h("span", { class: "summary", text: ago(r.at) })),
          h("p", { class: "xa-text", text: r.text }), h("div", { class: "xa-meta", text: "على تجربة: " + (r.parent || "—") }),
          h("div", { class: "xa-acts" }, r.status === "approved" ? act("إخفاء", () => api(`${A}/replies/${r.id}`, J("PUT", { action: "hide" }))) : act("إرجاع", () => api(`${A}/replies/${r.id}`, J("PUT", { action: "restore" })), ""), act("حذف", async () => { if (!(await ask("حذف الرد؟", "هيتمسح نهائيًا.", "احذف"))) throw new Error("اتلغى"); return api(`${A}/replies/${r.id}`, { method: "DELETE" }); }, "ghost danger"))));
      });
      const p = pager(d, (n) => viewReplies(n)); if (p) list.append(p);
    } catch (e) { clear(list).append(state("تعذّر التحميل: " + e.message, () => viewReplies(page))); }
  }

  /* ---------- الحسابات ---------- */
  async function viewUsers(page = 1) {
    const u = S.uf;
    const list = h("div", { class: "xa-list" }, loading());
    clear(body).append(h("div", { class: "xa-filters" },
      h("label", null, "عرض ", h("select", { onchange: (e) => { u.mode = e.target.value; viewUsers(); } }, [["suspicious", "المشتبه فيهم"], ["all", "كل الحسابات"], ["blocked", "المحظورين"]].map(([v, t]) => h("option", { value: v, selected: u.mode === v, text: t })))),
      h("input", { type: "search", placeholder: "بحث بالاسم", "aria-label": "بحث بالاسم", value: u.q, oninput: (() => { let t; return (e) => { clearTimeout(t); t = setTimeout(() => { u.q = e.target.value; viewUsers(); }, 400); }; })() })), list);
    const qs = new URLSearchParams({ page, limit: 15 });
    if (u.mode === "all") qs.set("suspicious", "0"); if (u.mode === "blocked") qs.set("blocked", "1"); if (u.q.trim().length >= 2) qs.set("q", u.q.trim());
    try {
      const d = await api(`${A}/users?${qs}`);
      clear(list);
      if (d.note) list.append(h("p", { class: "summary", text: d.note }));
      if (!d.items.length) list.append(state(u.mode === "suspicious" ? "مفيش حسابات مشتبه فيها حاليًا." : "مفيش حسابات."));
      d.items.forEach((x) => {
        const act = (t, fn, cls) => btn(t, async () => { if (await run(fn, "تم")) { viewUsers(page); loadKpis(); } }, cls);
        const n = x.counts || {};
        list.append(h("article", { class: "xa-item" }, h("div", { class: "xa-top" }, h("b", { text: x.name }), x.status === "blocked" ? h("span", { class: "xa-st bad", text: "محظور" }) : null, x.trusted ? h("span", { class: "xa-st ok", text: "موثوق" }) : null, x.score ? h("span", { class: "xa-st bad", text: `اشتباه ${x.score}` }) : null, h("span", { class: "summary", text: "انضم " + ago(x.at) })),
          h("div", { class: "xa-meta", text: `تجارب: ${n.exp || 0} · مقبولة: ${n.appr || 0} · مرفوضة: ${n.rej || 0} · بلاغات ضده: ${n.rep || 0} · مخفية: ${n.hid || 0}` }),
          x.signals.length ? h("div", { class: "xa-chips" }, x.signals.map((s) => h("span", { class: "xa-chip bad", text: s.label }))) : null,
          h("div", { class: "xa-acts" }, x.status === "blocked" ? act("فك الحظر", () => api(`${A}/users/${x.id}`, J("PUT", { action: "unblock" })), "") : act("حظر", async () => { if (!(await ask("حظر الحساب؟", "هيتمنع من النشر وتتخفي كل تجاربه وردوده وتتشال إعجاباته.", "احظر"))) throw new Error("اتلغى"); return api(`${A}/users/${x.id}`, J("PUT", { action: "block" })); }, "ghost danger"),
            act("مسح كل محتواه", async () => { if (!(await ask("مسح محتوى الحساب؟", "هتتمسح كل تجاربه وردوده وإعجاباته نهائيًا.", "امسح"))) throw new Error("اتلغى"); return api(`${A}/users/${x.id}`, J("PUT", { action: "purge" })); }, "ghost danger"))));
      });
      const p = pager(d, (n) => viewUsers(n)); if (p) list.append(p);
    } catch (e) { clear(list).append(state("تعذّر التحميل: " + e.message, () => viewUsers(page))); }
  }

  /* ---------- الإحصائيات والعيوب ---------- */
  async function viewStats() {
    const wrap = h("div", null, loading());
    clear(body).append(h("div", { class: "xa-filters" }, h("label", null, "الفترة ", h("select", { onchange: (e) => { S.days = Number(e.target.value); viewStats(); } }, [7, 14, 30, 90].map((d) => h("option", { value: d, selected: S.days === d, text: `آخر ${d} يوم` }))))), wrap);
    try {
      const d = await api(`${A}/stats?days=${S.days}`);
      clear(wrap);
      const k = (l, v) => h("div", { class: "xa-stat" }, h("b", { text: v }), h("span", { text: l }));
      wrap.append(h("div", { class: "xa-stats" }, k("تجارب جديدة", fmt(d.totals.exp)), k("ردود جديدة", fmt(d.totals.replies)), k("إعجابات", fmt(d.totals.likes)), k("بلاغات", fmt(d.totals.reports)), k("متوسط التقييم", d.avg === null ? "—" : d.avg + "/5"), k("بينصحوا بالشراء", d.recommendPct === null ? "—" : d.recommendPct + "%"), k("تجارب منشورة", fmt(d.approved)), k("مالك موثّق", fmt(d.verified))));
      const ch = h("div", { class: "xa-chart" }); wrap.append(h("h3", { text: "النشاط اليومي" }), ch);
      Charts.line(ch, { title: "النشاط اليومي في المجتمع", labels: d.daily.map((x) => x.day.slice(5)), series: [{ key: "exp", name: "تجارب", cls: "s0", values: d.daily.map((x) => x.exp) }, { key: "rep", name: "ردود", cls: "s1", values: d.daily.map((x) => x.replies) }, { key: "lk", name: "إعجابات", cls: "s2", values: d.daily.map((x) => x.likes) }, { key: "rp", name: "بلاغات", cls: "s3", values: d.daily.map((x) => x.reports) }] });
      const dist = h("div", { class: "xa-chart" }); wrap.append(h("h3", { text: "توزيع التقييمات (كل التجارب المنشورة)" }), dist);
      Charts.bars(dist, { items: [5, 4, 3, 2, 1].map((n) => ({ label: `${n} نجوم`, value: d.ratingDist[n - 1] })) });
      wrap.append(h("h3", { text: "أكتر الموبايلات تجارب" }), d.topPhones.length ? h("div", { class: "xa-tw" }, h("table", { class: "xa-table" }, h("thead", null, h("tr", null, ["الموبايل", "التجارب", "المتوسط", "بينصحوا", "موثّق"].map((t) => h("th", { text: t })))), h("tbody", null, d.topPhones.map((p) => h("tr", null, h("td", { text: p.name }), h("td", { text: fmt(p.n) }), h("td", { text: p.avg + "/5" }), h("td", { text: p.recommendPct + "%" }), h("td", { text: fmt(p.verified) })))))) : state("لسه مفيش تجارب منشورة."));
      wrap.append(h("h3", { text: "أكتر العيوب اللي بيذكرها المستخدمين لكل موبايل" }), d.defects.length ? h("div", { class: "xa-tw" }, h("table", { class: "xa-table" }, h("thead", null, h("tr", null, ["الموبايل", "عدد التجارب", "أكتر العيوب ذكرًا"].map((t) => h("th", { text: t })))), h("tbody", null, d.defects.map((p) => h("tr", null, h("td", { text: p.name }), h("td", { text: fmt(p.n) }), h("td", null, h("div", { class: "xa-chips" }, p.issues.map((i) => h("span", { class: "xa-chip bad", text: `${i.label}: ${i.count} (${i.pct}%)` }))))))))) : state("لسه مفيش عيوب متسجّلة من المستخدمين."));
      if (d.truncated) wrap.append(h("p", { class: "summary", text: "ملحوظة: الأرقام محسوبة على أحدث 20,000 تجربة." }));
    } catch (e) { clear(wrap).append(state("تعذّر التحميل: " + e.message, viewStats)); }
  }

  /* ---------- الإعدادات ---------- */
  async function viewSettings() {
    clear(body).append(loading());
    try {
      const o = await api(A + "/overview"); const c = o.config;
      const pre = h("input", { type: "checkbox", checked: c.premod }), ah = h("input", { type: "number", min: 2, max: 20, value: c.autoHide, "aria-label": "حد البلاغات" }), msg = h("p", { class: "msg", hidden: true, role: "status" });
      clear(body).append(h("div", { class: "xa-form" },
        h("label", { class: "check" }, pre, h("span", { text: "مراجعة التجارب قبل النشر (موصى بيه)" })),
        h("p", { class: "summary", text: "لو مفعّلة: كل تجربة جديدة بتستنى موافقتك، إلا الحسابات الموثوقة (تجربتين مقبولتين من غير رفض). لو اتقفلت: التجارب بتتنشر فورًا وتتراجع بعد النشر من البلاغات." }),
        h("label", null, "الإخفاء التلقائي بعد عدد بلاغات من حسابات مختلفة: ", ah), h("p", { class: "summary", text: "المحتوى بيتخفي مؤقتًا لحد ما تراجعه (لو البلاغ كيدي رجّعه من «البلاغات»)." }),
        btn("حفظ الإعدادات", async () => { if (await run(() => api(A + "/config", J("PUT", { premod: pre.checked, autoHide: Number(ah.value) })), "اتحفظت الإعدادات")) loadKpis(); }, ""), msg));
    } catch (e) { clear(body).append(state("تعذّر التحميل: " + e.message, viewSettings)); }
  }

  const VIEWS = { experiences: () => viewExperiences(), reports: () => viewReports(), replies: () => viewReplies(), users: () => viewUsers(), stats: viewStats, settings: viewSettings };
  window.cmAdminShow = function () { if (!S.built) build(); loadKpis(); go(S.sub); };
})();
