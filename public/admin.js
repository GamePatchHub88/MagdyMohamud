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

async function loadPhones() {
  try {
    const { phones, last } = await api("/api/admin/phones");
    $("count").textContent = fmt(phones.length) + " موبايل" + (last?.at ? " · آخر رفع: " + new Date(last.at).toLocaleString("ar-EG") : "");
    const body = $("rows");
    body.replaceChildren();
    phones.forEach((p) => {
      const tr = el("tr");
      [p.brand, p.name].forEach((t) => tr.appendChild(el("td", t)));
      tr.appendChild(el("td", fmt(p.price), "num"));
      tr.appendChild(el("td", `${fmt(p.ram)} / ${fmt(p.storage)}`, "num"));
      tr.appendChild(el("td", p.g5 ? "نعم" : "—"));
      tr.appendChild(el("td", p.priceDate || "—", "num"));
      const td = el("td");
      const del = el("button", "حذف", "btn danger small");
      del.type = "button";
      del.addEventListener("click", async () => {
        if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "تأكيد الحذف؟"; return; }
        try { await api("/api/admin/phones/" + encodeURIComponent(p.id), { method: "DELETE" }); loadPhones(); }
        catch (e) { say($("upMsg"), e.message, "bad"); }
      });
      td.appendChild(del); tr.appendChild(td); body.appendChild(tr);
    });
  } catch { /* لو الجلسة انتهت، api() بيعرض شاشة الدخول */ }
}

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
