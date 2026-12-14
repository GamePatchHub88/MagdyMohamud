"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const H = { "X-Requested-With": "admin" };
const PAGE = 40;

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function say(node, text, kind) {
  node.hidden = !text;
  node.textContent = text || "";
  node.className = "msg " + (kind || "");
}
function toast(text, kind) {
  const t = el("div", text, "toast " + (kind || ""));
  $("toasts").appendChild(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 320); }, 3800);
}
// عزل الأرقام اللاتينية عشان الوحدة ما تتقلبش قدام الرقم في الصفحة العربية
const iso = (t) => "\u2066" + t + "\u2069";
function fmtBytes(b) {
  if (!Number.isFinite(b)) return "—";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (b >= 1024 && i < 3) { b /= 1024; i++; }
  return iso((i ? (b >= 100 ? b.toFixed(0) : b.toFixed(1)) : Math.round(b)) + " " + u[i]);
}
const ms = (v) => iso((v < 10 ? v.toFixed(1) : Math.round(v)) + " ms");
const todayStr = () => new Date().toISOString().slice(0, 10);
const isHttps = (v) => /^https:\/\/\S+$/i.test(v || "");

async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== "/api/admin/login") showLogin();
  if (!res.ok) { const e = new Error(data.error || "حصل خطأ"); e.data = data; throw e; }
  return data;
}
const jsonOpts = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/* ---------- نافذة تأكيد ---------- */
function ask(title, text, okLabel) {
  const d = $("confirmDlg");
  if (typeof d.showModal !== "function") return Promise.resolve(window.confirm(title + "\n" + text));
  return new Promise((resolve) => {
    $("cfTitle").textContent = title;
    $("cfText").textContent = text;
    $("cfOk").textContent = okLabel || "تأكيد";
    d.returnValue = "";
    d.addEventListener("close", () => resolve(d.returnValue === "ok"), { once: true });
    d.showModal();
  });
}
$("cfOk").addEventListener("click", () => $("confirmDlg").close("ok"));
$("cfNo").addEventListener("click", () => $("confirmDlg").close("no"));
// الضغط على الخلفية يقفل النافذة
["phoneDlg", "confirmDlg", "histDlg"].forEach((id) => {
  $(id).addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
});

/* ---------- رسالة التنبيه ولون الموقع ---------- */
function apSay(text) { const m = $("apMsg"); m.textContent = text; m.hidden = !text; }
async function loadAppearance() {
  $("apSave").disabled = true; // ما نحفظش قبل ما القيم الحالية توصل
  apSay("");
  try {
    const a = await api("/api/admin/appearance");
    $("apTitle").value = a.noteTitle; $("apText").value = a.noteText;
    $("apOn").checked = a.noteOn; $("apColor").value = a.color;
    $("apSave").disabled = false;
  } catch (e) { apSay(e.message); }
}
$("apRed").addEventListener("click", () => { $("apColor").value = "#ee2024"; apSay("اضغط «حفظ» لتطبيق اللون"); });
$("apSave").addEventListener("click", async () => {
  try {
    await api("/api/admin/appearance", jsonOpts("PUT", { noteTitle: $("apTitle").value, noteText: $("apText").value, noteOn: $("apOn").checked, color: $("apColor").value }));
    apSay("اتحفظ ✓");
  } catch (e) { apSay(e.message); }
});

/* ---------- الدخول والتبويبات ---------- */
const TABS = ["overview", "phones", "upload", "storage", "site", "reports", "community", "market", "messages", "settings"];
function showTab(name, keepScroll) {
  if (!TABS.includes(name)) name = "overview";
  TABS.forEach((t) => {
    $("p-" + t).hidden = t !== name;
    document.querySelector('[data-tab="' + t + '"]').setAttribute("aria-selected", String(t === name));
  });
  history.replaceState(null, "", "#" + name);
  syncMore(name);
  if (name === "overview") loadOverview();
  if (name === "upload") loadBulkLast();
  if (name === "site") { loadFeatured(); loadAppearance(); }
  if (name === "storage") loadStorage();
  if (name === "settings") loadSettings();
  if (name === "reports") loadReports();
  if (name === "community" && typeof cmAdminShow === "function") cmAdminShow(); // مجتمع التجارب (admin-community.js)
  if (name === "market" && typeof marketShow === "function") marketShow(); // مركز استخبارات السوق (admin-market.js)
  if (name === "messages") { if (typeof loadChats === "function") loadChats(); }
  else if (typeof chatsLeave === "function") chatsLeave();
  if (!keepScroll) window.scrollTo({ top: 0, behavior: "smooth" });
}
/* قائمة «المزيد» (على الهاتف): بتجمع الأقسام الثانوية في قائمة صغيرة فوق الشريط السفلي */
const moreMenu = $("moreMenu"), moreBtn = $("moreTab");
function buildMore() {
  moreMenu.replaceChildren();
  document.querySelectorAll("#tabs .a-sec").forEach((t) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "menuitem"); b.dataset.go = t.dataset.tab;
    b.append(t.querySelector("svg").cloneNode(true));
    const sp = document.createElement("span"); sp.textContent = t.querySelector("span").textContent; b.append(sp);
    if (t.dataset.tab === "reports") { const bd = document.createElement("i"); bd.className = "a-badge"; bd.id = "rpBadge2"; bd.hidden = true; b.append(bd); }
    moreMenu.append(b);
  });
}
function toggleMore(open) {
  const on = open === undefined ? moreMenu.hidden : open;
  moreMenu.hidden = !on; moreBtn.setAttribute("aria-expanded", String(on));
}
function syncMore(name) {
  const sec = document.querySelector('#tabs .a-sec[data-tab="' + name + '"]');
  moreBtn.setAttribute("aria-selected", String(!!sec));
  moreMenu.querySelectorAll("[data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === name));
  const rb = $("rpBadge"), rb2 = $("rpBadge2");
  const n = rb && !rb.hidden ? rb.textContent : "";
  if (rb2) { rb2.hidden = !n; rb2.textContent = n; }
  $("moreDot").hidden = !n;
}
buildMore();
moreBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleMore(); });
moreMenu.addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (b) { toggleMore(false); showTab(b.dataset.go); }
});
document.addEventListener("click", (e) => { if (!moreMenu.hidden && !e.target.closest("#moreMenu")) toggleMore(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !moreMenu.hidden) { toggleMore(false); moreBtn.focus(); } });
if ($("rpBadge")) new MutationObserver(() => syncMore(location.hash.slice(1))).observe($("rpBadge"), { attributes: true, childList: true, characterData: true, subtree: true });

$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) { toggleMore(false); showTab(b.dataset.tab); }
});
window.addEventListener("hashchange", () => { if (!$("app").hidden) showTab(location.hash.slice(1), true); });

function showLogin() {
  $("app").hidden = true; $("topBtns").hidden = true; $("loginBox").hidden = false;
}
function showApp() {
  $("loginBox").hidden = true; $("app").hidden = false; $("topBtns").hidden = false;
  showTab(location.hash.slice(1), true);
  loadOwner();
  loadPhones();
  loadMaint();
  loadReports();
  if (typeof chatBadge === "function") chatBadge();
}
$("login").addEventListener("click", async () => {
  $("login").disabled = true;
  try {
    await api("/api/admin/login", jsonOpts("POST", { password: $("pw").value }));
    $("pw").value = ""; say($("loginErr"), ""); showApp();
  } catch (e) { say($("loginErr"), e.message, "bad"); }
  finally { $("login").disabled = false; }
});
$("pw").addEventListener("keydown", (e) => { if (e.key === "Enter") $("login").click(); });
$("logout").addEventListener("click", async () => { await api("/api/admin/logout", { method: "POST" }).catch(() => {}); showLogin(); });

/* ================= الموبايلات ================= */
let allPhones = [], lastUpload = null, editingId = null, shown = PAGE, staleOnly = false;
const sel = new Set();

const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>';
const daysOld = (d) => (d ? (Date.now() - new Date(d).getTime()) / 864e5 : Infinity);

function paintStats() {
  const box = $("phStats");
  box.replaceChildren();
  if (!allPhones.some((p) => daysOld(p.priceDate) > 30)) staleOnly = false;
  const n = allPhones.length;
  const brands = new Set(allPhones.map((p) => p.brand)).size;
  const avg = n ? Math.round(allPhones.reduce((a, p) => a + p.price, 0) / n) : 0;
  const stale = allPhones.filter((p) => daysOld(p.priceDate) > 30).length;
  const last = lastUpload?.at ? new Date(lastUpload.at).toLocaleDateString("ar-EG") : "—";
  [
    ["عدد الموبايلات", fmt(n), "آخر رفع: " + last, ""],
    ["عدد الشركات", fmt(brands), "", ""],
    ["متوسط السعر", fmt(avg), "جنيه مصري", ""],
    ["أسعار قديمة", fmt(stale), "أكتر من 30 يوم", stale ? "warn" : ""],
  ].forEach(([k, v, sub, cls], i) => {
    // كارت «أسعار قديمة» بيتضغط عليه عشان يعرض الموبايلات القديمة بس
    const clickable = i === 3 && stale > 0;
    const d = el(clickable ? "button" : "div", undefined, "a-stat " + cls + (clickable && staleOnly ? " active" : ""));
    if (clickable) {
      d.type = "button";
      d.setAttribute("aria-pressed", String(staleOnly));
      d.title = "اضغط لعرض الموبايلات اللي سعرها قديم بس";
      d.addEventListener("click", () => { staleOnly = !staleOnly; shown = PAGE; paintStats(); renderPhones(); });
    }
    d.append(el("span", k), el("b", v));
    const subTxt = clickable ? (staleOnly ? "اضغط لعرض الكل" : sub + " · اضغط للعرض") : sub;
    if (subTxt) d.appendChild(el("small", subTxt));
    box.appendChild(d);
  });
}

function paintBrands() {
  const brands = [...new Set(allPhones.map((p) => p.brand))].sort((a, b) => a.localeCompare(b, "ar"));
  const f = $("fBrandFilter"), cur = f.value;
  f.replaceChildren(new Option("كل الشركات", ""));
  brands.forEach((b) => f.appendChild(new Option(b, b)));
  f.value = brands.includes(cur) ? cur : "";
  const dl = $("brandList");
  dl.replaceChildren();
  brands.forEach((b) => { const o = document.createElement("option"); o.value = b; dl.appendChild(o); });
}

function filtered() {
  const q = $("q").value.trim().toLowerCase(), b = $("fBrandFilter").value;
  let list = allPhones.filter((p) => (!b || p.brand === b) && (!staleOnly || daysOld(p.priceDate) > 30) && (!q || `${p.brand} ${p.name} ${p.cpu || ""}`.toLowerCase().includes(q)));
  const by = $("sortBy").value;
  const cmp = {
    brand: (x, y) => x.brand.localeCompare(y.brand, "ar") || x.price - y.price,
    "price-asc": (x, y) => x.price - y.price,
    "price-desc": (x, y) => y.price - x.price,
    recent: (x, y) => String(y.priceDate || "").localeCompare(String(x.priceDate || "")),
    stale: (x, y) => String(x.priceDate || "").localeCompare(String(y.priceDate || "")),
  }[by];
  return list.sort(cmp);
}

// الضغط على صورة الموبايل في القائمة يفتحها ملء الشاشة، وتقدر تتنقّل بين صور الموبايلات الظاهرة
function zoomPhone(node, p) {
  if (!window.Lightbox) return;
  Lightbox.bind(node, () => {
    if (node.dataset.bad) return null;
    const list = filtered().filter((x) => isHttps(x.image));
    const items = list.map((x) => ({ src: x.image, alt: x.name, title: x.brand + " " + x.name, sub: fmt(x.price) + " ج.م" }));
    return { items, index: Math.max(0, list.findIndex((x) => x.id === p.id)) };
  }, "تكبير صورة " + p.name);
}

function row(p) {
  const r = el("article", undefined, "prow" + (sel.has(p.id) ? " sel" : "") + (p.id === editingId ? " is-editing" : ""));
  const cb = document.createElement("input");
  cb.type = "checkbox"; cb.className = "chk"; cb.checked = sel.has(p.id);
  cb.setAttribute("aria-label", "تحديد " + p.name);
  cb.addEventListener("change", () => { cb.checked ? sel.add(p.id) : sel.delete(p.id); r.classList.toggle("sel", cb.checked); paintBulk(); });

  const th = el("div", undefined, "pthumb");
  if (isHttps(p.image)) {
    const img = document.createElement("img");
    img.src = p.image; img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      th.replaceChildren(); th.insertAdjacentHTML("beforeend", PHONE_ICON);
      th.dataset.bad = "1"; th.classList.remove("zoomable");
      th.removeAttribute("tabindex"); th.removeAttribute("role"); th.removeAttribute("aria-label");
    });
    th.appendChild(img);
    zoomPhone(th, p);
  } else th.insertAdjacentHTML("beforeend", PHONE_ICON);

  const info = el("div", undefined, "pinfo");
  info.append(el("b", p.name), el("span", p.brand));

  const price = el("div", fmt(p.price), "pprice");
  price.appendChild(el("small", "ج.م"));

  const meta = el("div", undefined, "pmeta");
  meta.appendChild(el("span", `${fmt(p.ram)}GB / ${fmt(p.storage)}GB`, "tag"));
  if (p.cpu) meta.appendChild(el("span", p.cpu, "tag"));
  if (Number.isFinite(p.camera)) meta.appendChild(el("span", fmt(p.camera) + " MP", "tag"));
  if (Number.isFinite(p.battery)) meta.appendChild(el("span", fmt(p.battery) + " mAh", "tag"));
  if (p.g5) meta.appendChild(el("span", "5G", "tag ok"));
  if (p.cn) meta.appendChild(el("span", "صيني", "tag violet"));
  const old = daysOld(p.priceDate);
  meta.appendChild(el("span", p.priceDate || "بدون تاريخ", "tag" + (old > 60 ? " bad" : old > 30 ? " warn" : "")));
  if (Number.isFinite(p.prevPrice) && p.prevPrice !== p.price && daysOld(p.priceChangedAt) <= 30) {
    const dn = p.price < p.prevPrice;
    meta.appendChild(el("span", (dn ? "↓ " : "↑ ") + fmt(Math.abs(p.price - p.prevPrice)), "tag " + (dn ? "ok" : "warn")));
  }

  const act = el("div", undefined, "pact");
  const edit = el("button", "تعديل", "btn ghost small"); edit.type = "button";
  edit.addEventListener("click", () => openPhone(p));
  const del = el("button", "حذف", "btn danger small"); del.type = "button";
  del.addEventListener("click", async () => {
    if (!(await ask("حذف الموبايل؟", `هيتحذف «${p.brand} ${p.name}» من الموقع نهائيًا.`, "حذف"))) return;
    try {
      await api("/api/admin/phones/" + encodeURIComponent(p.id), { method: "DELETE" });
      sel.delete(p.id);
      toast("تم حذف الموبايل");
      loadPhones();
    } catch (e) { toast(e.message, "bad"); }
  });
  const dup = el("button", "نسخ", "btn ghost small"); dup.type = "button";
  dup.title = "إضافة موبايل جديد بنفس البيانات دي";
  dup.addEventListener("click", () => openPhone(null, p));
  const hist = el("button", "السجل", "btn ghost small"); hist.type = "button";
  hist.title = "تغيّرات سعر الموبايل ده";
  hist.addEventListener("click", () => openHistory(p));
  act.append(edit, hist, dup, del);
  r.append(cb, th, info, price, meta, act);
  return r;
}

function renderPhones() {
  const list = filtered();
  $("count").textContent = (list.length !== allPhones.length ? fmt(list.length) + " من " : "") + fmt(allPhones.length) + " موبايل";
  const box = $("rows");
  box.replaceChildren(...list.slice(0, shown).map(row));
  $("empty").hidden = list.length > 0;
  $("empty").textContent = allPhones.length ? "مفيش نتائج للبحث ده." : "لسه مفيش موبايلات. اضغط «إضافة موبايل» أو ارفع ملف أسعار.";
  $("more").hidden = list.length <= shown;
  $("more").textContent = "عرض المزيد (" + fmt(list.length - shown) + " متبقي)";
  paintBulk();
}

function paintBulk() {
  const list = filtered();
  const n = [...sel].filter((id) => allPhones.some((p) => p.id === id)).length;
  $("bulkAct").hidden = n === 0;
  $("bulkCount").textContent = fmt(n) + " محدد";
  const inList = list.filter((p) => sel.has(p.id)).length;
  $("selAll").checked = list.length > 0 && inList === list.length;
  $("selAll").indeterminate = inList > 0 && inList < list.length;
  $("selAllTxt").textContent = "تحديد كل النتائج (" + fmt(list.length) + ")";
}
$("selAll").addEventListener("change", () => {
  const on = $("selAll").checked;
  filtered().forEach((p) => (on ? sel.add(p.id) : sel.delete(p.id)));
  renderPhones();
});
$("more").addEventListener("click", () => { shown += PAGE; renderPhones(); });
["q", "fBrandFilter", "sortBy"].forEach((id) => $(id).addEventListener("input", () => { shown = PAGE; renderPhones(); }));

async function deleteKeys(keys) {
  let n = 0;
  for (let i = 0; i < keys.length; i += 300) {
    const r = await api("/api/admin/items/delete", jsonOpts("POST", { items: keys.slice(i, i + 300) }));
    n += r.deleted;
  }
  return n;
}
$("bulkDel").addEventListener("click", async () => {
  const ids = [...sel].filter((id) => allPhones.some((p) => p.id === id));
  if (!ids.length) return;
  if (!(await ask("حذف " + fmt(ids.length) + " موبايل؟", "هيتحذفوا من الموقع نهائيًا ومينفعش يرجعوا.", "حذف الكل"))) return;
  try {
    const n = await deleteKeys(ids.map((id) => "phone:" + id));
    ids.forEach((id) => sel.delete(id));
    toast("تم حذف " + fmt(n) + " موبايل");
    loadPhones();
  } catch (e) { toast(e.message, "bad"); }
});

async function loadPhones() {
  try {
    const { phones, last } = await api("/api/admin/phones");
    allPhones = phones; lastUpload = last;
    [...sel].forEach((id) => { if (!phones.some((p) => p.id === id)) sel.delete(id); });
    paintStats(); paintBrands(); renderPhones(); paintBulkBrands(); paintFeaturedOptions(); if (typeof paintSmart === "function") paintSmart();
    if (!$("p-reports").hidden) loadReports(); // عشان زر «تعديل الموبايل» في البلاغات يظهر
  } catch { /* لو الجلسة انتهت، api() بيعرض شاشة الدخول */ }
}

/* ---------- نافذة الإضافة والتعديل ---------- */
const F = { brand: "fBrand", name: "fName", price: "fPrice", ram: "fRam", storage: "fStorage", cpu: "fCpu", camera: "fCamera", battery: "fBattery", screenSize: "fScreen", refreshRate: "fRefresh", panel: "fPanel", priceDate: "fDate", url: "fUrl", image: "fImage" };
function paintEditImg() {
  const v = $("fImage").value.trim(), img = $("fImgPrev");
  img.hidden = !isHttps(v);
  if (isHttps(v)) img.src = v; else img.removeAttribute("src");
}
function fillForm(p, keepBrand) {
  const brand = keepBrand ? $("fBrand").value : "";
  Object.entries(F).forEach(([k, id]) => { $(id).value = p ? (p[k] ?? "") : ""; });
  if (!p) { $("fDate").value = todayStr(); $("fBrand").value = brand; }
  $("fG5").checked = !!p?.g5; $("fCn").checked = !!p?.cn;
  say($("editMsg"), "");
  paintEditImg();
}
function openPhone(p, tpl) {
  editingId = p ? p.id : null;
  fillForm(p || (tpl ? { ...tpl, priceDate: todayStr() } : null));
  $("dlgTitle").textContent = p ? "تعديل موبايل" : tpl ? "إضافة نسخة من موبايل" : "إضافة موبايل جديد";
  $("dlgSub").textContent = p ? p.brand + " · " + p.name : tpl ? "نسخة من: " + tpl.brand + " · " + tpl.name + ". غيّر الاسم أو الرام أو التخزين وبعدين احفظ." : "الحقول اللي عليها * مطلوبة، والباقي اختياري";
  $("editSaveNew").hidden = !!p;
  $("editSave").textContent = p ? "حفظ التعديل" : "إضافة الموبايل";
  $("phoneDlg").showModal();
  (p ? $("fPrice") : tpl ? $("fName") : $("fBrand")).focus({ preventScroll: true });
  renderPhones();
}
function closePhone() { if ($("phoneDlg").open) $("phoneDlg").close(); }
$("phoneDlg").addEventListener("close", () => { editingId = null; renderPhones(); });
$("addPhone").addEventListener("click", () => openPhone(null));
$("editCancel").addEventListener("click", closePhone);
$("dlgClose").addEventListener("click", closePhone);
$("fImage").addEventListener("input", paintEditImg);
$("fPrice").addEventListener("input", () => { $("fDate").value = todayStr(); });
$("phoneDlg").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox") { e.preventDefault(); $("editSave").click(); } });

async function savePhone(again) {
  const body = { g5: $("fG5").checked, cn: $("fCn").checked };
  Object.entries(F).forEach(([k, id]) => { body[k] = $(id).value; });
  $("editSave").disabled = $("editSaveNew").disabled = true;
  try {
    if (editingId) {
      const r = await api("/api/admin/phones/" + encodeURIComponent(editingId), jsonOpts("PUT", body));
      const i = allPhones.findIndex((x) => x.id === editingId);
      if (i >= 0) allPhones[i] = r.phone;
      toast("تم حفظ التعديل. هيظهر للزوار خلال دقيقة تقريبًا.");
      closePhone();
    } else {
      const r = await api("/api/admin/phones", jsonOpts("POST", body));
      allPhones.push(r.phone);
      toast("تمت إضافة «" + r.phone.name + "»");
      if (again) { fillForm(null, true); $("fName").focus(); } else closePhone();
    }
    paintStats(); paintBrands(); renderPhones(); paintBulkBrands(); paintFeaturedOptions();
  } catch (e) { say($("editMsg"), e.message, "bad"); $("editMsg").scrollIntoView({ block: "nearest" }); }
  finally { $("editSave").disabled = $("editSaveNew").disabled = false; }
}
$("editSave").addEventListener("click", () => savePhone(false));
$("editSaveNew").addEventListener("click", () => savePhone(true));

/* ---------- تصدير الموبايلات الظاهرة كملف CSV (بنفس أعمدة النموذج، فينفع ترفعه تاني) ---------- */
function csvCell(v, isText) {
  let s = v === undefined || v === null ? "" : String(v);
  if (isText && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // حماية من تنفيذ معادلات في Excel
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function exportCsv() {
  const list = filtered();
  if (!list.length) { toast("مفيش موبايلات للتصدير", "bad"); return; }
  const head = ["brand", "name", "price", "ram", "storage", "cpu", "camera", "battery", "5g", "chinese", "url", "image", "date", "screen size", "refresh rate", "panel"];
  const lines = list.map((p) => [
    csvCell(p.brand, 1), csvCell(p.name, 1), p.price, p.ram, p.storage, csvCell(p.cpu, 1),
    Number.isFinite(p.camera) ? p.camera : "", Number.isFinite(p.battery) ? p.battery : "", p.g5 ? 1 : 0, p.cn ? 1 : 0, csvCell(p.url, 1), csvCell(p.image, 1), csvCell(p.priceDate),
    Number.isFinite(p.screenSize) ? p.screenSize : "", Number.isFinite(p.refreshRate) ? p.refreshRate : "", csvCell(p.panel, 1),
  ].join(","));
  const blob = new Blob(["\ufeff" + head.join(",") + "\n" + lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "phones-" + todayStr() + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast("تم تصدير " + fmt(list.length) + " موبايل");
}
$("exportCsv").addEventListener("click", exportCsv);

// زر / يودّيك لخانة البحث بسرعة
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable)) return;
  if ($("app").hidden || $("p-phones").hidden || document.querySelector("dialog[open]")) return;
  e.preventDefault(); $("q").focus(); $("q").select();
});

// الضغط على أي معاينة صورة (الموبايل، الهيرو، صاحب الموقع) يفتحها ملء الشاشة
if (window.Lightbox) {
  const zoomOne = (id, title) => Lightbox.bind($(id), () => {
    const im = $(id), src = im.currentSrc || im.src;
    return src && !im.hidden ? { items: [{ src, alt: "", title: typeof title === "function" ? title() : title }], index: 0 } : null;
  }, "تكبير الصورة");
  zoomOne("fImgPrev", "صورة الموبايل");
  zoomOne("heroPrevImg", "صورة الهاتف في أول الموقع");
  zoomOne("avatarImg", () => $("ownerName").value || "صورة صاحب الموقع");
}

/* ================= رفع الأسعار ================= */
let checked = false;
const mode = () => document.querySelector('input[name="mode"]:checked').value;
function resetCheck() { checked = false; $("publish").disabled = true; $("stats").hidden = true; $("rejBox").hidden = true; say($("upMsg"), ""); }
function onFile() {
  resetCheck();
  const f = $("file").files[0];
  $("check").disabled = !f;
  $("dropTxt").textContent = f ? f.name + " · " + fmtBytes(f.size) : "اضغط لاختيار الملف أو اسحبه هنا";
}
$("file").addEventListener("change", onFile);
document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener("change", resetCheck));
["dragenter", "dragover"].forEach((ev) => $("drop").addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => $("drop").addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.remove("over"); }));
$("drop").addEventListener("drop", (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  try { const dt = new DataTransfer(); dt.items.add(f); $("file").files = dt.files; onFile(); } catch { toast("اختار الملف بالضغط على المربع", "bad"); }
});

function showSummary(r) {
  const dl = $("stats");
  dl.replaceChildren();
  [["صفوف سليمة", r.total], ["جديد", r.added], ["اتحدّث", r.updated], ["تغيّر سعره", r.priceChanged || 0], ["نزل سعره", r.priceDrops || 0], ["هيتشال", r.removed], ["مرفوض", r.rejectedCount]].forEach(([k, v]) => {
    const d = el("div"); d.append(el("dt", k), el("dd", fmt(v))); dl.appendChild(d);
  });
  dl.hidden = false;
  const body = $("rejBody");
  body.replaceChildren();
  (r.rejected || []).forEach((x) => {
    const tr = el("tr");
    tr.append(el("td", fmt(x.line), "num"), el("td", x.name), el("td", x.why));
    body.appendChild(tr);
  });
  $("rejBox").hidden = !(r.rejected && r.rejected.length);
}
function send(dry) {
  const fd = new FormData();
  fd.append("mode", mode());
  fd.append("dry", dry ? "1" : "0");
  fd.append("file", $("file").files[0]);
  return api("/api/admin/upload", { method: "POST", body: fd });
}
$("check").addEventListener("click", async () => {
  $("check").disabled = true;
  try {
    const r = await send(true);
    showSummary(r);
    checked = true;
    $("publish").disabled = false;
    say($("upMsg"), "الملف سليم. راجع الأرقام وبعدين اضغط «نشر على الموقع».", "ok");
  } catch (e) {
    if (e.data?.rejected) showSummary({ total: 0, added: 0, updated: 0, removed: 0, rejectedCount: e.data.rejected.length, rejected: e.data.rejected });
    say($("upMsg"), e.message, "bad");
  } finally { $("check").disabled = !$("file").files[0]; }
});
$("publish").addEventListener("click", async () => {
  if (!checked) return;
  if (mode() === "replace" && !(await ask("استبدال كامل؟", "أي موبايل مش موجود في الملف هيتشال من الموقع، حتى اللي أضفته يدويًا.", "نشر واستبدال"))) return;
  $("publish").disabled = true; $("check").disabled = true;
  try {
    const r = await send(false);
    showSummary(r);
    say($("upMsg"), `تم النشر: ${fmt(r.added)} جديد، ${fmt(r.updated)} اتحدّث (${fmt(r.priceChanged || 0)} اتغيّر سعره)، ${fmt(r.removed)} اتشال.`, "ok");
    toast("تم نشر الأسعار على الموقع");
    $("file").value = ""; $("dropTxt").textContent = "اضغط لاختيار الملف أو اسحبه هنا"; checked = false;
    loadPhones();
  } catch (e) {
    say($("upMsg"), e.message, "bad"); $("publish").disabled = false;
  } finally { $("check").disabled = !$("file").files[0]; }
});

/* ================= صاحب الموقع وصورة الهيرو ================= */
function paintAvatar(name, src) {
  $("avatarInit").textContent = [...name][0] || "م";
  const img = $("avatarImg");
  img.hidden = !src;
  if (src) { img.src = src; img.alt = name; } else img.removeAttribute("src");
}
function paintOwnerHero(o) {
  const src = o.hero === "file" ? "/api/hero-image?v=" + o.heroV : o.hero === "url" ? o.heroUrl : "";
  const img = $("heroPrevImg");
  img.hidden = !src; $("heroPrevTxt").hidden = !!src;
  if (src) img.src = src; else img.removeAttribute("src");
  $("delHero").hidden = !o.hero;
  if (o.hero === "url") $("heroUrl").value = o.heroUrl;
}
async function loadOwner() {
  try {
    const o = await api("/api/admin/owner");
    $("ownerName").value = o.name; $("ownerBio").value = o.bio || "";
    $("delPhoto").hidden = !o.hasPhoto;
    paintAvatar(o.name, o.hasPhoto ? "/api/owner-photo?v=" + o.photoV : "");
    paintOwnerHero(o);
  } catch { /* api() بيعرض شاشة الدخول عند الحاجة */ }
}
// تصغير الصورة في المتصفح (حد أقصى 900px) عشان صور الموبايل الكبيرة ما تتخطاش حد الرفع
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    return blob || file;
  } catch { return file; }
}
$("saveOwner").addEventListener("click", async () => {
  try {
    const r = await api("/api/admin/owner", jsonOpts("PUT", { name: $("ownerName").value, bio: $("ownerBio").value }));
    say($("ownerMsg"), "");
    toast("تم الحفظ: " + r.name);
    loadOwner();
  } catch (e) { say($("ownerMsg"), e.message, "bad"); }
});
$("photo").addEventListener("change", () => {
  const f = $("photo").files[0];
  $("savePhoto").disabled = !f;
  if (!f) return;
  const r = new FileReader();
  r.onload = () => paintAvatar($("ownerName").value, String(r.result));
  r.readAsDataURL(f);
});
$("savePhoto").addEventListener("click", async () => {
  const f = $("photo").files[0];
  if (!f) return;
  $("savePhoto").disabled = true;
  try {
    const fd = new FormData();
    fd.append("photo", await shrink(f), "owner.jpg");
    await api("/api/admin/owner-photo", { method: "POST", body: fd });
    $("photo").value = ""; say($("ownerMsg"), "");
    toast("تم رفع الصورة. هتظهر في الموقع خلال نصف دقيقة تقريبًا.");
    loadOwner();
  } catch (e) { say($("ownerMsg"), e.message, "bad"); $("savePhoto").disabled = false; }
});
$("delPhoto").addEventListener("click", async () => {
  if (!(await ask("حذف صورة صاحب الموقع؟", "هتختفي من الموقع وترجع الأيقونة الافتراضية.", "حذف"))) return;
  try { await api("/api/admin/owner-photo", { method: "DELETE" }); toast("تم حذف الصورة"); loadOwner(); }
  catch (e) { say($("ownerMsg"), e.message, "bad"); }
});
$("heroFile").addEventListener("change", () => {
  const f = $("heroFile").files[0];
  $("saveHeroFile").disabled = !f;
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { const img = $("heroPrevImg"); img.src = String(r.result); img.hidden = false; $("heroPrevTxt").hidden = true; };
  r.readAsDataURL(f);
});
$("saveHeroFile").addEventListener("click", async () => {
  const f = $("heroFile").files[0];
  if (!f) return;
  $("saveHeroFile").disabled = true;
  try {
    const fd = new FormData();
    fd.append("image", await shrink(f), "hero.jpg");
    await api("/api/admin/hero-image", { method: "POST", body: fd });
    $("heroFile").value = ""; $("heroUrl").value = ""; say($("heroMsg"), "");
    toast("تم رفع الصورة. هتظهر في الهيرو خلال نصف دقيقة تقريبًا.");
    loadOwner();
  } catch (e) { say($("heroMsg"), e.message, "bad"); $("saveHeroFile").disabled = false; }
});
$("saveHeroUrl").addEventListener("click", async () => {
  try {
    await api("/api/admin/hero-image", jsonOpts("PUT", { url: $("heroUrl").value }));
    say($("heroMsg"), ""); toast("تم حفظ الرابط. لو الصورة ما ظهرتش تأكد إنه رابط مباشر لصورة.");
    loadOwner();
  } catch (e) { say($("heroMsg"), e.message, "bad"); }
});
$("delHero").addEventListener("click", async () => {
  if (!(await ask("الرجوع للصورة الافتراضية؟", "هتتشال الصورة المخصّصة من الهيرو.", "تأكيد"))) return;
  try { await api("/api/admin/hero-image", { method: "DELETE" }); $("heroUrl").value = ""; toast("رجعت الصورة الافتراضية"); loadOwner(); }
  catch (e) { say($("heroMsg"), e.message, "bad"); }
});

/* ================= المساحة والسرعة ================= */
let stor = null, itFilter = "all", itShown = PAGE;
const itSel = new Set();
const TYPE_LABEL = { phone: "موبايل", media: "صورة", meta: "إعدادات" };
const TYPE_CLS = { phone: "tag", media: "tag violet", meta: "tag warn" };
const rate = (v, good, ok) => (v <= good ? "good" : v <= ok ? "ok" : "bad");
const RATE_TXT = { good: "ممتاز", ok: "مقبول", bad: "بطيء" };

let client = { fetchMs: null, bytes: null, load: null, me: null };
async function measureClient() {
  try {
    const t0 = performance.now();
    const r = await fetch("/api/phones", { cache: "no-store" });
    const buf = await r.arrayBuffer();
    client.fetchMs = performance.now() - t0; client.bytes = buf.byteLength;
    const t1 = performance.now();
    await fetch("/api/admin/me", { headers: H, cache: "no-store" });
    client.me = performance.now() - t1;
    const nav = performance.getEntriesByType("navigation")[0];
    client.load = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd - nav.startTime : null;
  } catch { /* القياس اختياري */ }
}

function metric(label, value, note, rating) {
  const d = el("div", undefined, "metric " + (rating || ""));
  d.append(el("span", label), el("b", value));
  if (rating) d.appendChild(el("span", RATE_TXT[rating], "pill " + rating));
  if (note) d.appendChild(el("small", note));
  return d;
}

function paintUsage() {
  const box = $("stUsage");
  box.replaceChildren();
  const d = stor.db;
  const t = stor.totals;
  if (!d) {
    $("stSub").textContent = "الاستضافة مش بتعرض إحصائيات المساحة";
    box.appendChild(el("p", "المساحة الكلية مش متاحة من الاستضافة، لكن ده حجم ما رفعته: " + fmtBytes(t.phones + t.media + t.meta), "lead"));
  } else {
    const used = d.storageSize + d.indexSize, pct = Math.min(100, (used / stor.limitBytes) * 100);
    $("stSub").textContent = "من حد " + fmtBytes(stor.limitBytes) + " (بتغيّره من متغير البيئة STORAGE_LIMIT_MB)";
    const top = el("div", undefined, "use-top");
    top.append(el("b", fmtBytes(used)), el("span", pct.toFixed(1) + "% من المساحة المتاحة"));
    const bar = el("div", undefined, "bar" + (pct > 90 ? " bad" : pct > 70 ? " warn" : ""));
    bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuenow", pct.toFixed(0)); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100");
    const fill = document.createElement("i");
    bar.appendChild(fill);
    box.append(top, bar);
    requestAnimationFrame(() => { fill.style.width = Math.max(pct, 1.5) + "%"; });
    if (pct > 70) box.appendChild(el("p", pct > 90 ? "المساحة قربت تخلص. احذف عناصر مش محتاجها من القائمة تحت." : "المساحة اتملت أكتر من 70%. راجع الصور الكبيرة في القائمة تحت.", "msg " + (pct > 90 ? "bad" : "")));
  }
  const split = el("div", undefined, "use-split");
  const add = (k, v) => { const x = el("div"); x.append(el("span", k), el("b", v)); split.appendChild(x); };
  add("الموبايلات (" + fmt(stor.items.filter((i) => i.type === "phone").length) + ")", fmtBytes(t.phones));
  add("الصور المرفوعة", fmtBytes(t.media));
  add("الإعدادات والسجلات", fmtBytes(t.meta));
  if (d) { add("الفهارس", fmtBytes(d.indexSize)); add("عدد السجلات", fmt(d.objects)); }
  box.appendChild(split);
}

function paintSpeed() {
  const s = stor.speed, grid = $("spGrid");
  grid.replaceChildren();
  const items = [
    metric("سرعة الاتصال بقاعدة البيانات", ms(s.pingAvg), "أسرع " + ms(s.pingMin) + " · أبطأ " + ms(s.pingMax), rate(s.pingAvg, 80, 250)),
    metric("زمن جلب الموبايلات (السيرفر)", ms(s.queryMs), fmt(s.phonesCount) + " موبايل", rate(s.queryMs, 150, 500)),
    metric("حجم بيانات الموبايلات", fmtBytes(s.payloadBytes), "اللي بيتحمّل عند كل زائر", rate(s.payloadBytes, 300 * 1024, 800 * 1024)),
  ];
  if (client.fetchMs != null) items.push(metric("تحميل البيانات من متصفحك", ms(client.fetchMs), "من طلب الموقع لحد وصول القائمة", rate(client.fetchMs, 500, 1500)));
  if (client.me != null) items.push(metric("استجابة السيرفر", ms(client.me), "زمن رد واحد من لوحتك", rate(client.me, 250, 800)));
  if (client.load != null) items.push(metric("تحميل صفحة اللوحة", ms(client.load), "من الفتح لحد الاكتمال", rate(client.load, 1500, 3500)));
  items.push(metric("السيرفر", iso(Math.round(stor.server.rssBytes / 1048576) + " MB"), "شغال من " + (stor.server.uptimeSec >= 3600 ? Math.round(stor.server.uptimeSec / 3600) + " ساعة" : Math.max(1, Math.round(stor.server.uptimeSec / 60)) + " دقيقة") + " · Node " + iso(stor.server.node)));
  grid.append(...items);

  const rated = items.map((m) => ["good", "ok", "bad"].find((r) => m.classList.contains(r))).filter(Boolean);
  const bad = rated.filter((r) => r === "bad").length, okc = rated.filter((r) => r === "ok").length;
  $("spSub").textContent = "التقييم العام: " + (bad ? "محتاج تحسين" : okc ? "جيدة" : "ممتازة");

  const tips = [];
  if (s.pingAvg > 250) tips.push("الاتصال بالقاعدة بطيء: اختار منطقة (Region) للقاعدة قريبة من منطقة السيرفر.");
  if (s.payloadBytes > 800 * 1024) tips.push("قائمة الموبايلات كبيرة: احذف الموبايلات القديمة أو غير المهمة عشان الموقع يفتح أسرع.");
  if (stor.db && (stor.db.storageSize + stor.db.indexSize) / stor.limitBytes > 0.7) tips.push("مساحة التخزين قربت تخلص: احذف الصور الكبيرة من القائمة تحت.");
  if (client.fetchMs > 1500) tips.push("تحميل البيانات بطيء من عندك: جرّب تعيد القياس، ولو استمر يبقى المشكلة من الإنترنت أو السيرفر.");
  $("spTips").hidden = !tips.length;
  $("spTips").replaceChildren(...tips.map((t) => el("li", t)));
}

/* ---- أماكن الاستضافة: منطقة Vercel وبلد القاعدة ---- */
let locData = null;
const cName = (c) => { try { return c ? new Intl.DisplayNames(["ar"], { type: "region" }).of(c) : ""; } catch { return c || ""; } };
const place = (o) => (o ? [o.city, cName(o.country)].filter(Boolean).join("، ") : "") || "غير معروف";
async function loadLoc() {
  try { locData = await api("/api/admin/locations"); } catch { return; }
  const d = locData, sv = d.server, grid = $("locGrid");
  const verdict = d.km == null ? "" : d.km < 1500 ? "قريبين: ممتاز" : d.km < 4000 ? "مسافة متوسطة" : "بعيدين: ده بيبطّئ الموقع";
  const cls = d.km == null ? "" : d.km < 1500 ? "good" : d.km < 4000 ? "ok" : "bad";
  grid.replaceChildren(
    metric(sv.platform, place(sv), sv.region ? "المنطقة: " + sv.region : "المنطقة مش معروفة (متغير VERCEL_REGION غير موجود)"),
    metric("قاعدة البيانات", place(d.db), d.db ? (d.db.org || "") : "تعذّر تحديد المكان من الاستضافة"),
    metric("المسافة بينهم", d.km == null ? "—" : fmt(d.km) + " كم", verdict),
    metric("بلدك أنت", cName(d.you) || "غير معروف", "من اتصالك الحالي"),
  );
  const m = grid.children[2]; if (cls) m.classList.add(cls);
  $("locSub").textContent = d.km == null ? "مكان السيرفر أو القاعدة غير محدد" : verdict;
  const s = $("ovLoc");
  s.replaceChildren();
  [["السيرفر", place(sv)], ["القاعدة", place(d.db)], ["المسافة", d.km == null ? "—" : fmt(d.km) + " كم"]].forEach(([k, v]) => { const p = el("span", undefined, "loc-pill"); p.append(el("small", k), el("b", v)); s.appendChild(p); });
  if (cls === "bad") s.appendChild(el("span", "بُعد كبير بين السيرفر والقاعدة", "pill bad"));
}

/* ---- تشخيص سبب البطء: بيربط القياسات ببعض ويطلّع السبب الأرجح وحله ---- */
function diagnose() {
  const s = stor.speed, sv = stor.server, out = [];
  const add = (level, title, why, fix, w) => out.push({ level, title, why, fix, w });
  const perPhone = s.phonesCount ? s.payloadBytes / s.phonesCount : 0;
  const netPart = s.queryMs - s.pingAvg;
  if (locData && locData.km > 3500) add("bad", "السيرفر والقاعدة في بلدين بعيدين", "السيرفر في " + place(locData.server) + " والقاعدة في " + place(locData.db) + " (حوالي " + fmt(locData.km) + " كم)، وكل طلب بيعدّي المسافة دي.", "غيّر منطقة الدوال في Vercel (Settings ← Functions ← Region) لأقرب منطقة للقاعدة، أو انقل القاعدة.", 97);
  else if (locData && locData.km > 1500) add("warn", "مسافة متوسطة بين السيرفر والقاعدة", "حوالي " + fmt(locData.km) + " كم بين " + place(locData.server) + " و" + place(locData.db) + ".", "لو عايز أسرع، قرّب منطقة السيرفر من القاعدة.", 54);
  if (s.pingAvg > 250) add("bad", "قاعدة البيانات بعيدة عن السيرفر", "كل طلب بياخد " + Math.round(s.pingAvg) + " ms بس للوصول للقاعدة، وده بيتضاعف في كل صفحة.", "انقل القاعدة (Region) لنفس منطقة السيرفر أو أقرب منطقة ليه.", 95);
  else if (s.pingAvg > 80) add("warn", "الاتصال بالقاعدة أبطأ من المثالي", "متوسط " + Math.round(s.pingAvg) + " ms (المثالي أقل من 80).", "اتأكد إن القاعدة والسيرفر في نفس المنطقة.", 55);
  if (s.pingMax > 200 && s.pingMax > s.pingMin * 4) add("warn", "الاتصال بالقاعدة مش ثابت", "أبطأ قياس " + Math.round(s.pingMax) + " ms مقابل " + Math.round(s.pingMin) + " ms لأسرع واحد.", "ده غالبًا ضغط مؤقت على الاستضافة. أعد الفحص بعد دقيقة، ولو استمر فكّر في ترقية خطة القاعدة.", 50);
  if (s.queryMs > 500 && s.pingAvg <= 250) add("bad", "جلب الموبايلات من القاعدة بطيء", "الجلب أخد " + Math.round(s.queryMs) + " ms رغم إن الاتصال نفسه سريع، يعني المشكلة في حجم أو شكل البيانات.", "قلّل البيانات (الموبايلات القديمة والصور) واتأكد من فهرس السعر.", 85);
  else if (s.queryMs > 150 && netPart > 150) add("warn", "نقل البيانات من القاعدة بياخد وقت", "فرق ~" + Math.round(netPart) + " ms بين الجلب والاتصال المجرّد.", "تقليل حجم السجلات هيخفّضه.", 45);
  if (s.payloadBytes > 800 * 1024) add("bad", "قائمة الموبايلات كبيرة جدًا", "كل زائر بيحمّل " + fmtBytes(s.payloadBytes) + " (" + fmt(s.phonesCount) + " موبايل) قبل ما الصفحة تتفتح.", "احذف الموبايلات القديمة أو المكررة من «الأشياء المخزّنة».", 90);
  else if (s.payloadBytes > 300 * 1024) add("warn", "حجم البيانات فوق المستحسن", "الحجم " + fmtBytes(s.payloadBytes) + " والمستحسن أقل من 300KB.", "راجع الموبايلات اللي مش مهمة.", 50);
  if (perPhone > 5 * 1024) add("warn", "سجلات الموبايلات تقيلة", "متوسط السجل " + fmtBytes(perPhone) + ". الطبيعي أقل من 2KB، ودي علامة على صور مدمجة (base64) أو نصوص طويلة.", "استخدم روابط https للصور بدل رفعها داخل بيانات الموبايل.", 70);
  if (sv.uptimeSec < 120) add("warn", "السيرفر لسه بادئ حالًا", "شغّال من " + sv.uptimeSec + " ثانية بس، فأول الطلبات بتبقى أبطأ (cold start) والتخزين المؤقت لسه فاضي.", "أعد الفحص بعد دقيقة. لو بيتكرر، الاستضافة بتوقّف السيرفر عند عدم الاستخدام.", 60);
  if (sv.lagMs > 100) add(sv.lagMs > 300 ? "bad" : "warn", "السيرفر مشغول", "أعلى تأخّر في المعالجة آخر دقيقتين " + sv.lagMs + " ms، يعني عمليات تقيلة بتشغله.", "قلّل العمليات المتزامنة (رفع ملفات كبيرة مثلًا)، أو ارفع موارد الاستضافة.", sv.lagMs > 300 ? 88 : 58);
  else if (sv.load1 / sv.cpus > 1) add("warn", "ضغط على معالج الاستضافة", "الحِمل " + sv.load1.toFixed(1) + " على " + sv.cpus + " نواة.", "فكّر في خطة أقوى لو الزيارات زادت.", 52);
  if (sv.rssBytes > 450 * 1048576 || sv.heapBytes / sv.heapTotal > 0.9) add("warn", "ذاكرة السيرفر قربت تخلص", "بيستهلك " + Math.round(sv.rssBytes / 1048576) + " MB.", "أعد تشغيل الخدمة، ولو بيتكرر ارفع الذاكرة.", 55);
  if (stor.db && (stor.db.storageSize + stor.db.indexSize) / stor.limitBytes > 0.85) add("warn", "مساحة القاعدة قربت تخلص", "المساحة المستخدمة فوق 85%، وده ممكن يبطّئ الكتابة.", "احذف الصور والعناصر الكبيرة.", 48);
  if (client.fetchMs > 1500 && s.queryMs < 300 && s.payloadBytes < 500 * 1024) add("warn", "البطء من إنترنتك", "السيرفر ردّ بسرعة، لكن التحميل عندك أخد " + Math.round(client.fetchMs) + " ms.", "جرّب شبكة أو متصفح تاني. المشكلة غالبًا مش في الموقع.", 65);
  if (client.me > 800 && s.pingAvg < 100) add("warn", "رد السيرفر بطيء رغم سرعة القاعدة", "طلب بسيط أخد " + Math.round(client.me) + " ms.", "المسافة بينك وبين الاستضافة بعيدة، أو السيرفر مشغول لحظيًا.", 62);
  if (client.load > 3500 && client.fetchMs < 1000) add("warn", "تحميل الصفحة نفسها تقيل", "الصفحة أخدت " + Math.round(client.load) + " ms لحد الاكتمال.", "مسح الكاش وإعادة التحميل، وتأكد إن الضغط (gzip) شغال في الاستضافة.", 40);
  return out.sort((a, b) => b.w - a.w);
}
function paintDiagnosis() {
  const card = $("dgCard"), list = diagnose(), vd = $("dgVerdict"), box = $("dgList");
  card.hidden = false;
  vd.replaceChildren(); box.replaceChildren();
  const top = list[0], bad = list.some((x) => x.level === "bad");
  vd.className = "dg-verdict " + (!top ? "good" : bad ? "bad" : "ok");
  $("dgSub").textContent = !top ? "مفيش مشاكل ظاهرة" : fmt(list.length) + (list.length > 2 ? " أسباب محتملة" : " سبب محتمل") + " مرتّبة من الأرجح";
  const ic = ico(!top ? "check" : "alert"); ic.classList.add("dg-ico");
  const tx = el("div");
  tx.append(el("b", !top ? "السرعة ممتازة ومفيش سبب بطء" : "السبب الأرجح: " + top.title), el("span", !top ? "كل القياسات داخل الحدود الطبيعية، والموقع بيفتح بسرعة للزوار." : top.why));
  vd.append(ic, tx);
  list.forEach((x, i) => {
    const d = el("article", undefined, "dg-item " + x.level);
    const n = el("span", String(i + 1), "dg-n");
    const b = el("div"); b.append(el("b", x.title), el("p", x.why), el("p", "الحل: " + x.fix, "dg-fix"));
    d.append(n, b);
    box.appendChild(d);
  });
}

function itemList() {
  const q = $("itQ").value.trim().toLowerCase();
  return stor.items.filter((i) => (itFilter === "all" || i.type === itFilter) && (!q || (i.label + " " + i.sub).toLowerCase().includes(q))).sort((a, b) => b.bytes - a.bytes);
}
function paintItems() {
  const list = itemList();
  const max = Math.max(1, ...list.map((i) => i.bytes));
  $("itSub").textContent = fmt(stor.items.length) + " عنصر · " + fmtBytes(stor.items.reduce((a, i) => a + i.bytes, 0));
  const rows = list.slice(0, itShown).map((i) => {
    const r = el("article", undefined, "prow irow" + (itSel.has(i.key) ? " sel" : ""));
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.className = "chk"; cb.checked = itSel.has(i.key);
    cb.setAttribute("aria-label", "تحديد " + i.label);
    cb.addEventListener("change", () => { cb.checked ? itSel.add(i.key) : itSel.delete(i.key); r.classList.toggle("sel", cb.checked); paintItemBulk(); });
    const badge = el("span", TYPE_LABEL[i.type], (TYPE_CLS[i.type] || "tag") + " ibadge");
    const info = el("div", undefined, "pinfo");
    info.append(el("b", i.label), el("span", i.sub));
    const size = el("div", fmtBytes(i.bytes), "isize");
    const bar = el("div", undefined, "bar"), fill = document.createElement("i");
    bar.appendChild(fill); size.appendChild(bar);
    fill.style.width = Math.max(3, (i.bytes / max) * 100) + "%";
    const act = el("div", undefined, "pact");
    const del = el("button", "حذف", "btn danger small"); del.type = "button";
    del.addEventListener("click", () => removeItems([i]));
    act.appendChild(del);
    r.append(cb, badge, info, size, act);
    return r;
  });
  $("itRows").replaceChildren(...rows);
  $("itEmpty").hidden = list.length > 0;
  $("itMore").hidden = list.length <= itShown;
  $("itMore").textContent = "عرض المزيد (" + fmt(list.length - itShown) + " متبقي)";
  paintItemBulk();
}
function paintItemBulk() {
  const list = itemList();
  const n = [...itSel].filter((k) => stor.items.some((i) => i.key === k)).length;
  $("itAct").hidden = n === 0;
  $("itSel").textContent = fmt(n) + " محدد";
  const inList = list.filter((i) => itSel.has(i.key)).length;
  $("itAll").checked = list.length > 0 && inList === list.length;
  $("itAll").indeterminate = inList > 0 && inList < list.length;
  $("itAllTxt").textContent = "تحديد الكل (" + fmt(list.length) + ")";
}
async function removeItems(items) {
  const hasMedia = items.some((i) => i.type !== "phone");
  const title = items.length === 1 ? "حذف «" + items[0].label + "»؟" : "حذف " + fmt(items.length) + " عنصر؟";
  const note = hasMedia ? " (الصور والإعدادات هترجع للوضع الافتراضي في الموقع)" : "";
  if (!(await ask(title, "الحذف نهائي ومينفعش يتراجع عنه." + note, "حذف"))) return;
  try {
    const n = await deleteKeys(items.map((i) => i.key));
    items.forEach((i) => itSel.delete(i.key));
    toast("تم حذف " + fmt(n) + " عنصر");
    loadStorage(); loadPhones();
    if (hasMedia) loadOwner();
  } catch (e) { toast(e.message, "bad"); }
}
$("itAll").addEventListener("change", () => {
  const on = $("itAll").checked;
  itemList().forEach((i) => (on ? itSel.add(i.key) : itSel.delete(i.key)));
  paintItems();
});
$("itDel").addEventListener("click", () => removeItems(stor.items.filter((i) => itSel.has(i.key))));
$("itMore").addEventListener("click", () => { itShown += PAGE; paintItems(); });
$("itQ").addEventListener("input", () => { itShown = PAGE; paintItems(); });
$("itChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (!b) return;
  itFilter = b.dataset.f; itShown = PAGE;
  $("itChips").querySelectorAll("[data-f]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  if (stor) paintItems();
});

let storBusy = false;
async function loadStorage() {
  if (storBusy) return;
  storBusy = true;
  $("stRefresh").disabled = true; $("spRun").disabled = true; $("stSub").textContent = "بيتحمّل...";
  try {
    const [d] = await Promise.all([api("/api/admin/storage"), measureClient(), loadLoc()]);
    stor = d;
    [...itSel].forEach((k) => { if (!d.items.some((i) => i.key === k)) itSel.delete(k); });
    paintUsage(); paintSpeed(); paintDiagnosis(); paintItems();
  } catch (e) { $("stSub").textContent = e.message; toast(e.message, "bad"); }
  finally { storBusy = false; $("stRefresh").disabled = false; $("spRun").disabled = false; }
}
$("stRefresh").addEventListener("click", loadStorage);
$("spRun").addEventListener("click", loadStorage);

api("/api/admin/me").then(showApp).catch(showLogin);


/* ---------- الإعدادات: كلمة السر والسيو والإعلان ---------- */
function fmtWhen(v) {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" });
}
function paintSerp() {
  const site = $("serpU").dataset.site || location.origin;
  $("serpU").textContent = site.replace(/^https?:\/\//, "");
  $("serpT").textContent = $("seoTitle").value.trim() || "—";
  $("serpD").textContent = $("seoDesc").value.trim() || "—";
  const t = $("seoTitle").value.trim().length, d = $("seoDesc").value.trim().length;
  $("seoTitleC").textContent = t + " / 60 (المثالي)";
  $("seoTitleC").classList.toggle("over", t > 60);
  $("seoDescC").textContent = d + " / 160 (المثالي)";
  $("seoDescC").classList.toggle("over", d > 160);
}
function paintPwState(custom) {
  $("pwState").textContent = custom ? "بتستخدم كلمة سر خاصة + الاحتياطية الثابتة" : "بتستخدم الكلمة الاحتياطية الثابتة فقط";
  $("pwState").classList.toggle("ok", !!custom);
  $("pwReset").hidden = !custom;
}
async function loadSettings() {
  try {
    const [sec, seo, bn] = await Promise.all([api("/api/admin/security"), api("/api/admin/seo"), api("/api/admin/banner")]);
    paintPwState(sec.custom);
    const body = $("logBody"); body.textContent = "";
    sec.log.forEach((x) => {
      const tr = el("tr");
      tr.append(el("td", fmtWhen(x.at)), el("td", x.ok ? "نجح" : "فشل", x.ok ? "ok" : "no"), el("td", x.ok ? (x.via === "custom" ? "الخاصة" : "الاحتياطية") : "—"), el("td", x.ip || "—"));
      body.appendChild(tr);
    });
    if (!sec.log.length) { const tr = el("tr"); const td = el("td", "مفيش محاولات مسجّلة بعد"); td.colSpan = 4; tr.appendChild(td); body.appendChild(tr); }

    $("seoTitle").value = seo.title; $("seoDesc").value = seo.description; $("seoKw").value = seo.keywords; $("seoImg").value = seo.ogImage || "";
    $("seoTitle").dataset.def = seo.defaults.title; $("seoDesc").dataset.def = seo.defaults.description; $("seoKw").dataset.def = seo.defaults.keywords;
    $("serpU").dataset.site = seo.site;
    const st = $("seoStats"); st.textContent = "";
    [["صفحات في الـ sitemap", seo.pages], ["صفحات موبايلات", seo.phones], ["صفحات شركات", seo.brands]].forEach(([a, b]) => {
      const d = el("div", undefined, "a-stat"); d.append(el("span", a), el("b", fmt(b))); st.appendChild(d);
    });
    if (!seo.siteFromEnv) say($("seoMsg"), "نصيحة: حدّد SITE_URL في متغيرات البيئة (مثال https://example.com) عشان الروابط في الـ sitemap تكون ثابتة.", "");
    paintSerp();
    $("bnText").value = bn.text; $("bnOn").checked = bn.on;
    loadMaint();
  } catch (e) { toast(e.message, "bad"); }
}
["seoTitle", "seoDesc"].forEach((id) => $(id).addEventListener("input", paintSerp));

$("pwSave").addEventListener("click", async () => {
  const cur = $("pwCur").value, a = $("pwNew").value, b = $("pwNew2").value;
  if (a !== b) return say($("pwMsg"), "تأكيد كلمة السر مش مطابق", "bad");
  $("pwSave").disabled = true;
  try {
    const r = await api("/api/admin/password", jsonOpts("PUT", { current: cur, next: a }));
    $("pwCur").value = $("pwNew").value = $("pwNew2").value = "";
    say($("pwMsg"), "تم حفظ كلمة السر الجديدة، والأجهزة التانية اتسجّل منها خروج.", "ok");
    paintPwState(r.custom);
  } catch (e) { say($("pwMsg"), e.message, "bad"); }
  finally { $("pwSave").disabled = false; }
});
$("pwReset").addEventListener("click", async () => {
  if (!$("pwCur").value) return say($("pwMsg"), "اكتب كلمة السر الحالية الأول", "bad");
  if (!(await ask("الرجوع للكلمة الاحتياطية", "كلمة السر الخاصة هتتمسح، وهتدخل بعد كده بالاحتياطية الثابتة فقط.", "رجوع"))) return;
  try {
    const r = await api("/api/admin/password/reset", jsonOpts("POST", { current: $("pwCur").value }));
    $("pwCur").value = ""; say($("pwMsg"), "اتمسحت الكلمة الخاصة.", "ok"); paintPwState(r.custom);
  } catch (e) { say($("pwMsg"), e.message, "bad"); }
});
$("logoutAll").addEventListener("click", async () => {
  if (!(await ask("خروج من كل الأجهزة", "هتتسجّل خروج من كل الجلسات بما فيها دي.", "خروج"))) return;
  try { await api("/api/admin/logout-all", { method: "POST" }); showLogin(); } catch (e) { toast(e.message, "bad"); }
});
$("seoSave").addEventListener("click", async () => {
  try {
    await api("/api/admin/seo", jsonOpts("PUT", { title: $("seoTitle").value, description: $("seoDesc").value, keywords: $("seoKw").value, ogImage: $("seoImg").value }));
    say($("seoMsg"), ""); toast("تم حفظ إعدادات السيو (بتظهر للزوار خلال دقايق)");
  } catch (e) { say($("seoMsg"), e.message, "bad"); }
});
$("seoDefault").addEventListener("click", () => {
  ["seoTitle", "seoDesc", "seoKw"].forEach((id) => { $(id).value = $(id).dataset.def || ""; });
  $("seoImg").value = ""; paintSerp();
});
$("bnSave").addEventListener("click", async () => {
  try {
    const r = await api("/api/admin/banner", jsonOpts("PUT", { text: $("bnText").value, on: $("bnOn").checked }));
    $("bnOn").checked = r.on; say($("bnMsg"), ""); toast(r.on ? "الإعلان ظاهر دلوقتي" : "الإعلان مخفي");
  } catch (e) { say($("bnMsg"), e.message, "bad"); }
});


/* ================= وضع الصيانة ================= */
const MT_TPL = {
  maint: ["الموقع متوقف مؤقتًا للصيانة", "بنجري صيانة بسيطة على الموقع. هنرجع خلال وقت قصير، شكرًا لصبرك."],
  prices: ["بنحدّث الأسعار", "بنرفع أحدث أسعار الموبايلات دلوقتي. ارجع بعد شوية وهتلاقي كل حاجة محدّثة."],
  dev: ["بنطوّر الموقع", "بنضيف ميزات جديدة للموقع وهنرجع لك بتجربة أحسن قريب."],
};
let maintState = null;
const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
};
const fromLocalInput = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : "";
};
function paintMtCount() { $("mtTextC").textContent = [...$("mtText").value].length + " / 500"; }
function paintMaint(m) {
  maintState = m;
  $("maintStrip").hidden = !m.on;
  $("maintStripTxt").textContent = "الموقع متوقف للزوار حاليًا" + (m.returnAt ? " · موعد العودة: " + fmtWhen(m.returnAt) : "") + ". انت شايفه عادي لأنك مدير.";
  const st = $("mtState");
  st.textContent = m.on ? "الموقع متوقف" : m.endedAuto ? "اتقفلت الصيانة تلقائيًا" : "الموقع شغّال";
  st.className = "pill " + (m.on ? "bad" : "good");
  $("mtTitle").value = m.title; $("mtText").value = m.message;
  $("mtTitle").placeholder = m.defaults.title; $("mtText").placeholder = m.defaults.message;
  $("mtReturn").value = toLocalInput(m.returnAt); $("mtAuto").checked = m.autoEnd; $("mtOn").checked = m.on;
  paintMtCount();
}
async function loadMaint() {
  try { paintMaint(await api("/api/admin/maintenance")); } catch { /* الجلسة انتهت أو مفيش اتصال */ }
}
$("mtText").addEventListener("input", paintMtCount);
$("mtTpls").addEventListener("click", (e) => {
  const t = MT_TPL[e.target.closest("[data-t]")?.dataset.t];
  if (!t) return;
  $("mtTitle").value = t[0]; $("mtText").value = t[1]; paintMtCount();
});
$("mtSave").addEventListener("click", async () => {
  if ($("mtReturn").value && !fromLocalInput($("mtReturn").value)) return say($("mtBox"), "موعد العودة غير صالح", "bad");
  const body = { on: $("mtOn").checked, title: $("mtTitle").value, message: $("mtText").value, returnAt: fromLocalInput($("mtReturn").value), autoEnd: $("mtAuto").checked };
  if (body.on && !(maintState && maintState.on) &&
      !(await ask("إيقاف الموقع للزوار؟", "الزوار هيشوفوا صفحة الصيانة بدل الموقع لحد ما تشغّله تاني. انت هتفضل تشوفه عادي.", "إيقاف الموقع"))) return;
  $("mtSave").disabled = true;
  try {
    const r = await api("/api/admin/maintenance", jsonOpts("PUT", body));
    paintMaint(r); say($("mtBox"), "");
    toast(r.on ? "الموقع متوقف دلوقتي للزوار" : "الموقع شغّال للزوار");
  } catch (e) { say($("mtBox"), e.message, "bad"); }
  finally { $("mtSave").disabled = false; }
});
$("maintStripOff").addEventListener("click", async () => {
  if (!maintState) return;
  $("maintStripOff").disabled = true;
  try {
    paintMaint(await api("/api/admin/maintenance", jsonOpts("PUT", { on: false, title: maintState.title, message: maintState.message, returnAt: maintState.returnAt || "", autoEnd: maintState.autoEnd })));
    toast("الموقع شغّال للزوار");
  } catch (e) { toast(e.message, "bad"); }
  finally { $("maintStripOff").disabled = false; }
});
$("mtPreview").addEventListener("click", () => {
  const q = new URLSearchParams({ title: $("mtTitle").value, message: $("mtText").value, returnAt: fromLocalInput($("mtReturn").value) });
  window.open("/api/admin/maintenance/preview?" + q.toString(), "_blank", "noopener");
});

/* ================= بلاغات الزوار ================= */
let rpStatus = "open";
async function loadReports() {
  try {
    const r = await api("/api/admin/reports" + (rpStatus ? "?status=" + rpStatus : ""));
    const b = $("rpBadge");
    b.hidden = !r.open; b.textContent = r.open > 99 ? "99+" : String(r.open);
    $("rpSub").textContent = fmt(r.open) + " مفتوح · " + fmt(r.done) + " تمت";
    $("rpClearDone").hidden = !r.done;
    $("rpRows").replaceChildren(...r.items.map(rpRow));
    $("rpEmpty").hidden = r.items.length > 0;
    $("rpEmpty").textContent = rpStatus === "open" ? "مفيش بلاغات مفتوحة. كله تمام." : "مفيش بلاغات هنا.";
  } catch { /* api() بيعرض شاشة الدخول لو الجلسة انتهت */ }
}
function rpRow(it) {
  const p = it.phone || {};
  const r = el("article", undefined, "prow rrow" + (it.status === "done" ? " done" : ""));
  const info = el("div", undefined, "pinfo");
  info.append(el("b", ((p.brand || "") + " " + (p.name || "موبايل محذوف")).trim()), el("span", it.reasonLabel + " · " + fmtWhen(it.at)));
  const tags = el("div", undefined, "pmeta");
  if (p.ram) tags.appendChild(el("span", `${fmt(p.ram)}GB / ${fmt(p.storage)}GB`, "tag"));
  if (it.currentPrice !== null) tags.appendChild(el("span", "السعر الحالي: " + fmt(it.currentPrice), "tag"));
  if (it.suggestedPrice) tags.appendChild(el("span", "المقترح: " + fmt(it.suggestedPrice), "tag warn"));
  if (!it.phoneId) tags.appendChild(el("span", "الموبايل اتحذف أو اتعدّل", "tag bad"));
  if (it.status === "done") tags.appendChild(el("span", "تمت", "tag ok"));
  const act = el("div", undefined, "pact");
  const ph = it.phoneId ? allPhones.find((x) => x.id === it.phoneId) : null;
  if (ph) {
    const ed = el("button", "تعديل الموبايل", "btn ghost small"); ed.type = "button";
    ed.addEventListener("click", () => openPhone(ph));
    act.appendChild(ed);
  }
  const tg = el("button", it.status === "done" ? "إعادة فتح" : "تم", "btn ghost small"); tg.type = "button";
  tg.addEventListener("click", async () => {
    try { await api("/api/admin/reports/" + encodeURIComponent(it.id), jsonOpts("PUT", { status: it.status === "done" ? "open" : "done" })); loadReports(); }
    catch (e) { toast(e.message, "bad"); }
  });
  const del = el("button", "حذف", "btn danger small"); del.type = "button";
  del.addEventListener("click", async () => {
    try { await api("/api/admin/reports/delete", jsonOpts("POST", { ids: [it.id] })); loadReports(); }
    catch (e) { toast(e.message, "bad"); }
  });
  act.append(tg, del);
  r.append(info);
  if (it.note) r.appendChild(el("p", it.note, "rnote"));
  r.append(tags, act);
  return r;
}
$("rpChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-s]");
  if (!b) return;
  rpStatus = b.dataset.s;
  $("rpChips").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === b)));
  loadReports();
});
$("rpRefresh").addEventListener("click", loadReports);
$("rpClearDone").addEventListener("click", async () => {
  if (!(await ask("حذف البلاغات المعالجة؟", "كل البلاغات اللي علّمتها «تم» هتتحذف نهائيًا.", "حذف"))) return;
  try {
    const r = await api("/api/admin/reports/delete", jsonOpts("POST", { done: true }));
    toast("تم حذف " + fmt(r.deleted) + " بلاغ"); loadReports();
  } catch (e) { toast(e.message, "bad"); }
});

/* ================= سجل أسعار موبايل ================= */
const SRC_LABEL = { upload: "رفع ملف", edit: "تعديل يدوي", manual: "إضافة يدوية" };
const SVGNS = "http://www.w3.org/2000/svg";
function paintHistChart(items) {
  const box = $("hsChart");
  box.replaceChildren();
  const pts = items.slice().reverse().map((h) => h.price); // من الأقدم للأحدث
  box.hidden = pts.length < 2;
  if (pts.length < 2) return;
  const lo = Math.min(...pts), hi = Math.max(...pts), W = 300, H = 90;
  const xy = pts.map((v, i) => [10 + (i / (pts.length - 1)) * (W - 20), hi === lo ? H / 2 : H - 12 - ((v - lo) / (hi - lo)) * (H - 24)]);
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.setAttribute("class", "hs-svg"); s.setAttribute("role", "img");
  s.setAttribute("aria-label", "رسم بياني لتغيّر السعر");
  const line = document.createElementNS(SVGNS, "polyline");
  line.setAttribute("points", xy.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" "));
  line.setAttribute("class", "hs-line");
  s.appendChild(line);
  xy.forEach(([x, y]) => {
    const c = document.createElementNS(SVGNS, "circle");
    c.setAttribute("cx", x.toFixed(1)); c.setAttribute("cy", y.toFixed(1)); c.setAttribute("r", "3.5"); c.setAttribute("class", "hs-dot");
    s.appendChild(c);
  });
  const rng = el("div", undefined, "hs-range");
  rng.append(el("span", "أقل سعر: " + fmt(lo)), el("span", "أعلى سعر: " + fmt(hi)));
  box.append(s, rng);
}
async function openHistory(p) {
  $("hsSub").textContent = p.brand + " · " + p.name;
  $("hsRows").replaceChildren(); $("hsChart").hidden = true; $("hsEmpty").hidden = true;
  $("histDlg").showModal();
  try {
    const r = await api("/api/admin/phones/" + encodeURIComponent(p.id) + "/history");
    $("hsEmpty").hidden = r.items.length > 0;
    paintHistChart(r.items);
    $("hsRows").replaceChildren(...r.items.map((h) => {
      const row = el("div", undefined, "hrow");
      const left = el("div");
      left.append(el("b", fmt(h.price) + " جنيه"), el("small", fmtWhen(h.at) + (SRC_LABEL[h.src] ? " · " + SRC_LABEL[h.src] : "")));
      let tag;
      if (h.prev === null) tag = el("span", "أول تسجيل", "tag");
      else if (h.price < h.prev) tag = el("span", "↓ " + fmt(h.prev - h.price), "tag ok");
      else if (h.price > h.prev) tag = el("span", "↑ " + fmt(h.price - h.prev), "tag warn");
      else tag = el("span", "—", "tag");
      row.append(left, tag);
      return row;
    }));
  } catch (e) { $("histDlg").close(); toast(e.message, "bad"); }
}
$("hsClose").addEventListener("click", () => $("histDlg").close());


/* ================= نظرة عامة: إحصائيات الزوار + جودة البيانات + آخر نشاط ================= */
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs, cls) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
  if (cls) n.setAttribute("class", cls);
  return n;
};
const USAGE_LABEL = {
  best: "الأفضل تقييمًا (متوازن)", gaming: "ألعاب (أقوى معالج)", camera: "تصوير (أعلى كاميرا)", value: "أحسن قيمة مقابل السعر",
  "price-asc": "الأرخص أولًا", "price-desc": "الأغلى أولًا", ram: "الأعلى رامًا", storage: "الأكبر تخزينًا", date: "الأحدث سعرًا",
};
let anDays = 14, ovData = null, anData = null;
// أيقونات خطية مرسومة (SVG) بدل الإيموجي
const ICONS = {
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  flag: '<path d="M5 22V4M5 4h11l-2 4 2 4H5"/>',
  alert: '<path d="M12 3l9.5 16.5h-19z"/><path d="M12 10v4M12 17h.01"/>',
  star: '<path d="M12 2.5l2.9 6.2 6.6.7-4.9 4.5 1.4 6.6L12 17l-6 3.5 1.4-6.6L2.5 9.4l6.6-.7z"/>',
  down: '<path d="M3 7l6 6 4-4 8 8"/><path d="M21 11v6h-6"/>',
  up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14c2.4.6 3.5 2.6 3.5 5"/>',
  userplus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M19 8v6M16 11h6"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
function ico(name) {
  const s = document.createElement("span");
  s.className = "ico";
  s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + "</svg>";
  return s;
}
function okBox(text) { const d = el("div", " " + text, "a-empty ok"); d.prepend(ico("check")); return d; }

function paintKpis() {
  const box = $("ovStats");
  box.replaceChildren();
  const t = ovData?.totals;
  const rows = [];
  if (t) rows.push(["عدد الموبايلات", fmt(t.phones), fmt(t.brands) + " شركة · من " + fmt(t.min) + " إلى " + fmt(t.max) + " جنيه", "", null]);
  if (anData) rows.push(["زوار مختلفون آخر " + fmt(anData.days) + " يوم", fmt(anData.visitors.uv || anData.totals.visits), fmt(anData.visitors.nv) + " جديد · " + fmt(anData.visitors.ret) + " راجع", "", null]);
  if (t) rows.push(["بلاغات مفتوحة", fmt(t.openReports), t.openReports ? "اضغط للمراجعة" : "مفيش بلاغات", t.openReports ? "warn" : "", () => showTab("reports")]);
  if (ovData) rows.push(["بيانات محتاجة مراجعة", fmt(ovData.issues), ovData.issues ? "اضغط لعرض التفاصيل" : "كله سليم", ovData.issues ? "warn" : "", () => $("ovQuality").scrollIntoView({ behavior: "smooth", block: "start" })]);
  const KI = ["phone", "eye", "flag", "alert"];
  rows.forEach(([k, v, sub, cls, fn], i) => {
    const d = el(fn ? "button" : "div", undefined, "a-stat kpi " + cls);
    if (fn) { d.type = "button"; d.addEventListener("click", fn); }
    const badge = ico(KI[Math.min(i, 3)]);
    badge.classList.add("kpi-ico");
    d.append(badge, el("span", k), el("b", v), el("small", sub));
    box.appendChild(d);
  });
}

function paintChart(series, prevUv) {
  const box = $("anChart");
  box.replaceChildren();
  const W = 640, H = 176, padB = 24, padT = 10, n = series.length, area = H - padB - padT;
  const max = Math.max(1, ...series.map((s) => Math.max(s.uv, s.searches)), ...(prevUv || []));
  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "رسم بياني للزيارات وعمليات البحث اليومية مع مقارنة بالفترة السابقة" });
  [0.5, 1].forEach((f) => { const y = H - padB - area * f; svg.appendChild(svgEl("line", { x1: 0, x2: W, y1: y, y2: y }, "an-grid")); });
  const t = svgEl("text", { x: 2, y: padT - 1 }, "an-lbl"); t.textContent = fmt(max); svg.appendChild(t);
  const slot = W / n, bw = Math.max(3, Math.min(22, slot * 0.36)), every = Math.ceil(n / 8);
  series.forEach((s, i) => {
    const cx = slot * i + slot / 2;
    [["uv", "v", cx - bw - 1, "زوار مختلفون"], ["searches", "s", cx + 1, "عمليات بحث"]].forEach(([k, c, x, lbl]) => {
      const v = s[k], h = v ? Math.max(2, (area * v) / max) : 0;
      const r = svgEl("rect", { x, y: H - padB - h, width: bw, height: h, rx: 2 }, "an-bar " + c);
      const tt = svgEl("title"); tt.textContent = s.day + " · " + lbl + ": " + fmt(v); r.appendChild(tt);
      svg.appendChild(r);
    });
    if (i % every === 0 || i === n - 1) {
      const [, m, d] = s.day.split("-");
      const lb = svgEl("text", { x: cx, y: H - 6, "text-anchor": "middle" }, "an-lbl");
      lb.textContent = Number(d) + "/" + Number(m);
      svg.appendChild(lb);
    }
  });
  if (prevUv && prevUv.some((v) => v > 0) && prevUv.length === n) {
    const pts = prevUv.map((v, i) => (slot * i + slot / 2).toFixed(1) + "," + (H - padB - (area * v) / max).toFixed(1));
    svg.appendChild(svgEl("polyline", { points: pts.join(" ") }, "an-prev"));
  }
  box.appendChild(svg);
}

/* مسار الزائر: زيارات ثم بحث ثم تفاعل مع موبايل (مقارنة/حفظ/مشاركة/تنبيه) */
function paintFunnel(an) {
  const box = $("anFunnel"), t = an.totals;
  const act = (t.cmp || 0) + (t.fav || 0) + (t.share || 0) + (t.alert || 0);
  box.replaceChildren();
  if (!t.visits) { box.appendChild(el("p", "لسه مفيش بيانات كفاية.", "summary")); $("anFunnelNote").textContent = ""; return; }
  const steps = [["زيارات", t.visits], ["عمليات بحث", t.searches || 0], ["تفاعل مع موبايل", act]];
  const max = Math.max(1, ...steps.map((s) => s[1]));
  steps.forEach(([label, n], i) => {
    const row = el("div", undefined, "an-bar-row");
    const tr = el("u", undefined, "an-track"), f = el("i");
    f.style.setProperty("--w", Math.max(3, Math.round((n / max) * 100)) + "%");
    tr.appendChild(f);
    const pct = i ? Math.round((n / t.visits) * 100) + "%" : "100%";
    row.append(el("span", label, "an-bl"), tr, el("b", fmt(n) + " · " + pct, "an-bn"));
    box.appendChild(row);
  });
  const sr = Math.round(((t.searches || 0) / t.visits) * 100), ar = Math.round((act / t.visits) * 100);
  $("anFunnelNote").textContent = sr < 40 ? "أقل من نص الزوار بيجرّبوا البحث بالميزانية، جرّب تبرز خانة الميزانية أكتر في أول الصفحة." : ar < 10 ? "الزوار بيدوّروا بس قليل منهم بيحفظ أو يقارن، ممكن يفيد تفكّرهم بالمقارنة والتنبيه." : "نسبة التفاعل كويسة، كمّل على نفس الشكل.";
}

/* أنشط أيام الأسبوع (متوسط الزيارات لكل يوم) */
const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
function paintWeekdays(series) {
  const box = $("anWeek"), note = $("anWeekNote");
  box.replaceChildren();
  const sum = Array(7).fill(0), cnt = Array(7).fill(0);
  series.forEach((s) => { const d = new Date(s.day + "T12:00:00Z").getUTCDay(); sum[d] += s.visits; cnt[d]++; });
  const avg = sum.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
  const max = Math.max(...avg);
  if (!max) { note.textContent = "لسه مفيش بيانات كفاية."; return; }
  const W = 320, H = 110, bw = 30, gap = (W - bw * 7) / 6;
  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + (H + 22), role: "img", "aria-label": "متوسط الزيارات حسب يوم الأسبوع" });
  const order = [6, 0, 1, 2, 3, 4, 5]; // من السبت
  const best = avg.indexOf(max);
  order.forEach((d, i) => {
    const h = Math.max(2, (avg[d] / max) * H), x = i * (bw + gap);
    const r = svgEl("rect", { x, y: H - h, width: bw, height: h, rx: 4 }, "an-bar " + (d === best ? "v" : "s"));
    const tt = svgEl("title"); tt.textContent = WEEKDAYS[d] + ": " + (Math.round(avg[d] * 10) / 10) + " زيارة في المتوسط"; r.appendChild(tt);
    svg.appendChild(r);
    const lb = svgEl("text", { x: x + bw / 2, y: H + 15, "text-anchor": "middle" }, "an-lbl");
    lb.textContent = WEEKDAYS[d].replace("ال", "").slice(0, 4);
    svg.appendChild(lb);
  });
  box.appendChild(svg);
  note.textContent = "أنشط يوم: " + WEEKDAYS[best] + " (متوسط " + (Math.round(max * 10) / 10) + " زيارة).";
}

function exportAnalyticsCsv() {
  if (!anData) return;
  const rows = [["التاريخ", "الزيارات", "الزوار المختلفون", "عمليات البحث"], ...anData.series.map((s) => [s.day, s.visits, s.uv, s.searches])];
  const csv = "\ufeff" + rows.map((r) => r.join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "analytics-" + anData.days + "d.csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("anCsv").addEventListener("click", exportAnalyticsCsv);

function barRows(box, rows, labelOf) {
  box.replaceChildren();
  if (!rows.length) { box.appendChild(el("p", "لسه مفيش بيانات كفاية.", "summary")); return; }
  const max = Math.max(...rows.map((r) => r.n));
  rows.forEach((r) => {
    const row = el("div", undefined, "an-bar-row");
    const tr = el("u", undefined, "an-track"), f = el("i");
    f.style.setProperty("--w", Math.max(4, Math.round((r.n / max) * 100)) + "%");
    tr.appendChild(f);
    row.append(el("span", labelOf(r), "an-bl"), tr, el("b", fmt(r.n), "an-bn"));
    box.appendChild(row);
  });
}

function paintAnalytics(an) {
  anData = an;
  const t = an.totals;
  $("anSub").textContent = t.visits || t.searches ? "آخر " + fmt(an.days) + " يوم: " + fmt(t.visits) + " زيارة، " + fmt(t.searches) + " بحث، " + fmt(t.cmp) + " مقارنة، " + fmt(t.fav) + " إضافة للمفضلة" : "لسه مفيش بيانات: الإحصائيات بتبدأ تتجمّع من أول زيارة بعد التحديث.";
  paintChart(an.series, an.prevUv);
  paintFunnel(an);
  paintWeekdays(an.series);
  paintVisitors(an);
  barRows($("anBudgets"), an.budgets, (r) => "حتى " + fmt(r.budget) + " جنيه");
  barRows($("anUsage"), an.usage.slice(0, 5), (r) => USAGE_LABEL[r.usage] || r.usage);
  const ol = $("anPhones");
  ol.replaceChildren();
  if (!an.phones.length) ol.appendChild(el("li", "لسه مفيش بيانات كفاية.", "summary"));
  an.phones.forEach((p) => {
    const li = el("li");
    const parts = [["cmp", "قارنوه"], ["fav", "حفظوه"], ["share", "شاركوه"], ["alert", "فعّلوا تنبيه له"]].filter(([k]) => p[k]).map(([k, l]) => l + " " + fmt(p[k]) + " مرة");
    li.append(el("b", p.name), el("small", parts.join(" · "), "summary"));
    ol.appendChild(li);
  });
  paintKpis();
}

const hr12 = (h) => (h % 12 || 12) + " " + (h >= 12 ? "م" : "ص");
// نسبة التغيّر عن الفترة اللي قبلها (شارة صغيرة فيها سهم مرسوم)
function delta(cur, prev) {
  const s = el("span", undefined, "dl");
  if (!prev && !cur) return s;
  if (!prev) { s.append(el("span", "جديد")); s.classList.add("up"); return s; }
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) { s.append(el("span", "ثابت")); return s; }
  s.classList.add(pct > 0 ? "up" : "dn");
  s.append(ico(pct > 0 ? "up" : "down"), el("span", Math.abs(pct) + "%"));
  return s;
}
function paintVisitors(an) {
  const box = $("vzBox"), v = an.visitors, t = an.totals, p = an.prev;
  box.replaceChildren();
  const has = v.uv > 0;
  const items = [
    ["users", "زوار مختلفون", v.uv, delta(v.uv, p.uv), ""],
    ["userplus", "زوار جدد", v.nv, delta(v.nv, p.nv), "new"],
    ["repeat", "زوار راجعون", v.ret, delta(v.ret, Math.max(0, p.uv - p.nv)), "ret"],
    ["eye", "إجمالي الزيارات", t.visits, delta(t.visits, p.visits), ""],
  ];
  items.forEach(([ic, label, val, d, cls]) => {
    const c = el("div", undefined, "vz-card " + cls);
    const top = el("div", undefined, "vz-top");
    const b = ico(ic); b.classList.add("vz-ico");
    top.append(b, d);
    c.append(top, el("b", fmt(val)), el("span", label));
    box.appendChild(c);
  });
  if (has) {
    const pct = Math.round((v.ret / v.uv) * 100);
    const bar = el("div", undefined, "vz-split");
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", "جدد " + (100 - pct) + "% وراجعون " + pct + "%");
    const a = el("i", undefined, "new"), r = el("i", undefined, "ret");
    a.style.setProperty("--w", 100 - pct + "%"); r.style.setProperty("--w", pct + "%");
    bar.append(a, r);
    const lg = el("div", undefined, "vz-split-lg");
    lg.append(el("span", "جدد " + (100 - pct) + "%", "n"), el("span", "راجعون " + pct + "%", "r"));
    box.append(bar, lg);
  }
  paintInsights(an);
  paintHours(an.hours);
}
function paintInsights(an) {
  const box = $("vzInsights"), v = an.visitors, t = an.totals, p = an.prev;
  box.replaceChildren();
  const tips = [];
  if (!v.uv) {
    tips.push(t.visits ? "أرقام «المختلفين» و«الجدد» بتبدأ تتجمّع من أول زيارة بعد التحديث، والزيارات القديمة محسوبة في الإجمالي بس." : "لسه مفيش زيارات مسجّلة. أول ما يزورك حد هتظهر هنا تحليلات تلقائية.");
  } else {
    const rate = Math.round((v.ret / v.uv) * 100);
    tips.push(rate >= 40 ? "معدل الرجوع " + rate + "%: جمهورك وفي وبيرجع، كمّل بتحديث الأسعار باستمرار."
      : rate >= 20 ? "معدل الرجوع " + rate + "%: كويس. إضافة موبايلات جديدة وتحديث الأسعار هيزوّده."
      : "معدل الرجوع " + rate + "% بس: أغلب الزوار جدد. شجّعهم يرجعوا بتفعيل «تنبيه السعر» والمفضلة، وشارك رابط الموقع في جروبات.");
    if (p.uv >= 5) {
      const ch = Math.round(((v.uv - p.uv) / p.uv) * 100);
      if (ch >= 20) tips.push("الزوار زادوا " + ch + "% عن الفترة اللي قبلها: كمّل على نفس الاستراتيجية.");
      else if (ch <= -20) tips.push("الزوار قلّوا " + Math.abs(ch) + "% عن الفترة اللي قبلها: راجع حداثة الأسعار وجرّب تنشر الموقع تاني.");
    }
    if (t.visits / v.uv >= 1.4) tips.push("الزائر بيرجع في المتوسط " + (t.visits / v.uv).toFixed(1) + " مرة في اليوم: ده معناه إن المحتوى مفيد ومحتاج مقارنة قبل الشراء.");
    if (t.searches / v.uv < 0.8) tips.push("قليلين بيستخدموا شريط الميزانية (" + (t.searches / v.uv).toFixed(1) + " بحث للزائر): ممكن تبرز الأزرار السريعة أو تضيف ميزانيات شائعة.");
  }
  const best = an.series.reduce((m, s) => (s.uv > m.uv ? s : m), { uv: 0 });
  if (best.uv > 0) { const [, m, d] = best.day.split("-"); tips.push("أنشط يوم: " + Number(d) + "/" + Number(m) + " (" + fmt(best.uv) + " زائر مختلف)."); }
  tips.forEach((tx) => { const row = el("div", " " + tx, "vz-tip"); row.prepend(ico("bulb")); box.appendChild(row); });
}
function paintHours(hours) {
  const box = $("anHours"), peakEl = $("anPeak");
  box.replaceChildren();
  const max = Math.max(...hours), total = hours.reduce((a, b) => a + b, 0);
  if (!total) { peakEl.textContent = "لسه مفيش بيانات كفاية."; return; }
  const peak = hours.indexOf(max);
  const svg = svgEl("svg", { viewBox: "0 0 240 84", role: "img", "aria-label": "الزيارات حسب ساعات اليوم" });
  hours.forEach((n, h) => {
    const bh = n ? Math.max(2, (60 * n) / max) : 0;
    const r = svgEl("rect", { x: h * 10 + 1, y: 64 - bh, width: 8, height: bh, rx: 2 }, "hr-bar" + (h === peak ? " pk" : ""));
    const tt = svgEl("title"); tt.textContent = hr12(h) + ": " + fmt(n); r.appendChild(tt);
    svg.appendChild(r);
  });
  [0, 6, 12, 18, 23].forEach((h) => { const t = svgEl("text", { x: h * 10 + 5, y: 80, "text-anchor": "middle" }, "an-lbl"); t.textContent = h; svg.appendChild(t); });
  box.appendChild(svg);
  peakEl.textContent = "الذروة حوالي الساعة " + hr12(peak) + ". الأفضل تحدّث الأسعار قبلها بساعة.";
}

function paintQuality(groups) {
  const box = $("ovQuality");
  box.replaceChildren();
  const bad = groups.filter((g) => g.count > 0);
  $("qSub").textContent = bad.length ? "اضغط على أي موبايل لتعديله مباشرة" : "";
  if (!bad.length) { box.appendChild(okBox("كل بيانات الموبايلات سليمة: سعر محدّث ومعالج وكاميرا وصورة ورابط مصدر.")); return; }
  bad.forEach((g) => {
    const blk = el("div", undefined, "q-block");
    const h = el("div", undefined, "q-head");
    h.append(el("b", g.label), el("span", fmt(g.count), "pill ok"));
    blk.append(h, el("p", g.hint, "summary"));
    const chips = el("div", undefined, "chips q-chips");
    g.items.forEach((it) => {
      const b = el("button", it.brand + " · " + it.name, "chip");
      b.type = "button";
      b.addEventListener("click", () => {
        const p = allPhones.find((x) => x.id === it.id);
        if (p) openPhone(p); else toast("حدّث الصفحة وجرّب تاني", "bad");
      });
      chips.appendChild(b);
    });
    if (g.count > g.items.length) chips.appendChild(el("span", "و" + fmt(g.count - g.items.length) + " كمان", "summary"));
    blk.appendChild(chips);
    box.appendChild(blk);
  });
}

function paintWeek(ov) {
  const box = $("ovWeek");
  box.replaceChildren();
  const w = ov.week;
  const pills = el("div", undefined, "an-pills");
  const mk = (ic, t, c) => { const p = el("span", " " + t, "pill pill-ic " + c); p.prepend(ico(ic)); return p; };
  pills.append(mk("down", "نزل سعر " + fmt(w.drops), "ok"), mk("up", "زاد سعر " + fmt(w.rises), "bad"), mk("plus", "اتضاف " + fmt(w.added), ""));
  box.appendChild(pills);
  if (w.recent.length) {
    const ul = el("ul", undefined, "an-audit");
    w.recent.forEach((r) => {
      const li = el("li");
      li.append(el("span", fmtWhen(r.at), "an-when"), el("span", r.brand + " " + r.name + ": " + fmt(r.from) + " ← " + fmt(r.to) + " جنيه"));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  } else box.appendChild(el("p", "مفيش تغيّر في الأسعار الأسبوع ده.", "summary"));
  if (ov.featured) { const p = el("p", " اختيار صاحب الموقع حاليًا: " + ov.featured.name, "summary an-feat"); p.prepend(ico("star")); box.appendChild(p); }
}

function paintAudit(items) {
  const ul = $("ovAudit");
  ul.replaceChildren();
  if (!items.length) { ul.appendChild(el("li", "لسه مفيش عمليات مسجّلة.", "summary")); return; }
  items.forEach((a) => {
    const li = el("li");
    li.append(el("span", fmtWhen(a.at), "an-when"), el("span", a.what), el("small", iso(a.ip || ""), "summary"));
    ul.appendChild(li);
  });
}

/* ---- بطل نظرة عامة: درجة صحة الموقع + أهم ما يحتاج تدخّل + اختصارات ---- */
function healthOf(ov) {
  const n = Math.max(1, ov.totals.phones), q = Object.fromEntries(ov.quality.map((g) => [g.id, g.count]));
  const parts = [
    ["حداثة الأسعار", 100 - Math.min(100, ((q.stale || 0) / n) * 130), 35],
    ["اكتمال المواصفات", 100 - Math.min(100, (((q.noCpu || 0) + (q.unknownCpu || 0) + (q.noCamera || 0)) / (n * 3)) * 130), 30],
    ["الصور والمصادر", 100 - Math.min(100, (((q.noImage || 0) + (q.noUrl || 0)) / (n * 2)) * 110), 20],
    ["البلاغات", Math.max(0, 100 - ov.totals.openReports * 20), 15],
  ];
  const score = Math.round(parts.reduce((a, [, v, w]) => a + v * w, 0) / 100);
  return { score: ov.totals.phones ? score : 0, parts: parts.map(([l, v]) => [l, Math.round(v)]) };
}
function paintHero(ov) {
  const box = $("ovHero"), h = healthOf(ov), cls = h.score >= 80 ? "good" : h.score >= 55 ? "ok" : "bad";
  box.className = "ov-hero " + cls;
  box.replaceChildren();
  const R = 52, C = 2 * Math.PI * R;
  const svg = svgEl("svg", { viewBox: "0 0 120 120", role: "img", "aria-label": "درجة صحة الموقع " + h.score + " من 100" }, "ov-ring");
  svg.append(svgEl("circle", { cx: 60, cy: 60, r: R }, "trk"), svgEl("circle", { cx: 60, cy: 60, r: R, "stroke-dasharray": C, "stroke-dashoffset": C, transform: "rotate(-90 60 60)" }, "val"));
  const t = svgEl("text", { x: 60, y: 66, "text-anchor": "middle" }, "num"); t.textContent = h.score; svg.appendChild(t);
  requestAnimationFrame(() => svg.querySelector(".val").setAttribute("stroke-dashoffset", C * (1 - h.score / 100)));
  const body = el("div", undefined, "ov-body");
  const worst = h.parts.reduce((m, p) => (p[1] < m[1] ? p : m));
  const head = h.score >= 80 ? "الموقع في حالة ممتازة" : h.score >= 55 ? "الموقع كويس لكن فيه حاجات تتحسّن" : "الموقع محتاج مراجعة دلوقتي";
  body.append(el("small", "صحة الموقع", "ov-eyebrow"), el("h2", head), el("p", worst[1] < 90 ? "أضعف نقطة: " + worst[0] + " (" + worst[1] + "%). ابدأ بيها تكسب أكبر تحسّن." : "كل المحاور فوق 90%. كمّل بتحديث الأسعار باستمرار.", "lead"));
  const bars = el("div", undefined, "ov-bars");
  h.parts.forEach(([l, v]) => {
    const r = el("div", undefined, "ov-bar " + (v >= 80 ? "good" : v >= 55 ? "ok" : "bad")), tr = el("u", undefined, "an-track"), f = el("i");
    f.style.setProperty("--w", Math.max(3, v) + "%"); tr.appendChild(f);
    r.append(el("span", l), tr, el("b", v + "%"));
    bars.appendChild(r);
  });
  box.append(svg, body, bars);
  const acts = $("ovActions");
  acts.replaceChildren();
  const q = Object.fromEntries(ov.quality.map((g) => [g.id, g.count]));
  [["بحث سريع (Ctrl+K)", "eye", "overview", () => openPalette()], ["رفع أسعار جديدة", "upload", "upload"], ["إضافة موبايل", "plus", "phones", () => $("addPhone").click()],
   [q.stale ? q.stale + " سعر قديم يحتاج تحديث" : "كل الأسعار محدّثة", "clock", "phones"],
   [ov.totals.openReports ? ov.totals.openReports + " بلاغ مفتوح" : "فحص سرعة الموقع", "flag", ov.totals.openReports ? "reports" : "storage", ov.totals.openReports ? null : () => setTimeout(loadStorage, 50)]]
    .forEach(([label, ic, tab, fn]) => {
      const b = el("button", " " + label, "ov-act"); b.type = "button"; b.prepend(ico(ic === "upload" ? "up" : ic));
      b.addEventListener("click", () => { showTab(tab); if (fn) fn(); });
      acts.appendChild(b);
    });
}

async function loadOverview() {
  try {
    const [ov, an] = await Promise.all([api("/api/admin/overview"), api("/api/admin/analytics?days=" + anDays)]);
    ovData = ov;
    loadLoc(); paintHero(ov); paintQuality(ov.quality); paintWeek(ov); paintAudit(ov.audit);
    paintAnalytics(an); paintSmart();
  } catch { $("anSub").textContent = "تعذّر تحميل الإحصائيات، جرّب تاني."; }
}
$("anRange").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-d]");
  if (!b) return;
  anDays = Number(b.dataset.d);
  $("anRange").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === b)));
  try { paintAnalytics(await api("/api/admin/analytics?days=" + anDays)); } catch { toast("تعذّر تحميل الإحصائيات", "bad"); }
});

/* ---- فرص ذكية: فجوات الميزانيات + أسعار شاذة + ملخص أسبوعي للنسخ ---- */
const TAB_LABEL = { overview: "نظرة عامة", phones: "الموبايلات", upload: "رفع الأسعار", storage: "المساحة والسرعة", site: "الموقع", reports: "البلاغات", community: "المجتمع", market: "استخبارات السوق", messages: "الرسائل", settings: "الإعدادات" };
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function smartFindings() {
  const gaps = [], odd = [];
  (anData?.budgets || []).slice(0, 8).forEach((r) => {
    const c = allPhones.filter((p) => p.price <= r.budget && p.price >= r.budget * 0.6).length;
    if (c < 3) gaps.push({ budget: r.budget, n: r.n, c });
  });
  const groups = new Map();
  allPhones.forEach((p) => { const k = p.ram + "/" + p.storage; (groups.get(k) || groups.set(k, []).get(k)).push(p); });
  groups.forEach((g, k) => {
    if (g.length < 4) return;
    const m = median(g.map((p) => p.price));
    g.forEach((p) => { const r = p.price / m; if (r > 1.4 || r < 0.65) odd.push({ p, m, r, k }); });
  });
  odd.sort((a, b) => Math.abs(Math.log(b.r)) - Math.abs(Math.log(a.r)));
  return { gaps, odd: odd.slice(0, 6) };
}
function paintSmart() {
  const box = $("smBox");
  if (!box || !ovData || !allPhones.length) return;
  box.replaceChildren();
  const { gaps, odd } = smartFindings();
  const blk = (title, hint, nodes) => { const b = el("div", undefined, "q-block sm-block"); b.append(el("b", title), el("p", hint, "summary")); b.appendChild(nodes); box.appendChild(b); };
  if (gaps.length) {
    const c = el("div", undefined, "chips q-chips");
    gaps.forEach((g) => c.appendChild(el("span", "حتى " + fmt(g.budget) + " جنيه · " + fmt(g.n) + " بحث · عندك " + fmt(g.c) + " موبايل بس", "chip")));
    blk("ميزانيات مطلوبة وعندك فيها موبايلات قليلة", "الزوار بيدوّروا عليها، وضيف فيها موبايلات (من 60% لـ 100% من الميزانية).", c);
  }
  if (odd.length) {
    const c = el("div", undefined, "chips q-chips");
    odd.forEach(({ p, m, r }) => { const b = el("button", p.brand + " " + p.name + " · " + fmt(p.price) + " (" + (r > 1 ? "أغلى " : "أرخص ") + Math.round(Math.abs(r - 1) * 100) + "% من المعتاد " + fmt(Math.round(m)) + ")", "chip"); b.type = "button"; b.addEventListener("click", () => openPhone(p)); c.appendChild(b); });
    blk("أسعار بعيدة عن نظيراتها", "قورنت بموبايلات بنفس الرام والتخزين. راجع إن كان الفرق خطأ كتابة.", c);
  }
  if (!gaps.length && !odd.length) box.appendChild(okBox("مفيش فجوات ولا أسعار شاذة ظاهرة حاليًا."));
}
function weekSummary() {
  const w = ovData?.week, v = anData?.visitors, t = ovData?.totals;
  if (!w || !t) return "";
  const top = anData?.budgets?.[0];
  return ["ملخص الأسبوع:", "• الموبايلات: " + fmt(t.phones) + " من " + fmt(t.brands) + " شركة", "• نزل سعر " + fmt(w.drops) + " وزاد سعر " + fmt(w.rises) + " واتضاف " + fmt(w.added),
    v ? "• الزوار المختلفون: " + fmt(v.uv) + " (" + fmt(v.nv) + " جديد · " + fmt(v.ret) + " راجع)" : "", top ? "• أكتر ميزانية مطلوبة: حتى " + fmt(top.budget) + " جنيه" : "",
    ovData.issues ? "• بيانات محتاجة مراجعة: " + fmt(ovData.issues) : "• كل البيانات سليمة"].filter(Boolean).join("\n");
}
$("smCopy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(weekSummary()); toast("اتنسخ الملخص"); } catch { toast("المتصفح منع النسخ", "bad"); }
});

/* ---- لوحة الأوامر (Ctrl+K): تنقّل وبحث سريع في الموبايلات ---- */
const cp = document.createElement("dialog");
cp.className = "cp small-dlg";
cp.innerHTML = '<input class="cp-in" type="search" autocomplete="off" placeholder="ابحث عن موبايل أو اكتب اسم قسم..." aria-label="لوحة الأوامر"><div class="cp-list" role="listbox"></div><p class="cp-hint">↑↓ للتنقل · Enter للفتح · Esc للإغلاق</p>';
document.body.appendChild(cp);
let cpItems = [], cpI = 0;
function cpRender() {
  const q = cp.querySelector(".cp-in").value.trim().toLowerCase(), list = cp.querySelector(".cp-list");
  const tabs = TABS.filter((t) => !q || (TAB_LABEL[t] || t).includes(q) || t.includes(q)).map((t) => ({ l: TAB_LABEL[t], s: "انتقال لقسم", go: () => showTab(t) }));
  const ph = q ? allPhones.filter((p) => (p.brand + " " + p.name + " " + (p.cpu || "")).toLowerCase().includes(q)).slice(0, 8).map((p) => ({ l: p.brand + " " + p.name, s: fmt(p.price) + " جنيه · تعديل", go: () => { showTab("phones"); openPhone(p); } })) : [];
  cpItems = [...ph, ...tabs]; cpI = Math.min(cpI, Math.max(0, cpItems.length - 1));
  list.replaceChildren(...cpItems.map((it, i) => { const r = el("button", undefined, "cp-row" + (i === cpI ? " on" : "")); r.type = "button"; r.append(el("b", it.l), el("small", it.s)); r.addEventListener("click", () => { cp.close(); it.go(); }); return r; }));
  if (!cpItems.length) list.appendChild(el("p", "مفيش نتائج.", "summary"));
}
cp.querySelector(".cp-in").addEventListener("input", () => { cpI = 0; cpRender(); });
cp.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cpI = (cpI + (e.key === "ArrowDown" ? 1 : -1) + cpItems.length) % Math.max(1, cpItems.length); cpRender(); cp.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }
  else if (e.key === "Enter" && cpItems[cpI]) { e.preventDefault(); cp.close(); cpItems[cpI].go(); }
});
cp.addEventListener("click", (e) => { if (e.target === cp) cp.close(); });
function openPalette() { if ($("app").hidden || cp.open) return; cp.querySelector(".cp-in").value = ""; cpI = 0; cpRender(); cp.showModal(); cp.querySelector(".cp-in").focus(); }
document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); } });

/* ================= تعديل الأسعار بنسبة ================= */
let bkPrev = null;
function bkOpts() { return { percent: $("bkPct").value, round: Number($("bkRound").value), brand: $("bkBrand").value, touchDate: $("bkDate").checked }; }
function bkReset() { bkPrev = null; $("bkApply").disabled = true; $("bkBox").hidden = true; say($("bkMsg"), ""); }
["bkBrand", "bkRound", "bkDate"].forEach((id) => $(id).addEventListener("change", bkReset));
$("bkPct").addEventListener("input", bkReset);

function paintBulkBrands() {
  const sel = $("bkBrand"), cur = sel.value;
  const brands = [...new Set(allPhones.map((p) => p.brand))].sort((a, b) => a.localeCompare(b, "ar"));
  sel.replaceChildren(new Option("كل الشركات", ""));
  brands.forEach((b) => sel.appendChild(new Option(b, b)));
  sel.value = brands.includes(cur) ? cur : "";
}
async function loadBulkLast() {
  try {
    const { last } = await api("/api/admin/bulk-price");
    $("bkUndo").hidden = !last;
    const n = $("bkLast");
    n.hidden = !last;
    if (last) n.textContent = "آخر تعديل جماعي: " + fmtWhen(last.at) + " · " + (last.percent > 0 ? "+" : "") + last.percent + "% على " + (last.brand || "كل الشركات") + " · " + fmt(last.count) + " موبايل.";
  } catch { /* مش حرج */ }
}
$("bkPreview").addEventListener("click", async () => {
  bkReset();
  $("bkPreview").disabled = true;
  try {
    const r = await api("/api/admin/bulk-price", jsonOpts("POST", { ...bkOpts(), dry: true }));
    bkPrev = r;
    const body = $("bkBody");
    body.replaceChildren();
    r.sample.forEach((x) => {
      const tr = el("tr");
      tr.append(el("td", x.brand + " · " + x.name), el("td", fmt(x.old)), el("td", fmt(x.next)));
      body.appendChild(tr);
    });
    $("bkBox").hidden = !r.sample.length;
    if (!r.changed) { say($("bkMsg"), "مفيش موبايل هيتغيّر سعره بالإعدادات دي (جرّب نسبة أكبر أو تقريب أقل).", "bad"); return; }
    const diff = r.sumNew - r.sumOld;
    say($("bkMsg"), "هيتغيّر سعر " + fmt(r.changed) + " موبايل من " + fmt(r.matched) + (r.skipped ? " (" + fmt(r.skipped) + " اتخطّوا: التغيير بيصغر عن التقريب أو السعر هيخرج عن الحدود)" : "") + ". مجموع الأسعار: " + (diff > 0 ? "+" : "") + fmt(diff) + " جنيه. الجدول بيعرض أول " + fmt(r.sample.length) + ".", "ok");
    $("bkApply").disabled = false;
  } catch (e) { say($("bkMsg"), e.message, "bad"); }
  finally { $("bkPreview").disabled = false; }
});
$("bkApply").addEventListener("click", async () => {
  if (!bkPrev || !bkPrev.changed) return;
  const r = bkPrev;
  if (!(await ask("تطبيق التعديل على الموقع؟", "هيتغيّر سعر " + fmt(r.changed) + " موبايل بنسبة " + (r.percent > 0 ? "+" : "") + r.percent + "%، والزوار هيشوفوا الأسعار الجديدة خلال دقيقة. تقدر تتراجع بعدها.", "تطبيق"))) return;
  $("bkApply").disabled = true;
  try {
    const res = await api("/api/admin/bulk-price", jsonOpts("POST", { ...bkOpts(), dry: false }));
    toast("اتغيّر سعر " + fmt(res.applied) + " موبايل");
    bkReset(); $("bkPct").value = "";
    loadPhones(); loadBulkLast();
  } catch (e) { say($("bkMsg"), e.message, "bad"); $("bkApply").disabled = false; }
});
$("bkUndo").addEventListener("click", async () => {
  if (!(await ask("التراجع عن آخر تعديل جماعي؟", "هنرجّع الأسعار زي ما كانت قبل التعديل، لكن بس للموبايلات اللي سعرها لسه زي ما اتغيّر (اللي عدّلته بعدها بإيدك مش هيتأثر).", "تراجع"))) return;
  try {
    const r = await api("/api/admin/bulk-price/undo", { method: "POST" });
    toast("رجّعنا سعر " + fmt(r.restored) + " موبايل" + (r.skipped ? " (" + fmt(r.skipped) + " اتعدّلوا بعدها فسبناهم)" : ""));
    bkReset(); loadPhones(); loadBulkLast();
  } catch (e) { toast(e.message, "bad"); }
});

/* ================= اختيار صاحب الموقع ================= */
let ftCur = "";
function paintFtCount() { $("ftNoteC").textContent = [...$("ftNote").value].length + " / 140"; }
$("ftNote").addEventListener("input", paintFtCount);
function paintFeaturedOptions() {
  const sel = $("ftPhone"), cur = sel.value || ftCur;
  sel.replaceChildren(new Option("— من غير اختيار —", ""));
  const byBrand = new Map();
  allPhones.forEach((p) => { if (!byBrand.has(p.brand)) byBrand.set(p.brand, []); byBrand.get(p.brand).push(p); });
  [...byBrand.keys()].sort((a, b) => a.localeCompare(b, "ar")).forEach((b) => {
    const g = document.createElement("optgroup");
    g.label = b;
    byBrand.get(b).forEach((p) => g.appendChild(new Option(p.name + " · " + fmt(p.ram) + "/" + fmt(p.storage) + "GB · " + fmt(p.price) + " جنيه", p.id)));
    sel.appendChild(g);
  });
  sel.value = [...sel.options].some((o) => o.value === cur) ? cur : "";
}
async function loadFeatured() {
  try {
    const f = await api("/api/admin/featured");
    ftCur = f.phone ? f.phone.id : "";
    $("ftNote").value = f.note || "";
    paintFeaturedOptions(); paintFtCount();
  } catch { /* مش حرج */ }
}
async function saveFeatured(clear) {
  say($("ftMsg"), "");
  try {
    const r = await api("/api/admin/featured", jsonOpts("PUT", { id: clear ? "" : $("ftPhone").value, note: clear ? "" : $("ftNote").value }));
    ftCur = r.phone ? r.phone.id : "";
    if (clear) { $("ftNote").value = ""; $("ftPhone").value = ""; paintFtCount(); }
    say($("ftMsg"), r.phone ? "اتحفظ. بيظهر فوق النتائج في الصفحة الرئيسية خلال دقيقة تقريبًا." : "اتشال الاختيار.", "ok");
  } catch (e) { say($("ftMsg"), e.message, "bad"); }
}
$("ftSave").addEventListener("click", () => { if (!$("ftPhone").value) { say($("ftMsg"), "اختار موبايل الأول (أو اضغط «إزالة الاختيار»).", "bad"); return; } saveFeatured(false); });
$("ftClear").addEventListener("click", () => saveFeatured(true));
