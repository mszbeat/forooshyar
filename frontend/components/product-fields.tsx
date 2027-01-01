'use client';

import { useId, useState, useMemo } from 'react';
import { CalendarDays, Check, Layers, Package, Search, X } from '@/components/glyphs';
import { asciiDigits } from '@/lib/input';
import { Field } from '@/components/ui';
import type { Product } from '@/lib/api';

export type ItemKind = 'PRODUCT' | 'SERVICE';
const groups = ['زنانه', 'مردانه', 'بدون جنسیت', 'بچگانه'];
const catalog = {
  PRODUCT: [
    'پوشاک',
    'کیف و کفش',
    'زیورآلات',
    'زیبایی و سلامت',
    'خانه و آشپزخانه',
    'کالای دیجیتال',
    'ورزش و سفر',
    'کتاب و لوازم تحریر',
    'خوراکی',
    'اکسسوری',
    'مانتو',
    'شلوار',
    'شال و روسری',
    'پیراهن',
    'تیشرت',
    'کفش',
    'کاپشن',
    'ساعت',
    'هدفون',
    'موبایل',
    'اسباب‌بازی',
    'لوازم خودرو',
    'صنایع دستی',
    'گل و گیاه',
  ],
  SERVICE: [
    'مشاوره',
    'آموزش',
    'زیبایی و مراقبت',
    'تعمیرات',
    'طراحی',
    'عکاسی',
    'سلامت و تندرستی',
    'حمل‌ونقل',
    'برنامه‌نویسی',
    'نظافت',
    'رزرو اقامت',
    'مربیگری',
    'خیاطی',
  ],
};

export function normalizeLabel(value: string) {
  return value
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) % 16))
    .replace(/[\u064b-\u065f\u200c\s\-\/]/g, '');
}

// Preserve the API's existing string field and round-trip free-form categories.
function unpack(value: string) {
  const audience = groups.find((item) => value.startsWith(item + ' / ') || item === value) ?? '';
  return { audience, category: audience ? value.slice(audience.length + 3) : value };
}

function CategoryPicker({
  kind,
  products,
  initial = '',
}: {
  kind: ItemKind;
  products: Product[];
  initial?: string;
}) {
  const id = useId();
  const saved = unpack(initial);
  const [audience, setAudience] = useState(saved.audience);
  const [category, setCategory] = useState(saved.category);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [keyboardIndex, setKeyboardIndex] = useState(-1);
  const options = useMemo(() => {
    const seen = new Set<string>();
    const local = products
      .filter((p) => (p.type ?? 'PRODUCT') === kind)
      .map((p) => unpack(p.category || '').category);
    return [...local, ...catalog[kind]].filter((value) => {
      const normalized = normalizeLabel(value);
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
  }, [kind, products]);
  const term = normalizeLabel(query);
  const hits = options
    .filter((label) => normalizeLabel(label).includes(term))
    .sort((a, b) => Number(normalizeLabel(b).startsWith(term)) - Number(normalizeLabel(a).startsWith(term)));
  const typed = query.trim();
  const exact = hits.find((label) => normalizeLabel(label) === term);
  // An unfinished search must not overwrite a previously selected category.
  const suggestion = hits.length === 1 ? hits[0] : undefined;
  const current = typed ? exact || suggestion || (hits.length ? category : typed) : category;
  const result = [audience, current].filter(Boolean).join(' / ');
  function select(value: string) {
    setCategory(value);
    setQuery('');
    setExpanded(false);
    setKeyboardIndex(-1);
  }
  const visible = hits.slice(0, expanded ? 30 : 6);
  if (!typed && category && !visible.includes(category)) visible.unshift(category);
  return (
    <div className="category-picker">
      <input type="hidden" name="category" value={result} />
      <fieldset>
        <legend>
          گروه مخاطب <small>اختیاری</small>
        </legend>
        <div className="tag-options">
          {groups.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === audience}
              onClick={() => setAudience(value === audience ? '' : value)}
            >
              {value === audience && <Check size={15} />}
              {value}
            </button>
          ))}
        </div>
      </fieldset>
      <label htmlFor={id}>دسته‌بندی</label>
      <div className="category-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          id={id}
          className="input"
          autoComplete="off"
          value={query}
          placeholder={
            kind === 'SERVICE'
              ? 'جست‌وجو یا افزودن دسته، مثلاً مشاوره'
              : 'جست‌وجو یا افزودن دسته، مثلاً مانتو'
          }
          maxLength={Math.max(0, 200 - (audience ? audience.length + 3 : 0))}
          onChange={(e) => {
            setQuery(e.target.value);
            setKeyboardIndex(-1);
            setExpanded(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setKeyboardIndex(Math.max(0, Math.min(visible.length - 1, keyboardIndex + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (keyboardIndex >= 0 && visible[keyboardIndex]) select(visible[keyboardIndex]);
              else if (typed) select(exact || hits[0] || typed);
            } else if (e.key === 'Escape' && typed) {
              e.stopPropagation();
              setQuery('');
              setKeyboardIndex(-1);
            }
          }}
        />
      </div>
      <div className="tag-options" aria-label="دسته‌های پیشنهادی">
        {visible.map((value, index) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === current}
            data-keyboard-active={index === keyboardIndex}
            onClick={() => select(value === category && !typed ? '' : value)}
          >
            {value === current && <Check size={14} />}
            {value}
          </button>
        ))}
        {typed && !exact && (
          <button type="button" className="add-category" onClick={() => select(typed)}>
            افزودن «{typed}»
          </button>
        )}
        {hits.length > 6 && (
          <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? 'کمتر' : 'دسته‌های بیشتر'}
          </button>
        )}
      </div>
      {result && (
        <div className="category-summary" aria-live="polite">
          <span>{result}</span>
          <button
            type="button"
            aria-label="پاک کردن دسته‌بندی و مخاطب"
            onClick={() => {
              select('');
              setAudience('');
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export function numericInput(event: React.FormEvent<HTMLInputElement>) {
  const target = event.currentTarget;
  const raw = asciiDigits(target.value).replace(/\s+/g,'');
  const clean = /^\d{1,3}([,٬]\d{3})+$/.test(raw) ? raw.replace(/[,٬]/g,'') : raw;
  target.value = clean;
  const valid = !clean || (/^\d+$/.test(clean) && Number(clean) >= Number(target.min) && Number(clean) <= Number(target.max));
  target.setCustomValidity(valid ? '' : 'یک عدد صحیح در محدوده مجاز وارد کنید.');
}

type Props = { products: Product[]; item?: Product; draft?: ReturnType<typeof readProduct>; kind: ItemKind; changeKind?: (kind: ItemKind) => void };
export function ProductFields({ products, item, draft, kind, changeKind }: Props) {
  const values = item ?? draft;
  const service = kind === 'SERVICE';
  const [booking, setBooking] = useState(!!values?.serviceRequiresBooking);
  const id = useId();
  return (
    <>
      <input type="hidden" name="type" value={kind} />
      {changeKind && (
        <fieldset className="kind-select">
          <legend>نوع</legend>
          <div>
            {(
              [
                ['PRODUCT', 'کالای فیزیکی', Package],
                ['SERVICE', 'خدمات', CalendarDays],
              ] as const
            ).map(([type, label, Icon]) => (
              <button type="button" key={type} aria-pressed={type === kind} onClick={() => changeKind(type)}>
                <Icon size={20} />
                {label}
                {type === kind && <Check size={17} />}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="item-basics">
        <Field label={service ? 'نام خدمت' : 'نام محصول'} required htmlFor={id + 'name'}>
          <input
            id={id + 'name'}
            name="title"
            className="input"
            required
            maxLength={200}
            autoFocus={!item}
            defaultValue={values?.title}
            placeholder={service ? 'مشاورهٔ آنلاین' : 'مانتو کتان تابستانه'}
          />
        </Field>
        <Field label={service ? 'کد خدمت' : 'کد محصول'} htmlFor={id + 'code'}>
          <input
            id={id + 'code'}
            name="code"
            className="input input-ltr"
            maxLength={100}
            defaultValue={values?.code ?? ''}
            placeholder={service ? 'SRV-01' : 'SKU-01'}
          />
        </Field>
      </div>
      <CategoryPicker key={kind} kind={kind} products={products} initial={values?.type && values.type !== kind ? undefined : values?.category} />
      <div className="item-prices">
        <Field label={service ? 'هزینهٔ خدمت (تومان)' : 'قیمت پایه (تومان)'} htmlFor={id + 'price'}>
          <input
            id={id + 'price'}
            name="defaultPrice"
            type="text" inputMode="numeric" onInput={numericInput} maxLength={24}
            min={0}
            max={2147483647}
            className="input input-ltr"
            defaultValue={values?.defaultPrice ?? ''}
            placeholder="890000"
          />
        </Field>
        <Field label="قبل از تخفیف (تومان)" htmlFor={id + 'compare'}>
          <input
            id={id + 'compare'}
            name="compareAtPrice"
            type="text" inputMode="numeric" onInput={numericInput} maxLength={24}
            min={0}
            max={2147483647}
            className="input input-ltr"
            defaultValue={values?.compareAtPrice ?? ''}
            placeholder="اختیاری"
          />
        </Field>
        {service ? (
          <Field key="duration" label="مدت خدمت (دقیقه)" htmlFor={id + 'duration'}>
            <input
              id={id + 'duration'}
              name="serviceDurationMinutes"
              type="text" inputMode="numeric" onInput={numericInput} maxLength={24}
              min={1}
              max={100000}
              className="input input-ltr"
              defaultValue={values?.serviceDurationMinutes ?? ''}
              placeholder="60"
            />
          </Field>
        ) : (
          <Field key="stock" label="موجودی پیش‌فرض" htmlFor={id + 'stock'}>
            <input
              id={id + 'stock'}
              name="defaultStock"
              type="text" inputMode="numeric" onInput={numericInput} maxLength={24}
              min={0}
              max={2147483647}
              className="input input-ltr"
              defaultValue={values?.defaultStock ?? ''}
              placeholder="10"
            />
          </Field>
        )}
      </div>
      {service ? (
        <div className="item-fulfillment" key="booking">
          <label>
            <input
              type="checkbox"
              name="serviceRequiresBooking"
              checked={booking}
              onChange={(e) => setBooking(e.target.checked)}
            />
            نیاز به رزرو دارد
          </label>
          {booking && (
            <Field label="ظرفیت هر نوبت" htmlFor={id + 'capacity'}>
              <input
                id={id + 'capacity'}
                name="serviceCapacity"
                type="text" inputMode="numeric" onInput={numericInput} maxLength={24}
                min={1}
                max={100000}
                className="input input-ltr"
                defaultValue={values?.serviceCapacity ?? ''}
                placeholder="5"
              />
            </Field>
          )}
        </div>
      ) : (
        <div className="item-fulfillment" key="delivery">
          <label>
            <input type="checkbox" name="isShippable" defaultChecked={values?.isShippable ?? true} />
            قابل ارسال است
          </label>
          {!item && (
            <span>
              <Layers size={16} />
              قیمت و موجودی هر واریانت جداگانه قابل تغییر است.
            </span>
          )}
        </div>
      )}
      <Field label="توضیحات" htmlFor={id + 'description'}>
        <textarea
          id={id + 'description'}
          name="description"
          className="textarea"
          maxLength={2000}
          defaultValue={values?.description}
          placeholder={service ? 'مراحل ارائه و شرایط لغو…' : 'جنس، ابعاد و نکات نگهداری…'}
        />
      </Field>
    </>
  );
}

export function readProduct(data: FormData) {
  const type: ItemKind = data.get('type') === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
  const service = type === 'SERVICE';
  const booking = service && data.has('serviceRequiresBooking');
  const number = (key: string) => (data.get(key) ? Number(data.get(key)) : null);
  return {
    title: String(data.get('title') ?? '').trim(),
    code: String(data.get('code') ?? '').trim() || null,
    category: String(data.get('category') ?? '').trim(),
    description: String(data.get('description') ?? '').trim(),
    type,
    isShippable: !service && data.has('isShippable'),
    defaultPrice: number('defaultPrice'),
    compareAtPrice: number('compareAtPrice'),
    defaultStock: service ? null : number('defaultStock'),
    serviceDurationMinutes: service ? number('serviceDurationMinutes') : null,
    serviceRequiresBooking: booking,
    serviceCapacity: booking ? number('serviceCapacity') : null,
  };
}
