"use strict";
// شارة «تقييم المستخدمين» على كروت الموبايلات في الصفحة الرئيسية (خفيفة: طلب واحد مخزّن، ومن غير أي حاجة لو مفيش تجارب).
window.CommunityBadge = (function () {
  let map = {};
  fetch("/api/community/summaries").then((r) => (r.ok ? r.json() : {})).then((d) => { map = d && typeof d === "object" ? d : {}; document.dispatchEvent(new Event("community-ready")); }).catch(() => {});
  const stars = (v) => "★".repeat(Math.round(v)) + "☆".repeat(5 - Math.round(v));
  return {
    // بيرجّع عنصر الشارة (أو null لو مفيش تجارب للموبايل ده)
    el(x, key) {
      const s = map[key];
      if (!s || !s.n) return null;
      const a = document.createElement("a");
      a.className = "cm-badge-card";
      a.href = (x.slug ? "/phone/" + x.slug : "#") + "#community";
      a.textContent = `${stars(s.avg)} ${s.avg} · ${s.n.toLocaleString("en-US")} تجربة`;
      a.title = "تجارب المستخدمين";
      return a;
    },
    ready: () => Object.keys(map).length > 0,
  };
})();
