/*
 * جلب بيانات الموبايلات من https://mobilemasr.com/en/guide وتنزيلها كملف CSV جاهز لقالب لوحة المدير.
 *
 * الاستخدام:
 *  1) افتح https://mobilemasr.com/en/guide في المتصفح (لازم نفس الدومين وإلا المتصفح هيمنع الطلبات).
 *  2) F12 ثم تبويب Console. لو المتصفح طلب، اكتب:  allow pasting  ثم Enter.
 *  3) الصق الملف كله واضغط Enter. هيمشي على الصفحات واحدة واحدة ويطبع التقدّم، وفي الآخر ينزّل guide-phones.csv.
 *
 * ملاحظات:
 *  - صفحة الدليل فيها المواصفات والصور والرابط، لكن مفيهاش أسعار. عمود price بيطلع فاضي: املاه قبل الرفع،
 *    لأن لوحة المدير بترفض أي صف من غير سعر.
 *  - الرام والتخزين: بناخد أقل نسخة لكل موبايل (ALL_VARIANTS=true بيطلع كل التوليفات).
 *  - بينزّل كمان images.json: حطّه في public/ فتظهر صور الموبايلات في المقارنات تلقائيًا (مطابقة بالاسم).
 *  - الكاميرا: أكبر قيمة ميجابكسل مكتوبة (تقريبي).
 *  - التابلت بيتشال تلقائيًا (KEEP_TABLETS=true لو عايزه).
 */
(async () => {
  const CONFIG = {
    START_PAGE: 1,
    END_PAGE: 0,          // 0 = لحد آخر صفحة (بتتقرأ من الموقع نفسه)
    DELAY_MS: 500,        // مهلة بين كل طلب والتاني، خليها محترمة عشان ما نضغطش على الموقع
    ALL_VARIANTS: false,  // true = صف لكل توليفة رام/تخزين
    KEEP_TABLETS: false,
    FILE_NAME: 'guide-phones.csv',
  };

  const BASE = location.origin + '/en/guide';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const TABLET = /\b(ipad|tab|tablet|pad|watch)\b/i;
  const BRAND_ALIAS = [[/\bgalaxy\b/i, 'Samsung'], [/\b(iphone|ipad|macbook)\b/i, 'Apple'], [/\b(redmi|poco)\b/i, 'Xiaomi']];

  const getDoc = async (page) => {
    if (page === 1 && /\/guide\/?$/.test(location.pathname) && !location.search && document.querySelector('img[alt^="item Image for"]')) return document;
    const res = await fetch(page === 1 ? BASE : `${BASE}?page=${page}`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' في الصفحة ' + page);
    return new DOMParser().parseFromString(await res.text(), 'text/html');
  };

  const cardOf = (img) => {
    for (let n = img.parentElement; n; n = n.parentElement) {
      if (n.querySelector('img[src*="/Images/guide/storage"]')) return n;
    }
    return null;
  };
  // أكبر عنصر أب فيه أيقونة واحدة بس = قسم المواصفة (تخزين، رام...)
  const sectionText = (card, key) => {
    const icon = card.querySelector(`img[src*="/Images/guide/${key}"]`);
    if (!icon) return '';
    let n = icon;
    while (n.parentElement && n.parentElement !== card && n.parentElement.querySelectorAll('img[src*="/Images/guide/"]').length === 1) n = n.parentElement;
    return n.textContent || '';
  };
  const nums = (txt, unit) => [...txt.matchAll(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + unit, 'gi'))].map((m) => ({ v: parseFloat(m[1]), u: m[2] ? m[2].toLowerCase() : '' }));
  const gbList = (txt) => [...txt.matchAll(/(\d+(?:\.\d+)?)\s*(tb|gb)/gi)].map((m) => (m[2].toLowerCase() === 'tb' ? parseFloat(m[1]) * 1024 : parseFloat(m[1])));

  // الماركات من شريط الماركات في أول الصفحة
  const brandsOf = (doc) => [...doc.querySelectorAll('a[href*="/guide/brands/"] img')].map((i) => (i.getAttribute('alt') || '').trim()).filter(Boolean);
  const guessBrand = (name, brands, slug) => {
    for (const [re, b] of BRAND_ALIAS) if (re.test(name)) return b;
    const low = name.toLowerCase();
    const hit = brands.filter((b) => new RegExp('(^|[^a-z])' + b.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(low)).sort((a, b) => b.length - a.length)[0];
    if (hit) return hit;
    const first = (slug.split('-').find((t) => !/^\d+g$/i.test(t)) || '');
    return first ? first[0].toUpperCase() + first.slice(1) : '';
  };

  const parseCards = (doc, brands) => {
    const out = [];
    doc.querySelectorAll('img[alt^="item Image for"]').forEach((img) => {
      const name = (img.getAttribute('alt') || '').replace(/^item Image for\s*/i, '').trim();
      const card = cardOf(img);
      if (!name || !card) return;
      const a = [...card.querySelectorAll('a[href*="/guide/"]')].find((x) => !/\/guide\/brands\//.test(x.getAttribute('href')));
      const href = a ? new URL(a.getAttribute('href'), location.origin).href.split('?')[0] : '';
      const slug = href.split('/guide/')[1] || name.toLowerCase().replace(/\s+/g, '-');
      const rawSrc = img.getAttribute('src') || img.getAttribute('data-src') || (img.getAttribute('srcset') || '').split(' ')[0] || '';
      const m = rawSrc.match(/https:\/\/static\.mobilemasr\.com\/[^\s"')]+/);
      const ram = gbList(sectionText(card, 'ram'));
      const storage = gbList(sectionText(card, 'storage'));
      const cam = nums(sectionText(card, 'camera'), '(mp)').map((x) => x.v);
      const screen = nums(sectionText(card, 'screen'), '(inch|in|بوص\\S*)').map((x) => x.v)[0];
      out.push({ slug, name, brand: guessBrand(name, brands, slug), url: href, image: m ? m[0] : '', ram, storage, camera: cam.length ? Math.max(...cam) : '', screen });
    });
    return out;
  };

  console.log('%cبدأ الجلب من ' + BASE, 'font-weight:bold;color:#ee2024');
  let first;
  try { first = await getDoc(CONFIG.START_PAGE); } catch (e) { console.error('فشل فتح الصفحة الأولى. تأكد إنك على mobilemasr.com/en/guide', e); return; }
  const brands = brandsOf(first);
  const m = (first.body.textContent || '').match(/Page\s+\d+\s+of\s+(\d+)/i);
  const last = CONFIG.END_PAGE || (m ? parseInt(m[1], 10) : CONFIG.START_PAGE);
  console.log(`عدد الصفحات: ${last} | الماركات المعروفة: ${brands.length}`);

  const seen = new Map();
  const errors = [];
  for (let p = CONFIG.START_PAGE; p <= last; p++) {
    try {
      const doc = p === CONFIG.START_PAGE ? first : await getDoc(p);
      const items = parseCards(doc, brands);
      if (!items.length) { console.warn(`صفحة ${p}: مفيش كروت (ممكن الموقع بيحمّل بالجافاسكربت أو تغيّر شكله).`); errors.push(p); }
      items.forEach((it) => seen.set(it.slug, it));
      console.log(`صفحة ${p}/${last}: ${items.length} | الإجمالي ${seen.size}`);
    } catch (e) { console.warn(`صفحة ${p} فشلت:`, e.message); errors.push(p); }
    if (p < last) await sleep(CONFIG.DELAY_MS);
  }

  const today = new Date().toISOString().slice(0, 10);
  const rows = [];
  for (const it of seen.values()) {
    if (!CONFIG.KEEP_TABLETS && (TABLET.test(it.name) || it.screen >= 8.5)) continue;
    const rams = [...new Set(it.ram)].sort((a, b) => a - b), sts = [...new Set(it.storage)].sort((a, b) => a - b);
    if (!rams.length || !sts.length) continue;
    const combos = CONFIG.ALL_VARIANTS ? rams.flatMap((r) => sts.map((s) => [r, s])) : [[rams[0], sts[0]]];
    for (const [r, s] of combos) {
      rows.push({ brand: it.brand, name: it.name, price: '', ram: r, storage: s, cpu: '', camera: it.camera, '5g': /\b5g\b/i.test(it.name) ? 1 : '', chinese: '', url: it.url, image: it.image, date: today });
    }
  }

  const cols = ['brand', 'name', 'price', 'ram', 'storage', 'cpu', 'camera', '5g', 'chinese', 'url', 'image', 'date'];
  const esc = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = '\ufeff' + cols.join(',') + '\n' + rows.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = CONFIG.FILE_NAME;
  document.body.appendChild(a); a.click(); a.remove();

  // خريطة صور بالاسم لـ public/images.json (الموقع بيطابق اسم الموبايل بيها)
  const BW = new Set(['samsung','xiaomi','apple','oppo','realme','honor','infinix','vivo','tecno','huawei','oneplus','motorola','nokia','itel','nothing','google','lenovo','sony','poco','redmi','lg','zte','htc','hmd','meizu']);
  const normName = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !BW.has(w)).join(' ');
  const imgMap = {};
  for (const it of seen.values()) if (it.image && normName(it.name)) imgMap[normName(it.name)] = it.image;
  await sleep(600);
  const b = document.createElement('a');
  b.href = URL.createObjectURL(new Blob([JSON.stringify(imgMap)], { type: 'application/json' }));
  b.download = 'images.json';
  document.body.appendChild(b); b.click(); b.remove();

  window.__guidePhones = rows;
  console.table(rows.slice(0, 10));
  console.log(`%cتم: ${rows.length} موبايل (من ${seen.size} جهاز في الدليل) → ${CONFIG.FILE_NAME}`, 'font-weight:bold;color:#2fc46a');
  if (errors.length) console.warn('صفحات فيها مشكلة:', errors.join(', '));
  console.log('لسه عمود price فاضي: املاه قبل الرفع. البيانات متاحة كمان في window.__guidePhones');
})();
