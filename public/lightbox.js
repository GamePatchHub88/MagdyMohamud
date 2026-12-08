"use strict";
// عارض الصور ملء الشاشة. بيتحمّل في الموقع ولوحة المدير بنفس الملف.
//   Lightbox.open(items, index)          يفتح العارض على صورة من قائمة
//   Lightbox.bind(node, () => ({ items, index }), label)   يخلّي أي عنصر يفتح العارض بالضغط عليه
// items: [{ src, alt, title, sub }]
// - تكبير بالضغط على الصورة أو بعجلة الماوس أو بإصبعين، وسحب الصورة وهي مكبّرة
// - تنقّل بين الصور بالأسهم أو بالسحب يمين/يسار، وسحب لتحت للإغلاق، وزر Esc
// - زر الشاشة الكاملة الحقيقية (لو المتصفح بيدعمها)
// بيستخدم عنصر <dialog> عشان يفتح فوق أي نافذة تانية مفتوحة (زي نافذة تعديل الموبايل في لوحة المدير).
(function () {
  var MAX_ZOOM = 4, TAP_ZOOM = 2.5;
  var dlg, stage, img, spin, msg, countEl, titleEl, subEl, prevBtn, nextBtn, fsBtn, built = false;
  var items = [], idx = 0, zoom = 1, tx = 0, ty = 0;
  var pointers = new Map(), gesture = null;
  var rfs = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
  var canFs = !!(rfs && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  var iso = function (t) { return "\u2066" + t + "\u2069"; };

  function mk(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function iconBtn(cls, label, path) {
    var b = mk("button", "lb-btn " + cls);
    b.type = "button"; b.title = label; b.setAttribute("aria-label", label);
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>";
    return b;
  }
  var ICON_FS = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  var ICON_FS_OFF = '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';

  function build() {
    if (built) return;
    built = true;
    dlg = mk("dialog", "lb");
    dlg.setAttribute("aria-label", "عرض الصورة ملء الشاشة");
    stage = mk("div", "lb-stage");
    img = mk("img", "lb-img");
    img.alt = ""; img.draggable = false; img.decoding = "async"; img.referrerPolicy = "no-referrer";
    spin = mk("i", "lb-spin"); spin.setAttribute("aria-hidden", "true");
    msg = mk("p", "lb-msg"); msg.textContent = "تعذّر تحميل الصورة"; msg.hidden = true;
    stage.append(img, spin, msg);

    var top = mk("div", "lb-top");
    var closeBtn = iconBtn("lb-close", "إغلاق", '<path d="M6 6l12 12M18 6L6 18"/>');
    countEl = mk("span", "lb-count");
    fsBtn = iconBtn("lb-fs", "الشاشة الكاملة", ICON_FS);
    fsBtn.hidden = !canFs;
    top.append(closeBtn, countEl, fsBtn);

    prevBtn = iconBtn("lb-nav lb-prev", "الصورة السابقة", '<path d="M9 6l6 6-6 6"/>');
    nextBtn = iconBtn("lb-nav lb-next", "الصورة التالية", '<path d="M15 6l-6 6 6 6"/>');

    var cap = mk("div", "lb-cap");
    titleEl = mk("b"); subEl = mk("span");
    cap.append(titleEl, subEl);

    dlg.append(stage, top, prevBtn, nextBtn, cap);
    document.body.appendChild(dlg);

    closeBtn.addEventListener("click", close);
    fsBtn.addEventListener("click", toggleFs);
    prevBtn.addEventListener("click", function () { go(-1); });
    nextBtn.addEventListener("click", function () { go(1); });
    dlg.addEventListener("close", onClosed);
    dlg.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", paintFs);
    document.addEventListener("webkitfullscreenchange", paintFs);

    img.addEventListener("load", function () { spin.hidden = true; msg.hidden = true; img.classList.add("ready"); clampPan(); apply(false); });
    img.addEventListener("error", function () {
      var it = items[idx];
      if (it && it.fallback && img.src !== it.fallback) { img.src = it.fallback; return; }
      spin.hidden = true; msg.hidden = false;
    });

    stage.addEventListener("pointerdown", onDown);
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
    stage.addEventListener("wheel", onWheel, { passive: false });
  }

  /* ---------- المقاسات والتحويل ---------- */
  // حجم الصورة الظاهر فعلًا (object-fit: contain) قبل التكبير
  function fitSize() {
    var sw = stage.clientWidth, sh = stage.clientHeight;
    var nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return { w: sw, h: sh };
    var k = Math.min(sw / nw, sh / nh);
    return { w: nw * k, h: nh * k };
  }
  function clampPan() {
    var f = fitSize();
    var mx = Math.max(0, (f.w * zoom - stage.clientWidth) / 2);
    var my = Math.max(0, (f.h * zoom - stage.clientHeight) / 2);
    tx = Math.min(mx, Math.max(-mx, tx));
    ty = Math.min(my, Math.max(-my, ty));
  }
  function apply(animate) {
    img.classList.toggle("anim", !!animate);
    img.style.transform = "translate3d(" + tx + "px," + ty + "px,0) scale(" + zoom + ")";
    dlg.classList.toggle("zoomed", zoom > 1.01);
    dlg.classList.toggle("can-zoom", zoom <= 1.01);
  }
  // تغيير التكبير مع تثبيت النقطة اللي تحت الإصبع/الماوس (px,py نسبةً لمركز الشاشة)
  function zoomTo(z, px, py, animate) {
    z = Math.min(MAX_ZOOM, Math.max(1, z));
    var r = z / zoom;
    tx = px - r * (px - tx);
    ty = py - r * (py - ty);
    zoom = z;
    if (zoom === 1) { tx = 0; ty = 0; }
    clampPan(); apply(animate);
  }
  function rel(e) {
    var r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  }
  function insideImage(p) {
    var f = fitSize();
    return Math.abs(p.x - tx) <= (f.w * zoom) / 2 && Math.abs(p.y - ty) <= (f.h * zoom) / 2;
  }

  /* ---------- اللمس والماوس ---------- */
  function onDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var a = Array.from(pointers.values());
      gesture = { kind: "pinch", d0: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, z0: zoom };
    } else if (pointers.size === 1) {
      gesture = { kind: "drag", x0: e.clientX, y0: e.clientY, tx0: tx, ty0: ty, t0: Date.now(), dx: 0, dy: 0, moved: false, p: rel(e) };
    }
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === "pinch" && pointers.size >= 2) {
      var a = Array.from(pointers.values());
      var d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      var r = stage.getBoundingClientRect();
      var cx = (a[0].x + a[1].x) / 2 - r.left - r.width / 2, cy = (a[0].y + a[1].y) / 2 - r.top - r.height / 2;
      zoomTo(gesture.z0 * d / gesture.d0, cx, cy, false);
      return;
    }
    if (gesture.kind !== "drag") return;
    gesture.dx = e.clientX - gesture.x0; gesture.dy = e.clientY - gesture.y0;
    if (Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6) gesture.moved = true;
    if (!gesture.moved) return;
    if (zoom > 1.01) {
      tx = gesture.tx0 + gesture.dx; ty = gesture.ty0 + gesture.dy;
      clampPan(); apply(false);
    } else {
      // السحب وهي مش مكبّرة: الصورة بتتحرك مع الإصبع (يمين/يسار للتنقّل، لتحت للإغلاق)
      img.classList.remove("anim");
      img.style.transform = "translate3d(" + gesture.dx + "px," + Math.max(0, gesture.dy) + "px,0) scale(" + (1 - Math.min(0.15, Math.max(0, gesture.dy) / 1500)) + ")";
    }
  }
  function onUp(e) {
    var g = gesture;
    pointers.delete(e.pointerId);
    if (!g) return;
    if (g.kind === "pinch") { if (pointers.size < 2) gesture = null; return; }
    gesture = null;
    if (!g.moved && Date.now() - g.t0 < 400) {
      // ضغطة: على الصورة بتكبّر/تصغّر، وبرّاها بتقفل
      if (!insideImage(g.p) && zoom <= 1.01) { close(); return; }
      if (zoom > 1.01) zoomTo(1, 0, 0, true); else zoomTo(TAP_ZOOM, g.p.x, g.p.y, true);
      return;
    }
    if (zoom > 1.01) return;
    if (g.dy > 110 && Math.abs(g.dy) > Math.abs(g.dx)) { close(); return; }
    // الصفحة عربي: السحب لليسار = التالي، لليمين = السابق
    if (Math.abs(g.dx) > 70 && Math.abs(g.dx) > Math.abs(g.dy) && items.length > 1) { go(g.dx < 0 ? 1 : -1); return; }
    apply(true);
  }
  function onWheel(e) {
    e.preventDefault();
    var p = rel(e);
    zoomTo(zoom * Math.exp(-e.deltaY * 0.0022), p.x, p.y, false);
  }
  function onKey(e) {
    if (e.key === "ArrowLeft") { go(1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { go(-1); e.preventDefault(); }
    else if (e.key === "+" || e.key === "=") { zoomTo(zoom * 1.4, 0, 0, true); e.preventDefault(); }
    else if (e.key === "-") { zoomTo(zoom / 1.4, 0, 0, true); e.preventDefault(); }
    else if (e.key === "0") { zoomTo(1, 0, 0, true); }
    else if ((e.key === "f" || e.key === "F") && canFs) { toggleFs(); }
  }

  /* ---------- الشاشة الكاملة ---------- */
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function toggleFs() {
    try {
      if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { var p = rfs.call(document.documentElement); if (p && p.catch) p.catch(function () {}); }
    } catch (e) { /* مش مدعومة */ }
  }
  function paintFs() {
    if (!fsBtn) return;
    var on = !!fsEl();
    fsBtn.querySelector("svg").innerHTML = on ? ICON_FS_OFF : ICON_FS;
    fsBtn.title = on ? "الخروج من الشاشة الكاملة" : "الشاشة الكاملة";
    fsBtn.setAttribute("aria-label", fsBtn.title);
  }

  /* ---------- فتح وإغلاق وتنقّل ---------- */
  function show(i, animate) {
    var n = items.length;
    idx = ((i % n) + n) % n;
    var it = items[idx];
    zoom = 1; tx = 0; ty = 0;
    img.classList.remove("ready");
    apply(false);
    spin.hidden = false; msg.hidden = true;
    img.alt = it.alt || it.title || "";
    img.src = it.src;
    countEl.textContent = n > 1 ? iso((idx + 1) + " / " + n) : "";
    titleEl.textContent = it.title || ""; titleEl.hidden = !it.title;
    subEl.textContent = it.sub || ""; subEl.hidden = !it.sub;
    prevBtn.hidden = nextBtn.hidden = n < 2;
    [idx - 1, idx + 1].forEach(function (j) {
      var o = items[((j % n) + n) % n];
      if (n > 1 && o && o !== it) { var pre = new Image(); pre.referrerPolicy = "no-referrer"; pre.src = o.src; }
    });
  }
  function go(d) { if (items.length > 1) show(idx + d, true); }

  function open(list, index) {
    list = (list || []).filter(function (x) { return x && x.src; });
    if (!list.length) return;
    build();
    items = list;
    document.documentElement.classList.add("lb-lock");
    if (typeof dlg.showModal === "function") { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    pointers.clear(); gesture = null;
    show(index || 0);
    paintFs();
    dlg.querySelector(".lb-close").focus({ preventScroll: true });
  }
  function close() {
    if (!built) return;
    if (typeof dlg.close === "function" && dlg.open) dlg.close(); else { dlg.removeAttribute("open"); onClosed(); }
  }
  function onClosed() {
    document.documentElement.classList.remove("lb-lock");
    if (fsEl()) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* تجاهل */ } }
    img.removeAttribute("src");
    items = [];
  }

  function bind(node, get, label) {
    if (!node || node._lb) return;
    node._lb = true;
    node.classList.add("zoomable");
    if (!/^(button|a|input)$/i.test(node.tagName)) { node.tabIndex = 0; node.setAttribute("role", "button"); }
    node.setAttribute("aria-label", label || "عرض الصورة ملء الشاشة");
    var run = function (e) {
      var r = get();
      if (!r || !r.items || !r.items.length) return;
      e.preventDefault(); e.stopPropagation();
      open(r.items, r.index || 0);
    };
    node.addEventListener("click", run);
    node.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") run(e); });
  }

  window.Lightbox = { open: open, close: close, bind: bind };
})();
