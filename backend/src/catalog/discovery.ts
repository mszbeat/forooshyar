import { normalizePersian } from '../fresh/fresh';

/**
 * پیدا کردن محصول از حرف مشتری.
 *
 * چرا این فایل جدا از `answerFresh` است: `answerFresh` عمداً سخت‌گیر است و فقط
 * وقتی جواب می‌دهد که **کل عنوان** داخل جمله باشد؛ چون در داشبورد نمی‌خواهیم
 * حدس زده شود. در بات اما کاربر تایپ می‌کند «این کت چنده» و انتظار دارد لیست
 * محصولات مرتبط را ببیند. این ماژول همان فاصله را پر می‌کند و **هیچ‌وقت
 * خودش انتخاب نمی‌کند**: اگر بیش از یک گزینه بود، لیست را برمی‌گرداند تا از
 * کاربر پرسیده شود.
 */

export type CatalogVariant = {
  id: string;
  size: string;
  color: string;
  optionsJson?: unknown;
  price: number;
  stock: number;
};

export type CatalogProduct = {
  id: string;
  title: string;
  code?: string;
  variants: CatalogVariant[];
};

export type Discovery =
  | { kind: 'none' }
  | { kind: 'single'; product: CatalogProduct }
  | { kind: 'many'; products: CatalogProduct[] };

/** کلماتی که «محصول» نیستند؛ اگر در امتیاز شمرده شوند همه‌چیز به همه‌چیز می‌خورد. */
const STOPWORDS = new Set([
  'قیمت', 'قیمتش', 'چنده', 'چند', 'چقدر', 'تومان', 'تومن', 'هزینه', 'مبلغ',
  'موجود', 'موجوده', 'موجودی', 'هست', 'هستش', 'دارید', 'دارین', 'داری', 'داره',
  'سایز', 'اندازه', 'رنگ', 'مدل', 'جنس',
  'این', 'اون', 'آن', 'همین', 'همون', 'یک', 'یه', 'و', 'از', 'با', 'برای', 'را',
  'به', 'در', 'که', 'چی', 'چه', 'کدام', 'کدوم', 'آیا', 'لطفا', 'لطفاً',
  'میخوام', 'می‌خوام', 'میخواستم', 'می‌خواستم', 'بخرم', 'بگیرم', 'خرید', 'سفارش',
  'ارسال', 'پست', 'پیک', 'تحویل', 'پرداخت', 'درگاه', 'کارت',
  'سلام', 'درود', 'وقت', 'بخیر', 'خسته', 'نباشید', 'ممنون', 'مرسی',
  'ها', 'های', 'سفارشت', 'سفارشش',
  // کلمات پرسشی/زمانی که هیچ محصولی را توصیف نمی‌کنند
  'روز', 'روزه', 'روزست', 'چندم', 'کی', 'زمان', 'طول', 'میکشه', 'می‌کشه',
  'میرسه', 'می‌رسه', 'میرسد', 'می‌رسد', 'میاد', 'می‌آید', 'میفرستید', 'می‌فرستید',
  'بفرستید', 'بفرستین', 'می', 'شما', 'شماها', 'الان', 'الآن', 'بعد', 'قبل',
  // عدد و واحد پول: «۶۴۰ هزار تومان» قیمت است، نه نام محصول
  'هزار', 'میلیون', 'میلیارد', 'تخفیف', 'ارزان', 'گران', 'ارزانتر', 'گران‌تر',
  // ضمایر و حروف اضافه‌ی گفتاری: «کفش‌هاتون رو بدونم» سه توکن اضافه داشت که
  // پوشش پرسش را از ۱ به ۰٫۲۸ می‌رساند و همان باعث می‌شد بات بگوید «پیدا نشد».
  'هاتون', 'هامون', 'هاشون', 'تون', 'اتون', 'مون', 'شون', 'رو', 'هم', 'همش',
  'بدونم', 'بدونیم', 'بدونید', 'بدونه', 'بگید', 'بگین', 'بگم', 'بفرمایید',
  'میشه', 'می‌شه', 'میشد', 'می‌شد', 'میتونم', 'می‌تونم', 'میتونید', 'می‌تونید',
  'خوام', 'خواستم', 'میخام', 'می‌خام', 'بخوام', 'بخوای', 'میخواین', 'می‌خواین',
  // افعال گفتاری درباره‌ی موجود بودن کالا («آوردید؟»، «دارین؟»، «رسیده؟»)
  'آوردی', 'آوردید', 'آوردین', 'آوردن', 'آورده', 'میارید', 'میارین', 'میارن',
  'اومده', 'اومدن', 'رسیده', 'رسید', 'جدید', 'جدیدا', 'جدیداً', 'چطوره', 'چطورن',
]);

/** کد کوتاه و خوانای محصول؛ جای uuid در پیام‌های تلگرام. */
export function productCode(id: string): string {
  return id.replace(/-/g, '').slice(0, 6).toUpperCase();
}

export function productCodeOf(product: CatalogProduct): string {
  return product.code ?? productCode(product.id);
}

function tokens(text: string): string[] {
  return normalizePersian(text).split(' ').filter(Boolean);
}

function meaningful(token: string): boolean {
  if (token.length < 2) return false;
  // عدد خالص (۶۴۰ / 640) نام محصول نیست؛ اگر شمرده شود، هر جمله‌ی قیمت‌دار
  // پوشش را پایین می‌آورد و محصول درست پیدا نمی‌شود.
  if (/^[0-9۰-۹]+$/u.test(token)) return false;
  return !STOPWORDS.has(token);
}

/**
 * امتیاز شباهت عنوان به پرسش.
 *
 * `score` مجموع طول توکن‌های مشترک است («ابریشمی» از «کت» مهم‌تر است) و
 * `coverage` نسبت توکن‌های **پرسش** است که عنوان توضیح می‌دهد.
 *
 * چرا پوشش را از سمت پرسش می‌گیریم: قبلاً از سمت عنوان بود و «قیمت کفش» با
 * عنوان «کفش راحتی چرم مردانه» (۱ از ۴ = ۰٫۲۵) زیر آستانه می‌افتاد و بات
 * می‌گفت «کدام محصول؟» — در حالی که مشتری دقیقاً گفته بود کدام دسته را
 * می‌خواهد. حالا هر محصولی که کل پرسش را توضیح دهد نامزد است.
 */
function score(queryTokens: string[], query: Set<string>, title: string): { score: number; coverage: number; titleCoverage: number } {
  const titleTokens = tokens(title).filter(meaningful);
  if (titleTokens.length === 0) return { score: 0, coverage: 0, titleCoverage: 0 };
  let matched = 0;
  let matchedLength = 0;
  let queryLength = 0;
  for (const token of titleTokens) {
    if (query.has(token)) {
      matched += 1;
      matchedLength += token.length;
    }
  }
  for (const token of queryTokens) queryLength += token.length;
  return {
    score: matchedLength,
    // پوشش بر اساس **وزن حروف** است، نه تعداد توکن: «مانتو کتان» (۹ حرف)
    // در برابر «روزه» (۴ حرف) وزن بیشتری دارد، پس یک کلمه‌ی نامربوط کوتاه
    // جمله را از دامنه‌ی محصول بیرون نمی‌اندازد.
    coverage: queryLength === 0 ? 0 : matchedLength / queryLength,
    titleCoverage: matched / titleTokens.length,
  };
}

/** آیا جمله‌ی مشتری درباره‌ی یک محصول است (نه ارسال/ساعت کاری/سلام)؟ */
export function looksLikeProductQuestion(text: string): boolean {
  const q = normalizePersian(text);
  if (!q) return false;
  return /(قیمت|قیمتش|چنده|چقدر|تومان|تومن|موجود|هست|دارید|دارین|سایز|رنگ|جنس|مدل|خرید|میخوام|می‌خوام|بخرم|سفارش)/u.test(q);
}

const INTENTS_OTHER = /(ارسال|پست|پیک|تحویل|ساعت کاری|ساعت کار|کی باز|کی بسته|پرداخت|کارت به کارت|درگاه)/u;

/**
 * حداقل نسبت توکن‌های **پرسش** که عنوان باید توضیح دهد.
 *
 * ۰٫۵: «قیمت مانتو کتان سایز ۴۲» (سه توکن) با عنوان «مانتو کتان» (۲ از ۳)
 * قبول است، ولی جمله‌ای که فقط نیمی از حرفش درباره‌ی محصول است محصول نامزد
 * نمی‌کند. «سلام» و «ارسال چنده» هم چون توکن معناداری ندارند به اینجا نمی‌رسند.
 */
const MIN_COVERAGE = 0.5;

/** ۱ اگر حداقل یک سایز/رنگ موجود باشد، وگرنه ۰ — فقط برای ترتیب نمایش. */
function availability(product: CatalogProduct): number {
  return product.variants.some(variant => variant.stock > 0) ? 1 : 0;
}

/**
 * محصول(های) نامزد برای یک پرسش.
 *
 * قاعده‌ی انتخاب آستانه‌دار است، نه «شبیه‌ترین»:
 *  - توکن عنوانی حداقل باید یکی در پرسش باشد و «پوشش» حداقل ۳۴٪ باشد تا
 *    «این کت چنده» محصول «کت چرم مشکی» را نامزد بداند.
 *  - اگر دو نامزد با پوشش نزدیک باشند، تصمیم با کاربر است (kind: 'many').
 */
export function discover(text: string, products: CatalogProduct[], limit = 200): Discovery {
  const q = normalizePersian(text);
  if (!q) return { kind: 'none' };

  const byCode = matchCode(text, products);
  if (byCode) return { kind: 'single', product: byCode };

  const queryList = tokens(text).filter(meaningful);
  const queryTokens = new Set(queryList);
  if (queryTokens.size === 0) return { kind: 'none' };

  const scored = products
    .map(product => ({ product, ...score(queryList, queryTokens, product.title) }))
    .filter(entry => entry.score > 0 && entry.coverage >= MIN_COVERAGE)
    .sort((a, b) =>
      b.coverage - a.coverage
      // در فهرست، محصول موجود بالاتر می‌آید تا مشتری اول گزینه‌ی قابل‌خرید را ببیند.
      || availability(b.product) - availability(a.product)
      || b.score - a.score
      || b.titleCoverage - a.titleCoverage
      || a.product.title.localeCompare(b.product.title, 'fa'));

  if (scored.length === 0) return { kind: 'none' };
  // یک نامزد یکتا که **همه‌ی** حرف مشتری را توضیح می‌دهد → همان محصول.
  if (scored.length === 1) return { kind: 'single', product: scored[0].product };
  if (scored[0].coverage === 1 && scored[0].coverage > scored[1].coverage) {
    return { kind: 'single', product: scored[0].product };
  }

  // چند محصول هم‌ارز («قیمت کفش» با سه کفش): تصمیم را به کاربر بده.
  // سقف بالا است چون رابط کاربری خودش صفحه‌بندی می‌کند (۸ مورد در هر صفحه)؛
  // قبلاً ۶ مورد بریده می‌شد و بقیه‌ی محصولات مشتری هرگز دیده نمی‌شد.
  return { kind: 'many', products: scored.slice(0, limit).map(entry => entry.product) };
}

/** توکن‌های معنادارِ پرسش (بدون قیمت/موجودی/افعال). برای «محصولی با این عنوان نیست». */
export function productTokens(text: string): string[] {
  return tokens(text).filter(meaningful);
}

/**
 * چند محصول «نزدیک» برای وقتی که هیچ نامزدی پیدا نشد.
 *
 * کاربرد: مشتری می‌نویسد «مانتو کتان تابستونی» و در کاتالوگ «مانتو کتان» هست.
 * به‌جای «پیدا نشد» بی‌جواب، نزدیک‌ترین‌ها را نشان می‌دهیم تا خودش انتخاب کند.
 * آستانه عمداً پایین است — این فهرست «پیشنهاد» است، نه پاسخ قطعی.
 */
export function suggest(text: string, products: CatalogProduct[], limit = 3): CatalogProduct[] {
  const query = productTokens(text);
  if (query.length === 0) return [];

  const scored = products
    .map(product => {
      const titleTokens = tokens(product.title).filter(meaningful);
      let overlap = 0;
      let best = 0;
      for (const token of titleTokens) {
        // فقط شباهت واقعی: تساوی، یا یکی زیرمجموعه‌ی دیگری با دست‌کم ۴ حرف،
        // یا یک غلط تایپی در واژه‌های ۵ حرفی به بالا. قبلاً هر اشتراک پیشوندی
        // با ۳ حرف کافی بود و «کفش» محصول «روسری» را پیشنهاد می‌داد.
        const similarity = query.reduce((max, word) => Math.max(max, wordSimilarity(word, token)), 0);
        if (similarity >= 0.6) {
          overlap += token.length * similarity;
          best = Math.max(best, similarity);
        }
      }
      return { product, overlap, best };
    })
    // هم پوشش وزنی و هم دست‌کم یک واژه‌ی واقعاً مشابه لازم است؛ یک واژه‌ی
    // سه‌حرفی مشترک دیگر کافی نیست که محصولی پیشنهاد شود.
    .filter(entry => entry.overlap >= 3 && entry.best >= 0.6)
    .sort((a, b) => b.overlap - a.overlap);
  return scored.slice(0, limit).map(entry => entry.product);
}

/** فاصله‌ی لِوِنشتاین برای تشخیص غلط تایپی (فقط روی واژه‌های کوتاه). */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = Array.from({ length: cols }, (_, index) => index);
  for (let row = 1; row < rows; row += 1) {
    const current = [row];
    for (let col = 1; col < cols; col += 1) {
      const cost = a[row - 1] === b[col - 1] ? 0 : 1;
      current[col] = Math.min(previous[col] + 1, current[col - 1] + 1, previous[col - 1] + cost);
    }
    previous = current;
  }
  return previous[cols - 1];
}

/**
 * شباهت دو واژه در بازه‌ی ۰ تا ۱.
 *
 *  - تساوی → ۱
 *  - یکی زیرمجموعه‌ی دیگری با دست‌کم ۴ حرف مشترک («کفش» / «کفشی») → ۰٫۸
 *  - یک غلط تایپی در واژه‌های ۵ حرفی به بالا → ۰٫۷
 *  بقیه صفر. دلیل: پیشنهاد یک محصول نامرتبط بدتر از ندادن پیشنهاد است.
 */
function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.8;
  if (a.length >= 5 && b.length >= 5 && editDistance(a, b) <= 1) return 0.7;
  return 0;
}

/**
 * کد محصول اگر در متن باشد. `#A1B2C3` یا `a1b2c3` یا `کد A1B2C3`.
 * کد از uuid ساخته می‌شود، پس تصادفاً به محصول دیگری نمی‌خورد.
 */
export function matchCode(text: string, products: CatalogProduct[]): CatalogProduct | null {
  const hex = text.toUpperCase().match(/\b[0-9A-F]{6}\b/g);
  if (!hex) return null;
  for (const token of hex) {
    const found = products.find(product => productCodeOf(product).toUpperCase() === token);
    if (found) return found;
  }
  return null;
}

/** آیا متن به ارسال/ساعت/پرداخت مربوط است و نباید با محصول قاطی شود؟ */
export function asksShopInfo(text: string): boolean {
  return INTENTS_OTHER.test(normalizePersian(text));
}

/** جمع موجودی محصول؛ برای «همه سایزها تمام شده» و انتخاب پیش‌فرض. */
export function totalStock(product: CatalogProduct): number {
  return product.variants.reduce((sum, variant) => sum + Math.max(variant.stock, 0), 0);
}

export function variantsFor(product: CatalogProduct): CatalogVariant[] {
  return product.variants.filter(variant => variant.stock > 0);
}
