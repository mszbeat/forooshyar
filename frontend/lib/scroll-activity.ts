// Share one passive listener and one quiet period across decorative effects.
// The order story keeps following native scroll throughout the gesture.
type Listener = (scrolling: boolean) => void;
const listeners = new Set<Listener>();
let idle: number | undefined;

function resume() {
  idle = undefined;
  listeners.forEach(listener => listener(false));
}

function scroll(event: Event) {
  if (event.target !== document && !(event.target instanceof Element && event.target.matches('.adm-main'))) return;
  if (idle === undefined) listeners.forEach(listener => listener(true));
  else window.clearTimeout(idle);
  idle = window.setTimeout(resume, 140);
}

export function observeScrollActivity(listener: Listener) {
  if (!listeners.size) document.addEventListener('scroll', scroll, { capture: true, passive: true });
  listeners.add(listener);
  if (idle !== undefined) listener(true);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      document.removeEventListener('scroll', scroll, true);
      window.clearTimeout(idle);
      idle = undefined;
    }
  };
}
