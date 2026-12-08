"use strict";
// صفحة الصيانة: عدّاد تنازلي لموعد العودة، وتحقق كل نص دقيقة، ولما الموقع يرجع بتفتحه لوحدها.
(function () {
  const wrap = document.getElementById("mtWrap");
  if (!wrap) return;
  const preview = wrap.dataset.preview === "1";
  const ret = wrap.dataset.return ? new Date(wrap.dataset.return) : null;
  const hasRet = !!ret && !Number.isNaN(ret.getTime());
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");

  if (hasRet) {
    $("mtCount").hidden = false;
    $("mtWhen").hidden = false;
    $("mtWhen").textContent = "موعد العودة المتوقع: " + ret.toLocaleString("ar-EG", { dateStyle: "full", timeStyle: "short" });
    const tick = () => {
      const s = Math.max(0, Math.floor((ret.getTime() - Date.now()) / 1000));
      $("mtD").textContent = pad(Math.floor(s / 86400));
      $("mtH").textContent = pad(Math.floor((s % 86400) / 3600));
      $("mtM").textContent = pad(Math.floor((s % 3600) / 60));
      $("mtS").textContent = pad(s % 60);
      if (s === 0 && !preview) $("mtNote").textContent = "الموعد وصل، بنتأكد إن الموقع رجع…";
    };
    tick();
    setInterval(tick, 1000);
  }
  if (preview) return;

  async function check(manual) {
    const btn = $("mtRetry");
    if (manual && btn) btn.disabled = true;
    try {
      const r = await fetch("/api/maintenance", { cache: "no-store" });
      const d = await r.json();
      if (r.ok && d && d.on === false) { location.replace("/?back=" + Date.now()); return; }
      if (manual) $("mtNote").textContent = "الموقع لسه متوقف. هنحاول تاني بعد شوية.";
    } catch {
      if (manual) $("mtNote").textContent = "تعذّر الاتصال. تأكد من الإنترنت وجرّب تاني.";
    } finally { if (manual && btn) btn.disabled = false; }
  }
  setInterval(() => { if (!document.hidden) check(false); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(false); });
  const retry = $("mtRetry");
  if (retry) retry.addEventListener("click", () => check(true));
})();
