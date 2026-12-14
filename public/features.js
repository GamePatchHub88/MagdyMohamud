"use strict";
// ميزات الواجهة الجديدة: مقارنة موبايلات، شارات تغيّر السعر، بلاغ عن خطأ، تنبيه السعر، اختيار المدير، إحصائيات مجمّعة، ومراقبة وضع الصيانة.
// بيتحمّل بعد app.js وبيستخدم دوالّه (el, fmt, score, pkey, R, toast, store, actBtn...). كله جوّه دالة عشان ما يتعارضش مع أسماء app.js.
(function () {
  const MAX_CMP = 3;
  const svg = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  const ICON_CMP = svg('<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/><path d="M12 8v8"/>');
  const ICON_BELL = svg('<path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 01-3.4 0"/>');
  const ICON_STAR = svg('<path d="M12 2.5l2.9 6.2 6.6.7-4.9 4.5 1.4 6.6L12 17l-6 3.5 1.4-6.6L2.5 9.4l6.6-.7z"/>');
  const ICON_DOWN = svg('<path d="M3 7l6 6 4-4 8 8"/><path d="M21 11v6h-6"/>');
  const icon = (h) => { const s = document.createElement("span"); s.className = "ico"; s.innerHTML = h; return s; };
  const ICON_FLAG = svg('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>');
  const REASONS = [
    ["price", "السعر غلط"],
    ["specs", "المواصفات غلط"],
    ["link", "الرابط مش شغال"],
    ["gone", "الموبايل مش متوفر"],
    ["other", "حاجة تانية"],
  ];

  const openDialog = (d) => { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); };
  const closeDialog = (d) => { if (typeof d.close === "function") d.close(); else d.removeAttribute("open"); };
  const backdropClose = (d) => d.addEventListener("click", (e) => { if (e.target === d) closeDialog(d); });

  /* ---------- شارة تغيّر السعر ---------- */
  function change(x) {
    const prev = Number(x.prevPrice), at = Date.parse(x.priceChangedAt);
    if (!Number.isFinite(prev) || !Number.isFinite(at) || prev === x.price) return null;
    const days = (Date.now() - at) / 864e5;
    if (x.price < prev && days <= 30) return { kind: "drop", diff: prev - x.price, prev, at };
    if (x.price > prev && days <= 14) return { kind: "rise", diff: x.price - prev, prev, at };
    return null;
  }
  const isDrop = (x) => { const c = change(x); return !!c && c.kind === "drop"; };
  function priceTag(x) {
    const c = change(x);
    if (!c) return null;
    const t = el("div", "pchg " + c.kind);
    t.appendChild(el("b", "", (c.kind === "drop" ? "↓ نزل " : "↑ زاد ") + fmt(c.diff) + " جنيه"));
    t.appendChild(el("span", "", "كان " + fmt(c.prev) + " · " + fmtDate(c.at)));
    return t;
  }

  /* ---------- المقارنة ---------- */
  const cmp = (() => { const a = store.get("mf-cmp", []); return Array.isArray(a) ? a.filter((k) => typeof k === "string").slice(0, MAX_CMP) : []; })();
  let bar, barTxt, dlg, dlgBody;
  const selected = () => cmp.map((k) => R.find((x) => pkey(x) === k)).filter(Boolean);

  function syncCmp() {
    store.set("mf-cmp", cmp);
    document.querySelectorAll(".act-btn.cmp").forEach((b) => {
      const on = cmp.includes(b.dataset.k);
      b.setAttribute("aria-pressed", String(on));
      b.lastChild.textContent = on ? "في المقارنة" : "قارن";
    });
    const n = selected().length;
    bar.hidden = n === 0;
    document.body.classList.toggle("has-cmp", n > 0);
    barTxt.textContent = n === 1 ? "اختار موبايل تاني على الأقل" : "اخترت " + n + " موبايلات للمقارنة";
    $("cmpGo").disabled = n < 2;
  }
  function toggleCmp(x) {
    const k = pkey(x), i = cmp.indexOf(k);
    if (i >= 0) cmp.splice(i, 1);
    else {
      if (cmp.length >= MAX_CMP) { toast("أقصى عدد للمقارنة " + MAX_CMP + " موبايلات، شيل واحد الأول"); return; }
      cmp.push(k);
    }
    syncCmp();
  }

  const CMP_ROWS = [
    { label: "السعر", val: (x) => fmt(x.price) + " جنيه", num: (x) => x.price, best: "min" },
    { label: "التقييم", val: (x) => Math.round(score(x)) + "/100", num: (x) => score(x), best: "max" },
    { label: "المعالج", val: (x) => (x.cpu ? (Number.isFinite(x.cpuScore) ? x.cpu + " · " + cpuTier(x.cpuScore) : x.cpu) : "غير محدد"), num: (x) => x.cpuScore, best: "max" },
    { label: "الرام", val: (x) => fmt(x.ram) + " جيجا", num: (x) => x.ram, best: "max" },
    { label: "التخزين", val: (x) => fmt(x.storage) + " جيجا", num: (x) => x.storage, best: "max" },
    { label: "الكاميرا الرئيسية", val: (x) => (Number.isFinite(x.camera) ? fmt(x.camera) + " ميجابكسل" : "غير محددة"), num: (x) => x.camera, best: "max" },
    { label: "الشبكة", val: (x) => (x.g5 ? "5G" : "4G / غير محدد"), num: (x) => (x.g5 ? 1 : 0), best: "max" },
    { label: "النسخة", val: (x) => (x.cn ? "صينية" : "عادية"), num: (x) => (x.cn ? 0 : 1), best: "max" },
    { label: "آخر تحديث للسعر", val: (x) => (x.priceDate ? fmtDate(x.priceDate) : "—") },
  ];

  function verdict(items) {
    const by = (f, dir) => items.slice().sort((a, b) => (dir === "min" ? f(a) - f(b) : f(b) - f(a)))[0];
    const cheap = by((x) => x.price, "min"), top = by((x) => score(x), "max"), value = by((x) => score(x) / x.price, "max");
    const lines = [];
    if (cheap === top) lines.push(cheap.name + " هو الأرخص والأعلى تقييمًا في نفس الوقت.");
    else {
      lines.push("الأرخص: " + cheap.name + " (" + fmt(cheap.price) + " جنيه).");
      lines.push("الأعلى تقييمًا: " + top.name + " (" + Math.round(score(top)) + "/100).");
      if (value !== cheap && value !== top) lines.push("أحسن قيمة مقابل السعر: " + value.name + ".");
    }
    const prices = items.map((x) => x.price);
    const gap = Math.max(...prices) - Math.min(...prices);
    if (gap > 0) lines.push("الفرق بين أرخص وأغلى موبايل: " + fmt(gap) + " جنيه.");
    return lines;
  }

  function renderCompare() {
    const items = selected();
    if (items.length < 2) { closeDialog(dlg); return; }
    dlgBody.replaceChildren();
    const wrap = el("div", "cmp-scroll");
    const tbl = el("table", "cmp-tbl");
    const head = el("tr");
    head.appendChild(el("th", "cmp-corner"));
    items.forEach((x) => {
      const th = el("th", "cmp-ph");
      const rm = el("button", "cmp-x", "✕");
      rm.type = "button"; rm.setAttribute("aria-label", "شيل " + x.name + " من المقارنة");
      rm.addEventListener("click", () => { cmp.splice(cmp.indexOf(pkey(x)), 1); syncCmp(); renderCompare(); });
      th.append(rm, phoneImgEl(x, "cmp-pic"), el("b", "", x.name), el("small", "", x.brand));
      head.appendChild(th);
    });
    tbl.appendChild(el("thead")).appendChild(head);
    const body = el("tbody");
    CMP_ROWS.forEach((r) => {
      const tr = el("tr");
      tr.appendChild(el("th", "cmp-lbl", r.label));
      let win = null;
      if (r.num) {
        const nums = items.map((x) => r.num(x)).filter(Number.isFinite);
        if (nums.length >= 2 && Math.min(...nums) !== Math.max(...nums)) win = r.best === "min" ? Math.min(...nums) : Math.max(...nums);
      }
      items.forEach((x) => {
        const td = el("td", win !== null && r.num(x) === win ? "best" : "", r.val(x));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    const src = el("tr");
    src.appendChild(el("th", "cmp-lbl", "المصدر"));
    items.forEach((x) => {
      const td = el("td");
      if (x.url && /^https:\/\//.test(x.url)) { const a = el("a", "", "فتح"); a.href = x.url; a.target = "_blank"; a.rel = "noopener"; td.appendChild(a); } else td.textContent = "—";
      src.appendChild(td);
    });
    body.appendChild(src);
    tbl.appendChild(body);
    wrap.appendChild(tbl);
    const v = el("ul", "cmp-verdict");
    verdict(items).forEach((t) => v.appendChild(el("li", "", t)));
    dlgBody.append(wrap, v, el("p", "cmp-note", "الخلفية الخضراء = الأفضل في الصف ده. التقييم من 100 حسب المعالج والرام والتخزين والكاميرا و5G."));
  }
  function openCompare() {
    if (selected().length < 2) { toast("اختار موبايلين على الأقل للمقارنة"); return; }
    renderCompare();
    if (!dlg.open) openDialog(dlg);
  }

  /* ---------- بلاغ عن خطأ ---------- */
  let repDlg, repForm;
  function buildReport() {
    repDlg = el("dialog", "pub-dlg rep-dlg");
    repDlg.setAttribute("aria-labelledby", "repTitle");
    const form = el("form", "pub-form");
    form.noValidate = true;
    form.addEventListener("submit", (e) => e.preventDefault());
    const h = el("div", "pub-dlg-head");
    const t = el("div");
    t.append(Object.assign(el("h2", "", "بلّغ عن خطأ"), { id: "repTitle" }), el("small", "", ""));
    const x = el("button", "cmp-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "إغلاق");
    x.addEventListener("click", () => closeDialog(repDlg));
    h.append(t, x);

    const fs = el("fieldset", "rep-reasons");
    fs.appendChild(el("legend", "", "إيه المشكلة؟"));
    REASONS.forEach(([v, label], i) => {
      const l = el("label", "rep-opt");
      const r = document.createElement("input");
      r.type = "radio"; r.name = "reason"; r.value = v; r.checked = i === 0;
      l.append(r, el("span", "", label));
      fs.appendChild(l);
    });
    const priceBox = el("div", "field rep-price");
    const pl = el("label", "", "السعر الصحيح (لو تعرفه)");
    const pi = document.createElement("input");
    pi.type = "number"; pi.id = "repPrice"; pi.inputMode = "numeric"; pi.min = "500"; pi.max = "1000000"; pl.htmlFor = "repPrice";
    priceBox.append(pl, pi);
    const noteBox = el("div", "field");
    const nl = el("label", "", "ملاحظة (اختياري)");
    const ni = document.createElement("textarea");
    ni.id = "repNote"; ni.rows = 3; ni.maxLength = 300; nl.htmlFor = "repNote";
    ni.placeholder = "اكتب التفاصيل اللي تساعدنا نصلّح المشكلة";
    noteBox.append(nl, ni);
    // حقل مخفي ضد الروبوتات: البشر مش بيملوه
    const hp = el("div", "hp"); hp.setAttribute("aria-hidden", "true");
    const hi = document.createElement("input");
    hi.type = "text"; hi.name = "website"; hi.tabIndex = -1; hi.autocomplete = "off";
    hp.appendChild(hi);
    const msg = el("div", "msg bad"); msg.hidden = true;
    const foot = el("div", "pub-dlg-foot");
    const send = el("button", "btn", "إرسال البلاغ"); send.type = "button";
    const no = el("button", "btn ghost", "إلغاء"); no.type = "button";
    no.addEventListener("click", () => closeDialog(repDlg));
    foot.append(send, no);
    form.append(fs, priceBox, noteBox, hp, msg);
    repDlg.append(h, form, foot);
    document.body.appendChild(repDlg);
    backdropClose(repDlg);

    const reason = () => (form.querySelector('input[name="reason"]:checked') || {}).value;
    const syncPrice = () => { priceBox.hidden = reason() !== "price"; };
    form.addEventListener("change", syncPrice);
    repForm = { form, title: t.lastChild, send, msg, pi, ni, hi, reason, syncPrice, key: "" };

    send.addEventListener("click", async () => {
      msg.hidden = true;
      send.disabled = true;
      try {
        const res = await fetch("/api/report", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: repForm.key, reason: reason(), note: ni.value, suggestedPrice: reason() === "price" ? pi.value : "", website: hi.value }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "تعذّر إرسال البلاغ، جرّب تاني");
        closeDialog(repDlg);
        toast("شكرًا! وصل بلاغك وهنراجعه");
      } catch (e) {
        msg.textContent = e.message; msg.hidden = false;
      } finally { send.disabled = false; }
    });
  }
  function openReport(x) {
    if (!repDlg) buildReport();
    repForm.key = pkey(x);
    repForm.title.textContent = x.brand + " · " + x.name;
    repForm.form.querySelector('input[name="reason"]').checked = true;
    repForm.pi.value = ""; repForm.ni.value = ""; repForm.hi.value = ""; repForm.msg.hidden = true;
    repForm.syncPrice();
    openDialog(repDlg);
  }

  /* ---------- وضع الصيانة: نتأكد إن الموقع مش متوقف ---------- */
  // لو الصفحة اتجابت من كاش الـ CDN والمدير شغّل الصيانة، الزائر بيتحوّل لصفحة الصيانة (الرابط بـ ?_m= بيتخطى الكاش).
  // المدير المسجّل دخول بيفضل يشوف الموقع، ومعاه شريط تنبيه إن الموقع متوقف للزوار.
  async function watchMaintenance() {
    try {
      const r = await fetch("/api/maintenance", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      if (!d.on) { const b = document.querySelector(".mt-admin-bar"); if (b) b.remove(); return; }
      if (d.bypass) {
        if (!document.querySelector(".mt-admin-bar")) {
          document.body.prepend(el("div", "site-banner mt-admin-bar", "الموقع متوقف للزوار حاليًا (وضع الصيانة). أنت شايفه لأنك مسجّل دخول كمدير."));
        }
        return;
      }
      if (!/[?&]_m=/.test(location.search)) location.replace("/?_m=" + Date.now());
    } catch { /* مفيش إنترنت: نسيب الصفحة زي ما هي */ }
  }

  /* ---------- إحصائيات مجمّعة (بدون أي بيانات شخصية) ----------
     بنبعت أحداث صغيرة (زيارة، ميزانية بحث، مقارنة، مفضلة) بتتجمّع كعدّادات يومية في لوحة المدير. مفيش IP ولا معرّف للزائر.
     بنحترم إعداد «Do Not Track» في المتصفح: لو مفعّل، مفيش ولا حدث بيتبعت. */
  const DNT = navigator.doNotTrack === "1" || window.doNotTrack === "1";
  function track(type, x, extra) {
    if (DNT) return;
    try {
      const body = Object.assign({ t: type }, extra || {});
      if (x) body.k = pkey(x);
      fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
    } catch { /* مش حرج */ }
  }
  function trackVisit() {
    try { if (sessionStorage.getItem("mf-visit")) return; sessionStorage.setItem("mf-visit", "1"); } catch { /* نبعت عادي */ }
    // زائر جديد ولا راجع؟ بنحفظ في جهازه بس تاريخ أول وآخر زيارة (مش معرّف)، والسيرفر بيعدّ بس: جديد / أول مرة النهارده
    const today = new Date().toISOString().slice(0, 10);
    const f = { n: 0, d: 0 };
    try {
      const first = localStorage.getItem("mf-first"), last = localStorage.getItem("mf-last");
      if (!first) { localStorage.setItem("mf-first", today); f.n = 1; f.d = 1; }
      else if (last !== today) f.d = 1;
      localStorage.setItem("mf-last", today);
    } catch { f.d = 1; /* التخزين مقفول: نعدّه زائر النهارده من غير ما نحدد جديد ولا راجع */ }
    track("visit", null, f);
  }
  let searchT = 0, lastSearch = "";
  function trackSearchSoon() {
    clearTimeout(searchT);
    searchT = setTimeout(() => {
      const b = Number($("budget").value);
      if (!Number.isFinite(b) || b < 1000) return;
      const sig = b + "|" + sortKey + "|" + ($("brand") ? $("brand").value : "");
      if (sig === lastSearch) return;
      lastSearch = sig;
      const br = $("brand") ? $("brand").value : "";
      track("search", null, { b, u: sortKey, n: Number.isFinite(window.__resultCount) ? window.__resultCount : undefined, br: br || undefined });
    }, 2500);
  }
  function watchSearch() {
    ["budget", "slider"].forEach((id) => $(id).addEventListener("input", trackSearchSoon));
    ["brand", "min", "sort"].forEach((id) => $(id).addEventListener("change", trackSearchSoon));
    ["flt", "usage"].forEach((id) => { const n = $(id); if (n) n.addEventListener("click", trackSearchSoon); });
    document.querySelectorAll(".quick .chip[data-b]").forEach((a) => a.addEventListener("click", trackSearchSoon));
    const go = $("heroGo");
    if (go) go.addEventListener("click", trackSearchSoon);
  }

  /* ---------- تنبيه السعر: «نبّهني لو نزل لـ ...» (محفوظ في متصفحك بس) ---------- */
  const alerts = (() => { const o = store.get("mf-alerts", {}); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; })();
  const saveAlerts = () => store.set("mf-alerts", alerts);
  const alertTarget = (x) => { const t = Number(alerts[pkey(x)]); return Number.isFinite(t) && t > 0 ? t : 0; };
  let alDlg, alForm;
  function buildAlert() {
    alDlg = el("dialog", "pub-dlg rep-dlg");
    alDlg.setAttribute("aria-labelledby", "alTitle");
    const form = el("form", "pub-form");
    form.noValidate = true;
    form.addEventListener("submit", (e) => e.preventDefault());
    const h = el("div", "pub-dlg-head");
    const t = el("div");
    t.append(Object.assign(el("h2", "", "نبّهني لما السعر ينزل"), { id: "alTitle" }), el("small", "", ""));
    const x = el("button", "cmp-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "إغلاق");
    x.addEventListener("click", () => closeDialog(alDlg));
    h.append(t, x);
    const f = el("div", "field");
    const l = el("label", "", "نبّهني لو السعر وصل لـ (جنيه) أو أقل");
    const inp = document.createElement("input");
    inp.type = "number"; inp.id = "alPrice"; inp.inputMode = "numeric"; inp.min = "500"; inp.max = "1000000"; l.htmlFor = "alPrice";
    f.append(l, inp);
    const hint = el("p", "al-hint", "التنبيه بيتحفظ في متصفحك بس، ولما تفتح الموقع وتلاقي السعر وصل للرقم ده هيظهر لك إشعار فوق النتائج.");
    const msg = el("div", "msg bad"); msg.hidden = true;
    form.append(f, hint, msg);
    const foot = el("div", "pub-dlg-foot");
    const save = el("button", "btn", "حفظ التنبيه"); save.type = "button";
    const del = el("button", "btn ghost", "إلغاء التنبيه"); del.type = "button";
    foot.append(save, del);
    alDlg.append(h, form, foot);
    document.body.appendChild(alDlg);
    backdropClose(alDlg);
    alForm = { title: t.lastChild, inp, msg, save, del, x: null, btn: null };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save.click(); });
    save.addEventListener("click", () => {
      const v = Math.round(Number(inp.value));
      const x0 = alForm.x;
      if (!Number.isFinite(v) || v < 500) { msg.textContent = "اكتب سعر صحيح"; msg.hidden = false; return; }
      if (v >= x0.price) { msg.textContent = "اختار سعر أقل من السعر الحالي (" + fmt(x0.price) + " جنيه)"; msg.hidden = false; return; }
      alerts[pkey(x0)] = v; saveAlerts(); track("alert", x0);
      paintBell(alForm.btn, x0);
      closeDialog(alDlg);
      toast("هننبّهك لو السعر وصل " + fmt(v) + " جنيه أو أقل");
    });
    del.addEventListener("click", () => {
      delete alerts[pkey(alForm.x)]; saveAlerts();
      paintBell(alForm.btn, alForm.x);
      closeDialog(alDlg);
      toast("اتلغى التنبيه");
    });
  }
  function paintBell(btn, x) {
    if (!btn) return;
    const t = alertTarget(x);
    btn.setAttribute("aria-pressed", String(!!t));
    btn.lastChild.textContent = t ? "تنبيه ≤ " + fmt(t) : "نبّهني";
  }
  function openAlert(x, btn) {
    if (!alDlg) buildAlert();
    alForm.x = x; alForm.btn = btn;
    alForm.title.textContent = x.brand + " · " + x.name + " (السعر الحالي " + fmt(x.price) + " جنيه)";
    alForm.inp.value = alertTarget(x) || Math.max(500, Math.round((x.price * 0.95) / 50) * 50);
    alForm.msg.hidden = true;
    alForm.del.hidden = !alertTarget(x);
    openDialog(alDlg);
  }
  // بعد تحميل الأسعار: أي تنبيه السعر وصله بيظهر فوق النتائج لحد ما تضغط «تمام»
  function paintAlerts(list) {
    const box = $("alertBox");
    if (!box) return;
    box.replaceChildren();
    const hit = list.filter((x) => alertTarget(x) && x.price <= alertTarget(x));
    box.hidden = !hit.length;
    hit.forEach((x) => {
      const row = el("div", "al-row");
      const t = el("span", "al-txt");
      t.append(icon(ICON_BELL), el("b", "", x.name), el("span", "", " وصل " + fmt(x.price) + " جنيه (حدّدت " + fmt(alertTarget(x)) + ")"));
      const ok = el("button", "btn ghost small", "تمام"); ok.type = "button";
      ok.addEventListener("click", () => { delete alerts[pkey(x)]; saveAlerts(); paintAlerts(R); document.querySelectorAll(".act-btn.bell").forEach((b) => { if (b.dataset.k === pkey(x)) paintBell(b, x); }); });
      row.append(t, ok);
      box.appendChild(row);
    });
  }

  /* ---------- اختيار صاحب الموقع (بيتحدد من لوحة المدير) ---------- */
  let featured = null, featuredKey = "";
  function paintFeatured() {
    const box = $("featuredBox");
    if (!box || !featured || !R.length) return;
    const x = R.find((p) => pkey(p) === featured.key);
    if (!x) { box.hidden = true; return; }
    const sig = featured.key + "|" + featured.note + "|" + x.price;
    if (sig === featuredKey) return;
    featuredKey = sig;
    box.replaceChildren();
    const head = el("div", "ft-head");
    { const tg = el("span", "ft-tag", " اختيار صاحب الموقع"); tg.prepend(icon(ICON_STAR)); head.append(tg); }
    if (featured.note) head.appendChild(el("p", "ft-note", featured.note));
    const ol = el("ol", "list ft-list");
    ol.appendChild(card(x, 0, false, false, false));
    box.append(head, ol);
    box.hidden = false;
  }

  /* ---------- ربط الواجهة ---------- */
  function init() {
    bar = el("div", "cmp-bar");
    bar.hidden = true;
    barTxt = el("span", "cmp-txt");
    const go = el("button", "btn small", "قارن الآن"); go.type = "button"; go.id = "cmpGo";
    const clr = el("button", "btn ghost small", "مسح"); clr.type = "button";
    go.addEventListener("click", openCompare);
    clr.addEventListener("click", () => { cmp.length = 0; syncCmp(); if (dlg.open) closeDialog(dlg); });
    bar.append(barTxt, go, clr);
    document.body.appendChild(bar);

    dlg = el("dialog", "pub-dlg cmp-dlg");
    dlg.setAttribute("aria-labelledby", "cmpTitle");
    const h = el("div", "pub-dlg-head");
    const x = el("button", "cmp-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "إغلاق");
    x.addEventListener("click", () => closeDialog(dlg));
    h.append(Object.assign(el("h2", "", "مقارنة الموبايلات"), { id: "cmpTitle" }), x);
    dlgBody = el("div", "cmp-body");
    dlg.append(h, dlgBody);
    document.body.appendChild(dlg);
    backdropClose(dlg);
    syncCmp();

    trackVisit();
    watchSearch();
    watchMaintenance();
    setInterval(() => { if (!document.hidden) watchMaintenance(); }, 60000);
  }

  window.Features = {
    priceTag,
    isDrop,
    track,
    // اختيار المدير: بيجي من /api/site (ممكن يوصل قبل الأسعار أو بعدها، فبنحاول في الحالتين)
    onSite(o) { featured = o && o.featured && o.featured.key ? o.featured : null; paintFeatured(); },
    // أزرار «قارن» و«بلّغ» على كل كارت
    actions(acts, x) {
      const k = pkey(x);
      const c = actBtn("cmp", ICON_CMP, "قارن");
      c.dataset.k = k;
      c.setAttribute("aria-pressed", String(cmp.includes(k)));
      if (cmp.includes(k)) c.lastChild.textContent = "في المقارنة";
      c.addEventListener("click", () => { const adding = !cmp.includes(k); toggleCmp(x); if (adding && cmp.includes(k)) track("cmp", x); });
      const bell = actBtn("bell", ICON_BELL, "نبّهني");
      bell.dataset.k = k;
      bell.title = "نبّهني لو سعر الموبايل ده نزل لرقم تحدده";
      paintBell(bell, x);
      bell.addEventListener("click", () => openAlert(x, bell));
      const rp = actBtn("rep", ICON_FLAG, "بلّغ");
      rp.title = "بلّغ عن سعر أو معلومة غلط في الموبايل ده";
      rp.addEventListener("click", () => openReport(x));
      acts.append(c, bell, rp);
      if (window.Insights) acts.append(window.Insights.priceBtn(x));
    },
    // بعد تحميل الأسعار: نظبط شارة «نزل سعرها» وننضّف المقارنة من موبايلات اتشالت
    onData(list) {
      const n = list.filter(isDrop).length;
      const chip = $("dropChip");
      if (chip) { chip.hidden = n === 0; chip.replaceChildren(icon(ICON_DOWN), document.createTextNode(" نزل سعرها" + (n ? " (" + fmt(n) + ")" : ""))); }
      const alive = new Set(list.map(pkey));
      for (let i = cmp.length - 1; i >= 0; i--) if (!alive.has(cmp[i])) cmp.splice(i, 1);
      syncCmp();
      paintAlerts(list);
      paintFeatured();
    },
  };
  init();
})();
