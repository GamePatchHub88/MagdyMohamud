"use strict";
// تسميات مجتمع التجارب (جوانب التقييم، العيوب، أسباب البلاغ): مصدر واحد بيستخدمه السيرفر (lib/community.js)
// وكل الواجهات (صفحة الموبايل، المستشار، لوحة المدير) عشان ما نكرّرش القوايم.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CM_LABELS = factory();
})(typeof self !== "undefined" ? self : this, function () {
  return {
    ASPECTS: { battery: "البطارية", camera: "الكاميرا", performance: "الأداء", gaming: "الألعاب", screen: "الشاشة", build: "جودة التصنيع" },
    ISSUES: {
      heating: "سخونة", battery_drain: "البطارية بتخلص بسرعة", slow_charging: "الشحن بطيء", camera_weak: "الكاميرا أضعف من المتوقع",
      screen_issue: "مشكلة في الشاشة", lag: "بطء أو هنج", network: "ضعف الشبكة أو الإشارة", software: "مشاكل في النظام أو التحديثات",
      speaker: "مشكلة في الصوت أو المايك", build_quality: "جودة التصنيع", storage_ram: "المساحة أو الرام قليلة", other: "عيب تاني",
    },
    REPORT_REASONS: { spam: "إعلان أو سبام", offensive: "إساءة أو ألفاظ مسيئة", fake: "تجربة مزيفة أو مش حقيقية", privacy: "بيانات شخصية", offtopic: "مش متعلق بالموبايل", other: "سبب تاني" },
  };
});
