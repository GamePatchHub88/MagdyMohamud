"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("en-US");
const H = { "X-Requested-With": "admin" };

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function say(node, text, kind) {
  node.hidden = !text;
  node.textContent = text || "";
  node.className = "msg " + (kind || "");
}

async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== "/api/admin/login") showLogin();
  if (!res.ok) { const e = new Error(data.error || "حصل خطأ"); e.data = data; throw e; }
  return data;
}

function showLogin() {
  $("app").hidden = true; $("topBtns").hidden = true; $("loginBox").hidden = false;
}
function showApp() {
  $("loginBox").hidden = true; $("app").hidden = false; $("topBtns").hidden = false;
  loadOwner();
  loadPhones();
}

$("login").addEventListener("click", async () => {
  try {
    await api("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("pw").value }) });
    $("pw").value = ""; say($("loginErr"), ""); showApp();
  } catch (e) { say($("loginErr"), e.message, "bad"); }
});
$("pw").addEventListener("keydown", (e) => { if (e.key === "Enter") $("login").click(); });
$("logout").addEventListener("click", async () => { await api("/api/admin/logout", { method: "POST" }).catch(() => {}); showLogin(); });

/* صاحب الموقع: الاسم والصورة */
let ownerHasPhoto = false;
function paintAvatar(name, src) {
  $("avatarInit").textContent = [...name][0] || "م";
  const img = $("avatarImg");
  img.hidden = !src;
  if (src) { img.src = src; img.alt = name; } else img.removeAttribute("src");
}
async function loadOwner() {
  try {
    const o = await api("/api/admin/owner");
    ownerHasPhoto = o.hasPhoto;
    $("ownerName").value = o.name; $("ownerBio").value = o.bio || "";
    $("delPhoto").hidden = !o.hasPhoto;
    paintAvatar(o.name, o.hasPhoto ? "/api/owner-photo?v=" + o.photoV : "");
    paintHero(o);
  } catch { /* api() بيعرض شاشة الدخول عند الحاجة */ }
}
$("saveOwner").addEventListener("click", async () => {
  try {
    const r = await api("/api/admin/owner", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: $("ownerName").value, bio: $("ownerBio").value }) });
    say($("ownerMsg"), "تم الحفظ: " + r.name, "ok");
    loadOwner();
  } catch (e) { say($("ownerMsg"), e.message, "bad"); }
});

/* صورة الهاتف في الهيرو */
function paintHero(o) {
  const src = o.hero === "file" ? "/api/hero-image?v=" + o.heroV : o.hero === "url" ? o.heroUrl : "";
  const img = $("heroPrevImg");
  img.hidden = !src; $("heroPrevTxt").hidden = !!src;
  if (src) img.src = src; else img.removeAttribute("src");
  $("delHero").hidden = !o.hero;
  if (o.hero === "url") $("heroUrl").value = o.heroUrl;
}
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
    const blob = await shrink(f);
    const fd = new FormData();
    fd.append("image", blob, "hero.jpg");
    await api("/api/admin/hero-image", { method: "POST", body: fd });
    $("heroFile").value = ""; $("heroUrl").value = "";
    say($("heroMsg"), "تم رفع الصورة. هتظهر في الهيرو خلال نصف دقيقة تقريبًا.", "ok");
    loadOwner();
  } catch (e) { say($("heroMsg"), e.message, "bad"); $("saveHeroFile").disabled = false; }
});
$("saveHeroUrl").addEventListener("click", async () => {
  try {
    await api("/api/admin/hero-image", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: $("heroUrl").value }) });
    say($("heroMsg"), "تم حفظ الرابط. لو الصورة ما ظهرتش في الهيرو تأكد إن الرابط مباشر لصورة.", "ok");
    loadOwner();
  } catch (e) { say($("heroMsg"), e.message, "bad"); }
});
$("delHero").addEventListener("click", async () => {
  const b = $("delHero");
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "تأكيد؟"; return; }
  b.dataset.sure = ""; b.textContent = "الرجوع للافتراضية";
  try { await api("/api/admin/hero-image", { method: "DELETE" }); $("heroUrl").value = ""; say($("heroMsg"), "رجعت الصورة الافتراضية.", "ok"); loadOwner(); }
  catch (e) { say($("heroMsg"), e.message, "bad"); }
});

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
    const blob = await shrink(f);
    const fd = new FormData();
    fd.append("photo", blob, "owner.jpg");
    await api("/api/admin/owner-photo", { method: "POST", body: fd });
    $("photo").value = "";
    say($("ownerMsg"), "تم رفع الصورة. هتظهر في الموقع خلال نصف دقيقة تقريبًا.", "ok");
    loadOwner();
  } catch (e) { say($("ownerMsg"), e.message, "bad"); $("savePhoto").disabled = false; }
});
$("delPhoto").addEventListener("click", async () => {
  const b = $("delPhoto");
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "تأكيد الحذف؟"; return; }
  b.dataset.sure = ""; b.textContent = "حذف الصورة";
  try { await api("/api/admin/owner-photo", { method: "DELETE" }); say($("ownerMsg"), "تم حذف الصورة.", "ok"); loadOwner(); }
  catch (e) { say($("ownerMsg"), e.message, "bad"); }
});

/* قائمة الموبايلات: بحث + تعديل + حذف */
let allPhones = [], lastUpload = null, editingId = null;
const todayStr = () => new Date().toISOString().slice(0, 10);

function renderPhones() {
  const q = $("q").value.trim().toLowerCase();
  const list = q ? allPhones.filter((p) => `${p.brand} ${p.name} ${p.cpu || ""}`.toLowerCase().includes(q)) : allPhones;
  $("count").textContent = (q ? fmt(list.length) + " من " : "") + fmt(allPhones.length) + " موبايل" + (lastUpload?.at ? " · آخر رفع: " + new Date(lastUpload.at).toLocaleString("ar-EG") : "");
  const body = $("rows");
  body.replaceChildren();
  list.forEach((p) => {
    const tr = el("tr");
    if (p.id === editingId) tr.className = "is-editing";
    [p.brand, p.name].forEach((t) => tr.appendChild(el("td", t)));
    tr.appendChild(el("td", fmt(p.price), "num"));
    tr.appendChild(el("td", `${fmt(p.ram)} / ${fmt(p.storage)}`, "num"));
    tr.appendChild(el("td", p.cpu || "—"));
    tr.appendChild(el("td", Number.isFinite(p.camera) ? fmt(p.camera) + " MP" : "—", "num"));
    tr.appendChild(el("td", p.g5 ? "نعم" : "—"));
    tr.appendChild(el("td", p.priceDate || "—", "num"));
    const td = el("td", undefined, "row-actions");
    const edit = el("button", "تعديل", "btn ghost small");
    edit.type = "button";
    edit.addEventListener("click", () => openEdit(p));
    const del = el("button", "حذف", "btn danger small");
    del.type = "button";
    del.addEventListener("click", async () => {
      if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "تأكيد الحذف؟"; return; }
      try {
        await api("/api/admin/phones/" + encodeURIComponent(p.id), { method: "DELETE" });
        if (editingId === p.id) closeEdit();
        loadPhones();
      } catch (e) { say($("upMsg"), e.message, "bad"); }
    });
    td.append(edit, del); tr.appendChild(td); body.appendChild(tr);
  });
}

async function loadPhones() {
  try {
    const { phones, last } = await api("/api/admin/phones");
    allPhones = phones; lastUpload = last;
    renderPhones();
  } catch { /* لو الجلسة انتهت، api() بيعرض شاشة الدخول */ }
}
$("q").addEventListener("input", renderPhones);

const F = { brand: "fBrand", name: "fName", price: "fPrice", ram: "fRam", storage: "fStorage", cpu: "fCpu", camera: "fCamera", priceDate: "fDate", url: "fUrl", image: "fImage" };
function paintEditImg() {
  const v = $("fImage").value.trim(), img = $("fImgPrev");
  const ok = /^https:\/\/\S+$/i.test(v);
  img.hidden = !ok;
  if (ok) img.src = v; else img.removeAttribute("src");
}
function openEdit(p) {
  editingId = p.id;
  Object.entries(F).forEach(([k, id]) => { $(id).value = p[k] ?? ""; });
  $("fG5").checked = !!p.g5; $("fCn").checked = !!p.cn;
  $("editTitle").textContent = p.brand + " · " + p.name;
  say($("editMsg"), "");
  paintEditImg();
  $("editBox").hidden = false;
  $("editBox").scrollIntoView({ behavior: "smooth", block: "start" });
  $("fPrice").focus({ preventScroll: true });
  renderPhones();
}
function closeEdit() { editingId = null; $("editBox").hidden = true; renderPhones(); }
$("editCancel").addEventListener("click", closeEdit);
$("fImage").addEventListener("input", paintEditImg);
// تغيير السعر يحدّث تاريخ السعر لليوم (ممكن تعدّله بعدها)
$("fPrice").addEventListener("input", () => { $("fDate").value = todayStr(); });
$("editSave").addEventListener("click", async () => {
  if (!editingId) return;
  const body = { g5: $("fG5").checked, cn: $("fCn").checked };
  Object.entries(F).forEach(([k, id]) => { body[k] = $(id).value; });
  $("editSave").disabled = true;
  try {
    const r = await api("/api/admin/phones/" + encodeURIComponent(editingId), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const i = allPhones.findIndex((x) => x.id === editingId);
    if (i >= 0) allPhones[i] = r.phone;
    $("editTitle").textContent = r.phone.brand + " · " + r.phone.name;
    say($("editMsg"), "تم الحفظ. التغيير هيظهر للزوار خلال دقيقة تقريبًا.", "ok");
    renderPhones();
  } catch (e) { say($("editMsg"), e.message, "bad"); }
  finally { $("editSave").disabled = false; }
});

/* رفع الملف: فحص أولًا ثم نشر */
let checked = false;
const mode = () => document.querySelector('input[name="mode"]:checked').value;
function resetCheck() { checked = false; $("publish").disabled = true; $("stats").hidden = true; $("rejBox").hidden = true; say($("upMsg"), ""); }
$("file").addEventListener("change", () => { resetCheck(); $("check").disabled = !$("file").files[0]; });
document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener("change", resetCheck));

function showSummary(r) {
  const dl = $("stats");
  dl.replaceChildren();
  [["صفوف سليمة", r.total], ["جديد", r.added], ["اتحدّث", r.updated], ["هيتشال", r.removed], ["مرفوض", r.rejectedCount]].forEach(([k, v]) => {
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

async function send(dry) {
  const f = $("file").files[0];
  const fd = new FormData();
  fd.append("mode", mode());
  fd.append("dry", dry ? "1" : "0");
  fd.append("file", f);
  return api("/api/admin/upload", { method: "POST", body: fd });
}

$("check").addEventListener("click", async () => {
  $("check").disabled = true;
  try {
    const r = await send(true);
    showSummary(r);
    checked = true;
    $("publish").disabled = false;
    say($("upMsg"), "الملف سليم. راجع الأرقام وبعدين اضغط \"نشر على الموقع\".", "ok");
  } catch (e) {
    if (e.data?.rejected) showSummary({ total: 0, added: 0, updated: 0, removed: 0, rejectedCount: e.data.rejected.length, rejected: e.data.rejected });
    say($("upMsg"), e.message, "bad");
  } finally { $("check").disabled = !$("file").files[0]; }
});

$("publish").addEventListener("click", async () => {
  if (!checked) return;
  $("publish").disabled = true; $("check").disabled = true;
  try {
    const r = await send(false);
    showSummary(r);
    say($("upMsg"), `تم النشر: ${fmt(r.added)} جديد، ${fmt(r.updated)} اتحدّث، ${fmt(r.removed)} اتشال.`, "ok");
    $("file").value = ""; checked = false;
    loadPhones();
  } catch (e) {
    say($("upMsg"), e.message, "bad"); $("publish").disabled = false;
  } finally { $("check").disabled = !$("file").files[0]; }
});

api("/api/admin/me").then(showApp).catch(showLogin);
