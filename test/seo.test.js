"use strict";
const assert = require("assert");
const seo = require("../lib/seo");

const S = "https://example.com";
const phones = [
  { brand: "سامسونج", name: "Galaxy A17 5G", ram: 8, storage: 256, price: 12500, cpu: "Exynos 1330", camera: 50, g5: true, cn: false, priceDate: "2026-12-01", url: "https://example.com/a17" },
  { brand: "شاومي", name: "Redmi Note 14", ram: 8, storage: 256, price: 9800, camera: 108, g5: false, cn: false, image: "https://img.example/x.jpg" },
  { brand: "شاومي", name: "Poco </script> X", ram: 12, storage: 512, price: 15000, g5: true, cn: true },
  { brand: "آبل", name: "iPhone 15", ram: 6, storage: 128, price: 45000, g5: true, cn: false },
].map((p) => ({ ...p, cpuScore: p.cpu ? 55 : undefined }));

const ld = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

// slugs فريدة وآمنة للروابط
const slugs = phones.map(seo.phoneSlug);
assert.strictEqual(new Set(slugs).size, slugs.length);
assert.ok(slugs.every((s) => /^[a-z0-9\u0600-\u06ff-]+$/.test(s)), "slug فيه رموز غريبة: " + slugs);
assert.strictEqual(seo.brandSlug("سامسونج"), "samsung");

// صفحة موبايل
const ph = seo.phonePage(S, phones[0], phones);
assert.ok(ph.includes(`<link rel="canonical" href="${S}/phone/${slugs[0]}">`));
const g = ld(ph)["@graph"];
const product = g.find((x) => x["@type"] === "Product");
assert.strictEqual(product.offers.priceCurrency, "EGP");
assert.strictEqual(product.offers.price, "12500");
assert.ok(g.some((x) => x["@type"] === "BreadcrumbList"));
assert.ok(/<h1>/.test(ph) && ph.includes('<html lang="ar" dir="rtl">'));

// الحقن: أي نص جوه JSON-LD ما يقدرش يقفل وسم السكربت، وأي نص في HTML بيتهرّب
const evil = seo.phonePage(S, phones[2], phones);
assert.ok(!/<\/script>\s*X/.test(evil.replace(/<\/script>\s*$/m, "")), "كسر وسم script");
assert.doesNotThrow(() => ld(evil));
assert.ok(!evil.includes("Poco </script>"));

// صفحة ميزانية: بتستبعد الصيني والأغلى
const b = seo.budgetPage(S, 12000, phones);
assert.ok(b.includes("Redmi Note 14") && !b.includes("iPhone 15") && !b.includes("Galaxy A17") && !b.includes("Poco"));
const bl = ld(b)["@graph"].find((x) => x["@type"] === "ItemList");
assert.strictEqual(bl.numberOfItems, 1);

// صفحة شركة
const br = seo.brandPage(S, "شاومي", phones.filter((p) => p.brand === "شاومي"));
assert.ok(br.includes("/brand/xiaomi") && br.includes("Redmi Note 14"));

// 404 و noindex
assert.ok(seo.notFoundPage(S).includes("noindex"));

// sitemap: صفحات الموبايلات والشركات والميزانيات + الرئيسية، من غير تكرار
const sm = seo.sitemap(S, phones, "2026-12-08");
const locs = [...sm.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
assert.strictEqual(locs.length, 3 + seo.BUDGETS.length + 3 + phones.length);
assert.ok(locs.includes(S + "/brands"));
assert.strictEqual(new Set(locs).size, locs.length);
assert.ok(sm.includes("<lastmod>2026-12-08</lastmod>"));

// روابط الصفحة الرئيسية
const hl = seo.homeLinks(phones);
assert.ok(hl.includes('href="/budget/20000"') && hl.includes('href="/brand/apple"'));

// التقييم من 0 لـ 100
phones.forEach((p) => { const s = seo.score(p); assert.ok(s >= 0 && s <= 100); });

console.log("seo tests ok");

// صفحة الشركة: حقائق نصية + FAQPage، وصفحة كل الشركات
{
  const xi = phones.filter((x) => x.brand === "شاومي");
  const html = seo.brandPage(S, "شاومي", xi);
  assert.ok(html.includes("sp-facts") && html.includes("كام أرخص موبايل"));
  const types = JSON.stringify(ld(html));
  assert.ok(types.includes("FAQPage") || html.includes("FAQPage"));
  const bp = seo.brandsPage(S, phones);
  assert.ok(bp.includes("/brand/") && bp.includes("3 شركة".replace("3", String(new Set(phones.map((x) => x.brand)).size))) );
}
// صفحة الموبايل: رسم تاريخ السعر يظهر بس لو فيه نقطتين على الأقل
{
  const H = require("../lib/history");
  const pts = H.toPoints([{ at: "2026-11-01", price: 13000 }, { at: "2026-11-20", price: 12800 }], 12500, Date.parse("2026-12-10"));
  assert.strictEqual(pts.length, 3);
  const withH = seo.phonePage(S, phones[0], phones, pts);
  assert.ok(withH.includes("hist-svg") && withH.includes("تاريخ سعر"));
  assert.ok(!seo.phonePage(S, phones[0], phones, [{ t: 1, p: 12500 }]).includes("hist-svg"));
  assert.ok(!seo.phonePage(S, phones[0], phones).includes("hist-svg"));
}
console.log("seo extra tests passed");

// ---- قسم تجارب المستخدمين في صفحة الموبايل
{
  const p = { brand: "سامسونج", name: "A17", price: 10000, ram: 8, storage: 128, cpu: "x", g5: true, cn: false };
  const h = seo.phonePage("https://x.com", p, [p], [], { n: 3, avg: 4.3, recommendPct: 80 });
  assert.ok(/id="community"[^>]*data-key="سامسونج\|a17\|8\|128"/.test(h), "حاوية المجتمع بمفتاح الموبايل");
  assert.ok(/community\.js/.test(h) && /community\.css/.test(h));
  assert.ok(/"aggregateRating"/.test(h) && /"reviewCount":"3"/.test(h), "تقييم منظّم لما فيه تجارب فعلية");
  const none = seo.phonePage("https://x.com", p, [p], [], null);
  assert.ok(!/aggregateRating/.test(none), "من غير تجارب مفيش تقييم مخترَع");
  assert.ok(/مفيش تجارب مستخدمين/.test(none));
  const xss = seo.phonePage("https://x.com", { ...p, name: '"><script>alert(1)</script>' }, [p], [], null);
  assert.ok(!/<script>alert/.test(xss), "الاسم بيتهرّب");
  console.log("seo community ok");
}
