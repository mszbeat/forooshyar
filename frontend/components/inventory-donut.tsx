'use client';

import { faNum } from '@/lib/format';

export function InventoryDonut({ total, low, out }: { total: number; low: number; out: number }) {
  const safeTotal = Math.max(0, total);
  const safeOut = Math.min(safeTotal, Math.max(0, out));
  const safeLow = Math.min(safeTotal - safeOut, Math.max(0, low));
  const healthy = Math.max(0, safeTotal - safeLow - safeOut);
  const radius = 34, circumference = 2 * Math.PI * radius;
  const portions = [healthy, safeLow, safeOut];
  let offset = 0;
  const arcs = portions.map((value, index) => {
    const length = safeTotal ? (value / safeTotal) * circumference : 0;
    const arc = { value, length, offset, cls: ['healthy', 'low', 'out'][index] };
    offset += length;
    return arc;
  });
  return (
    <div className="inventory-health" aria-label={`وضعیت موجودی: ${faNum(healthy)} سالم، ${faNum(safeLow)} کم، ${faNum(safeOut)} ناموجود`}>
      <div className="inventory-health-head">
        <span>سلامت موجودی</span><span className="inventory-health-period">تنوع کالا</span>
      </div>
      <div className="inventory-health-body">
        <div className="inventory-ring" role="img" aria-label={`${faNum(safeTotal)} تنوع`}>
          <svg viewBox="0 0 88 88" aria-hidden="true">
            <circle cx="44" cy="44" r={radius} className="inventory-ring-track" />
            {arcs.map(arc => arc.length > 0 && (
              <circle key={arc.cls} cx="44" cy="44" r={radius} className={`inventory-ring-arc ${arc.cls}`}
                strokeDasharray={`${arc.length} ${circumference - arc.length}`} strokeDashoffset={-arc.offset}
                />
            ))}
          </svg>
          <span><b>{safeTotal ? faNum(safeTotal) : '—'}</b><small>تنوع</small></span>
        </div>
        <div className="inventory-legend">
          <div><i className="healthy"/><span>موجودی مناسب</span><b>{faNum(healthy)}</b></div>
          <div><i className="low"/><span>موجودی کم</span><b>{faNum(safeLow)}</b></div>
          <div><i className="out"/><span>ناموجود</span><b>{faNum(safeOut)}</b></div>
        </div>
      </div>
    </div>
  );
}
