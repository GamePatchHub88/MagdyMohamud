"use strict";
// ألوان لوحة المدير: بتتطبّق بدري (قبل الرسم) من الـ<head>، واختيار اللون بيتحفظ في المتصفح. بتأثر على اللوحة بس مش على الموقع.
(function () {
  var KEY = "adm-pal", PALS = [["red", "أحمر بسعرك"], ["violet", "بنفسجي"], ["ocean", "أزرق محيطي"], ["emerald", "أخضر زمردي"]];
  var root = document.documentElement;
  function get() { try { var v = localStorage.getItem(KEY); return PALS.some(function (p) { return p[0] === v; }) ? v : "red"; } catch (e) { return "red"; } }
  function apply(p) { if (p === "red") root.removeAttribute("data-pal"); else root.setAttribute("data-pal", p); }
  apply(get());

  document.addEventListener("DOMContentLoaded", function () {
    var panel = document.getElementById("p-settings");
    if (!panel) return;
    var card = document.createElement("div");
    card.className = "a-card";
    var head = document.createElement("div"); head.className = "a-head";
    var box = document.createElement("div");
    var h = document.createElement("h2"); h.textContent = "مظهر اللوحة";
    var s = document.createElement("span"); s.className = "summary"; s.textContent = "اختار لون التمييز اللي يريّحك. بيتحفظ على الجهاز ده بس.";
    box.append(h, s); head.appendChild(box);
    var row = document.createElement("div"); row.className = "pal-row"; row.setAttribute("role", "radiogroup"); row.setAttribute("aria-label", "لون اللوحة");
    var cur = get();
    PALS.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "pal-sw " + p[0]; b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(p[0] === cur));
      var dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
      var t = document.createElement("span"); t.textContent = p[1];
      b.append(dot, t);
      b.addEventListener("click", function () {
        apply(p[0]);
        try { localStorage.setItem(KEY, p[0]); } catch (e) { /* التخزين مش متاح */ }
        row.querySelectorAll(".pal-sw").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      });
      row.appendChild(b);
    });
    card.append(head, row);
    panel.insertBefore(card, panel.firstChild);
  });
})();
