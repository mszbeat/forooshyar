'use client';
import { useLayoutEffect, useRef } from 'react';

type Props = { labels: string[]; selected: number; onSelect: (index: number) => void };

export function TopicPicker({ labels, selected, onSelect }: Props) {
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = group.current;
    if (!node) return;
    const buttons = node.querySelectorAll('button');
    function align() {
      const current = buttons[selected];
      node!.style.setProperty('--topic-x', current.offsetLeft + 'px');
      node!.style.setProperty('--topic-y', current.offsetTop + 'px');
      node!.style.setProperty('--topic-width', current.offsetWidth + 'px');
      node!.style.setProperty('--topic-height', current.offsetHeight + 'px');
      node!.dataset.aligned = 'true';
    }
    align();
    const observer = new ResizeObserver(align);
    observer.observe(node);
    buttons.forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [selected]);

  return (
    <div className="fy-options" role="group" aria-label="موضوع گفت‌وگوی نمونه" ref={group}>
      {labels.map((label, index) => (
        <button
          type="button"
          className="btn btn-outline"
          key={label}
          aria-pressed={index === selected}
          aria-controls="demo-conversation"
          onClick={() => onSelect(index)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
