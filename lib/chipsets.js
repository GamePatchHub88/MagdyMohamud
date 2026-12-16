"use strict";
// تقدير قوة المعالج من اسمه، بدرجة من 0 إلى 100.
// الدرجات تقريبية ومبنية على فئة كل شريحة (مش اختبار أداء فعلي).
// لو اسم المعالج مش موجود هنا، الدالة بترجّع null والموبايل بيتقيّم بباقي المواصفات بس،
// يعني مفيش رقم بيتخمّن. لإضافة معالج جديد: ضيف سطر في الجدول واحد، الأخصّ الأول.

const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/qualcomm|mediatek|samsung|apple|google|unisoc|spreadtrum/g, " ")
    .replace(/snapdragon|dimensity|helio|exynos|tensor|bionic/g, (m) => " " + m + " ")
    .replace(/[-_()®™]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// [نمط الاسم بعد التنظيف, الدرجة] — الترتيب مهم: الأخصّ قبل الأعمّ
const TABLE = [
  // Apple
  [/\ba20 pro\b/, 100], [/\ba20\b/, 99], [/\ba19 pro\b/, 100], [/\ba19\b/, 97], [/\ba18 pro\b/, 95], [/\ba18\b/, 92],
  [/\ba17 pro\b/, 90], [/\ba16\b/, 85], [/\ba15\b/, 80], [/\ba14\b/, 74],
  [/\ba13\b/, 68], [/\ba12\b/, 60], [/\ba11\b/, 52],
  // Snapdragon 8 / 7 / 6 / 4
  [/snapdragon 8 elite extreme gen ?6/, 100], [/snapdragon 8 gen ?5/, 93],
  [/snapdragon 8 elite gen ?5/, 100], [/snapdragon 8 elite/, 96],
  [/snapdragon 8s gen ?4/, 86], [/snapdragon 8s gen ?3/, 80],
  [/snapdragon 8\+ gen ?1/, 78], [/snapdragon 8 gen ?3/, 90], [/snapdragon 8 gen ?2/, 84],
  [/snapdragon 8 gen ?1/, 76],
  [/snapdragon 7\+ gen ?3/, 76], [/snapdragon 7 gen ?4/, 70], [/snapdragon 7s gen ?4/, 66],
  [/snapdragon 7s gen ?3/, 64], [/snapdragon 7 gen ?3/, 66],
  [/snapdragon 7s gen ?2/, 56], [/snapdragon 7 gen ?[12]/, 60], [/snapdragon 778g?/, 64],
  [/snapdragon 6 gen ?5/, 58], [/snapdragon 6s gen ?4/, 48], [/snapdragon 6s 4g gen ?2/, 40], [/snapdragon 6s 4g gen ?1/, 38],
  [/snapdragon 6 gen ?4/, 55], [/snapdragon 6s gen ?3/, 46], [/snapdragon 6 gen ?3/, 52],
  [/snapdragon 6 gen ?1/, 48], [/snapdragon 695/, 46], [/snapdragon 685/, 40], [/snapdragon 680/, 36],
  [/snapdragon 4 gen ?5/, 42], [/snapdragon 4 gen ?4/, 39],
  [/snapdragon 4 gen ?2/, 38], [/snapdragon 4s gen ?2/, 34], [/snapdragon 4 gen ?1/, 34],
  [/snapdragon 480/, 30], [/snapdragon 460/, 22],
  // Dimensity
  [/dimensity 9600 pro/, 100], [/dimensity 9600/, 99], [/dimensity 9500s/, 95],
  [/dimensity 9500/, 99], [/dimensity 9400\+/, 95], [/dimensity 9400/, 94],
  [/dimensity 9300\+/, 90], [/dimensity 9300/, 88], [/dimensity 9200\+/, 84], [/dimensity 9200/, 82],
  [/dimensity 9000\+?/, 76],
  [/dimensity 8550/, 80], [/dimensity 8500/, 79],
  [/dimensity 8450/, 78], [/dimensity 8400/, 72], [/dimensity 8350/, 68], [/dimensity 8300/, 66],
  [/dimensity 8250/, 62], [/dimensity 8200/, 62], [/dimensity 8100/, 60], [/dimensity 8020/, 58], [/dimensity 8000/, 56],
  // Dimensity الجيل القديم (1000 وما بعدها): الأخصّ قبل الأعمّ
  [/dimensity ?1300\b/, 60], [/dimensity ?1200\b/, 58], [/dimensity ?1100\b/, 54], [/dimensity ?1080\b/, 52],
  [/dimensity ?1050\b/, 50], [/dimensity ?1000\+?/, 50], [/dimensity ?930\b/, 46], [/dimensity ?920\b/, 52], [/dimensity ?900\b/, 46],
  [/\bmt6877\b/, 52],
  [/dimensity 7100/, 44],
  [/dimensity 7400/, 56], [/dimensity 7360/, 54], [/dimensity 7350/, 54], [/dimensity 7300/, 52], [/dimensity 7200/, 52],
  [/dimensity 7060/, 48],
  [/dimensity 7050/, 48], [/dimensity 7025/, 46], [/dimensity 7020/, 44],
  [/dimensity 6400/, 36], [/dimensity 6300/, 34], [/dimensity 6100\+?/, 31], [/dimensity 810/, 38], [/dimensity 700/, 32],
  // Helio
  [/helio g200/, 43], [/helio g92/, 31],
  [/helio g100/, 42], [/helio g99/, 40], [/helio g96/, 38], [/helio g91/, 30], [/helio g88/, 28],
  [/helio g85/, 26], [/helio g81/, 26], [/helio g37/, 14], [/helio g36/, 14], [/helio g35/, 12], [/helio g25/, 10],
  // Exynos
  [/exynos 2600/, 92], [/exynos 2500/, 88], [/exynos 2400e?/, 86], [/exynos 2200/, 76], [/exynos 2100/, 72],
  [/exynos 1680/, 62], [/exynos 1610/, 28],
  [/exynos 1580/, 56], [/exynos 1480/, 52], [/exynos 1380/, 44], [/exynos 1330/, 38], [/exynos 1280/, 38], [/exynos 990/, 70],
  // Google Tensor
  [/tensor g5/, 88], [/tensor g4/, 76], [/tensor g3/, 72], [/tensor g2/, 62], [/tensor g1|tensor$/, 56],
  // Kirin
  [/kirin 9010/, 70], [/kirin 8020/, 58], [/kirin 8000/, 50], [/kirin 710/, 22],
  // Xiaomi
  [/xring o3/, 98],
  // ===== معالجات أقدم (2017–2021) وموجودة بكثرة في السوق المستعمل. الدرجات تقريبية على نفس المقياس: الأخصّ قبل الأعمّ =====
  // Snapdragon القديم
  [/snapdragon 7\+ gen ?2/, 66],
  [/snapdragon 888 ?(\+|plus)/, 74], [/snapdragon 888 4g/, 68], [/snapdragon 888/, 72],
  [/snapdragon 870/, 68], [/snapdragon 865 ?(\+|plus)/, 68], [/snapdragon 865/, 66], [/snapdragon 860/, 58],
  [/snapdragon 855 ?(\+|plus)/, 58], [/snapdragon 855/, 56],
  [/snapdragon 765g?/, 52], [/snapdragon 750g/, 50], [/snapdragon 732g/, 46], [/snapdragon 730g/, 46], [/snapdragon 730\b/, 44],
  [/snapdragon 720g/, 42], [/snapdragon 712/, 42], [/snapdragon 710/, 38], [/snapdragon 678/, 40], [/snapdragon 675/, 40],
  [/snapdragon 6s gen ?1/, 40],
  [/snapdragon 665/, 30], [/snapdragon 662/, 28], [/snapdragon 660/, 28], [/snapdragon 636/, 24],
  [/snapdragon 450\b/, 16], [/snapdragon 439/, 14], [/snapdragon 215/, 8],
  // Dimensity / Helio القديم
  [/dimensity 6360/, 34], [/dimensity 6020/, 34], [/dimensity 800u/, 36],
  [/helio p95/, 36], [/helio p90/, 34], [/helio p70/, 30], [/helio p65/, 30], [/helio p35/, 14], [/helio p23/, 14], [/helio p22/, 12],
  [/helio g95/, 36], [/helio g90t?/, 38], [/helio g80/, 28], [/helio g70/, 26],
  [/helio a25/, 10], [/helio a22/, 8], [/\bmt6739w?\b/, 8],
  // Exynos القديم
  [/exynos 9825/, 58], [/exynos 9810/, 54], [/exynos 9611/, 38], [/exynos 9610/, 36],
  [/exynos 7885/, 28], [/exynos 7884b?/, 24], [/exynos 850/, 12],
  // Kirin القديم
  [/kirin 990 5g/, 64], [/kirin 990/, 62], [/kirin 985/, 58], [/kirin 980/, 56],
  [/kirin 820e/, 50], [/kirin 820/, 52], [/kirin 810/, 46],
  // معالجات اقتصادية أخرى
  [/\bjr510\b/, 12], [/\bsc9863a\b/, 14], [/\bsc7731e\b/, 6], [/\bsc7331e\b/, 6],
  // Unisoc
  [/\bt8300\b/, 34], [/\bt7300\b/, 36], [/\bt7250\b/, 28], [/\bt7225\b/, 24], [/\bt7100\b/, 18],
  [/\bt8\d\d\b/, 36], [/\bt7\d\d\b/, 28], [/\bt6\d\d\b/, 20], [/tiger/, 18],
];

function chipScore(name) {
  const s = norm(name);
  if (!s) return null;
  for (const [re, score] of TABLE) if (re.test(s)) return score;
  return null;
}

module.exports = { chipScore, norm };
