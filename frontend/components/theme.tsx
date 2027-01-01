'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronUp, Monitor, Moon, Sun } from '@/components/glyphs';
import { chooseMode, type Mode } from './appearance-provider';

const options = [
  { id: 'light', label: 'روشن', icon: Sun },
  { id: 'dark', label: 'دارک', icon: Moon },
  { id: 'system', label: 'تم دستگاه', icon: Monitor },
] as const;

export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>('system');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const sync = () => setMode(document.documentElement.dataset.mode as Mode);
    sync();
    window.addEventListener('sellora:mode', sync);
    return () => window.removeEventListener('sellora:mode', sync);
  }, []);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  const active = options.find((o) => o.id === mode) ?? options[2];
  return (
    <div
      ref={ref}
      className="theme-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="nav-item"
        title="تم"
        aria-label={'تم، ' + active.label}
        aria-expanded={open}
        aria-controls="theme-options"
        onClick={() => setOpen(!open)}
      >
        <active.icon className="nav-icon" size={18} />
        <span>تم</span>
        <span className="theme-current">
          {active.label}
          <ChevronUp size={15} />
        </span>
      </button>
      <div id="theme-options" role="group" aria-label="حالت نمایش" hidden={!open}>
        {options.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-pressed={id === mode}
            onClick={() => {
              chooseMode(id);
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            <Icon size={17} />
            {label}
            {id === mode && <Check size={16} />}
          </button>
        ))}
      </div>
    </div>
  );
}
