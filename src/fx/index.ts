// Effects layer. The page is fully usable without it: everything here is added
// on top of the rendered sections, and none of it runs when the visitor has
// asked for less motion.
//
// The sections are re-rendered as strings (language, breakpoint), so nothing
// here keeps a reference to a section's inner nodes across a render. Pointer
// effects are delegated from the window; `armFx()` runs after every render and
// re-attaches what has to live inside a section.

import { createField, type Field } from './field';

const root = document.documentElement;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const desktop = window.matchMedia('(min-width: 960px)');

let on = false;
let heroField: Field | null = null;
let ctaField: Field | null = null;

/** Whether the WebGL field replaced the CSS dot grid of the first screen. */
export const hasField = () => !!heroField;

// --- Smooth wheel -----------------------------------------------------------
// A mouse wheel moves the page in coarse steps; those are eased. A touchpad
// already scrolls by pixels, so it is left to the browser. The page position
// stays native, so sticky blocks, anchors and observers behave as usual.

let scrollTarget = 0;
let scrollPos = 0;
let easing = false;

function canScrollInside(start: Element | null, dy: number): boolean {
  for (let el = start; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== 'auto' && overflow !== 'scroll') continue;
    if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
  }
  return false;
}

function onWheel(e: WheelEvent): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
  if (root.classList.contains('is-locked')) return;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
  // Small pixel deltas are a touchpad or a hi-res wheel: native scrolling is already smooth.
  if (e.deltaMode === 0 && Math.abs(dy) < 50) return;
  if (canScrollInside(e.target as Element, dy)) return;
  e.preventDefault();
  if (!easing) scrollTarget = scrollPos = window.scrollY;
  const max = root.scrollHeight - window.innerHeight;
  scrollTarget = Math.max(0, Math.min(max, scrollTarget + dy));
  easing = true;
}

function stepScroll(): void {
  if (!easing) return;
  scrollPos += (scrollTarget - scrollPos) * 0.12;
  if (Math.abs(scrollTarget - scrollPos) < 0.5) {
    scrollPos = scrollTarget;
    easing = false;
  }
  window.scrollTo({ top: scrollPos, behavior: 'instant' });
}

// --- Pointer: tilt, spotlight, magnets ----------------------------------------

const SPOT = '.case, .service-card, .about-item, .sheet, .contact-list';
const pointer = { x: -100, y: -100, target: null as Element | null, dirty: false };
let tilted: HTMLElement | null = null;
let magnet: HTMLElement | null = null;

function release(el: HTMLElement | null, cls: string): void {
  if (!el) return;
  el.classList.remove(cls);
  el.style.transform = '';
  el.style.translate = '';
}

function stepPointer(): void {
  if (!pointer.dirty) return;
  pointer.dirty = false;
  const target = pointer.target?.isConnected ? pointer.target : null;

  // Border light that follows the pointer across a card.
  const spot = target?.closest<HTMLElement>(SPOT);
  if (spot) {
    const r = spot.getBoundingClientRect();
    spot.style.setProperty('--sx', `${(pointer.x - r.left).toFixed(0)}px`);
    spot.style.setProperty('--sy', `${(pointer.y - r.top).toFixed(0)}px`);
  }

  // A sheet or a screenshot leans toward the pointer.
  const tilt = target?.closest<HTMLElement>('[data-tilt]') ?? null;
  if (tilt !== tilted) {
    release(tilted, 'is-tilt');
    tilted = tilt;
    tilt?.classList.add('is-tilt');
  }
  if (tilt) {
    const r = tilt.getBoundingClientRect();
    const nx = (pointer.x - r.left) / r.width - 0.5;
    const ny = (pointer.y - r.top) / r.height - 0.5;
    const max = Number(tilt.dataset.tilt) || 7;
    tilt.style.transform = `perspective(1100px) rotateX(${(-ny * max).toFixed(2)}deg) rotateY(${(nx * max * 1.2).toFixed(2)}deg)`;
    tilt.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
    tilt.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
  }

  // A main button drifts toward the pointer and springs back when it leaves.
  const mag = target?.closest<HTMLElement>('[data-magnet]') ?? null;
  if (mag !== magnet) {
    release(magnet, 'is-mag');
    magnet = mag;
    mag?.classList.add('is-mag');
  }
  if (mag) {
    const r = mag.getBoundingClientRect();
    const dx = pointer.x - (r.left + r.width / 2);
    const dy = pointer.y - (r.top + r.height / 2);
    mag.style.translate = `${(dx * 0.28).toFixed(1)}px ${(dy * 0.36).toFixed(1)}px`;
  }
}

function initPointer(): void {
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.target = e.target as Element;
      pointer.dirty = true;
    },
    { passive: true },
  );
  root.addEventListener('mouseleave', () => {
    pointer.target = null;
    pointer.dirty = true;
  });
}

// --- Marquee ----------------------------------------------------------------
// The stack runs past as two lines. Scrolling pushes them faster and leans them.

interface Row {
  el: HTMLElement;
  half: number;
  x: number;
  dir: number;
}
const rows: Row[] = [];
let marqueeOn = false;

function initMarquee(names: string[]): void {
  const box = document.getElementById('marquee');
  if (!box || !names.length) return;
  const mid = Math.ceil(names.length / 2);
  const line = (items: string[]) => {
    const one = items.map((n) => `<span class="mq-item">${n.replace(/[&<>]/g, '')}</span>`).join('');
    return `<div class="mq-row">${one}${one}</div>`;
  };
  box.innerHTML = line(names.slice(0, mid)) + line(names.slice(mid));
  box.querySelectorAll<HTMLElement>('.mq-row').forEach((el, i) => rows.push({ el, half: 0, x: 0, dir: i ? 1 : -1 }));
  new IntersectionObserver(([entry]) => (marqueeOn = entry.isIntersecting), { rootMargin: '100px 0px' }).observe(box);
}

function measureMarquee(): void {
  for (const row of rows) row.half = row.el.scrollWidth / 2;
}

function stepMarquee(dt: number, velocity: number): void {
  if (!marqueeOn) return;
  const push = Math.min(Math.abs(velocity) * 0.9, 60);
  const lean = Math.max(-7, Math.min(7, velocity * 0.12));
  rows.forEach((row, i) => {
    if (!row.half) return;
    row.x += row.dir * (dt * (i ? 0.035 : 0.06) + push * (i ? 0.5 : 1));
    if (row.x <= -row.half) row.x += row.half;
    if (row.x > 0) row.x -= row.half;
    row.el.style.transform = `translate3d(${row.x.toFixed(1)}px, 0, 0) skewX(${(lean * row.dir).toFixed(2)}deg)`;
  });
}

// --- Scroll-linked pieces ---------------------------------------------------

let heroInner: HTMLElement | null = null;
let progress: HTMLElement | null = null;
let words: HTMLElement[] = [];
let wordsBox: HTMLElement | null = null;
let litWords = -1;
let stack: HTMLElement | null = null;
let stackCards: HTMLElement[] = [];
let lastY = -1;

// Line icons that float beside the sections. Each one lags behind the page by
// its own depth and turns a little as it passes.
interface Mark {
  el: HTMLElement;
  section: HTMLElement;
  depth: number;
  turn: number;
}
let marks: Mark[] = [];

function stepMarks(vh: number): void {
  let section: HTMLElement | null = null;
  let top = 0;
  let shown = false;
  for (const mark of marks) {
    if (mark.section !== section) {
      section = mark.section;
      const rect = section.getBoundingClientRect();
      top = rect.top;
      shown = rect.bottom > -200 && rect.top < vh + 200;
    }
    if (!shown) continue;
    const centre = top + mark.el.offsetTop;
    const shift = (centre - vh / 2) * -mark.depth;
    mark.el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0) rotate(${(shift * mark.turn).toFixed(2)}deg)`;
  }
}

/** Photo cases pile up like a deck, as long as each one fits the screen. */
function measureStack(): void {
  if (!stack) return;
  stack.classList.remove('is-on');
  stack.style.removeProperty('--stack-h');
  stackCards.forEach((card) => (card.style.scale = ''));
  if (!desktop.matches || stackCards.length < 2) return;
  const tallest = Math.max(...stackCards.map((card) => card.offsetHeight));
  const open = stackCards.some((card) => card.querySelector('.case-more.is-open'));
  if (open || tallest > window.innerHeight - 150) return;
  stack.style.setProperty('--stack-h', `${tallest}px`);
  stack.classList.add('is-on');
}

/** Run a layout change and scroll by whatever it moved `el`, so `el` stays under the pointer. */
function keepInPlace(el: HTMLElement, change: () => void): void {
  const before = el.getBoundingClientRect().top;
  change();
  const delta = el.getBoundingClientRect().top - before;
  if (Math.abs(delta) > 1) {
    scrollTarget += delta;
    scrollPos += delta;
    window.scrollBy({ top: delta, behavior: 'instant' });
  }
  lastY = -1;
}

/** Scroll to where a card of the deck lies on top. Its own box cannot be asked: while stuck it reports the stuck place. */
function goToCard(index: number): void {
  if (!stack) return;
  const gap = parseFloat(getComputedStyle(stack).rowGap) || 0;
  let top = stack.getBoundingClientRect().top + window.scrollY;
  for (let i = 0; i < index; i++) top += stackCards[i].offsetHeight + gap;
  easing = false;
  window.scrollTo({ top: top - 84 - index * 16, behavior: 'smooth' });
}

function stepScrollLinked(): void {
  const y = window.scrollY;
  if (y === lastY) return;
  lastY = y;
  const vh = window.innerHeight;

  if (progress) {
    const max = root.scrollHeight - vh;
    progress.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max).toFixed(4) : 0})`;
  }

  stepMarks(vh);

  // The first screen sinks back and fades as the page leaves it.
  const out = Math.min(1, y / (vh * 0.9));
  if (heroField) heroField.scroll = out;
  if (heroInner && y < vh * 1.2) {
    heroInner.style.transform = `translate3d(0, ${(y * 0.22).toFixed(1)}px, 0)`;
    heroInner.style.opacity = String(Math.max(0, 1 - out * 1.15).toFixed(3));
  }

  // The opening paragraph of "About" lights up word by word as it rises.
  if (wordsBox && words.length) {
    const r = wordsBox.getBoundingClientRect();
    const p = (vh * 0.86 - r.top) / (vh * 0.46 + r.height * 0.5);
    const lit = Math.round(Math.max(0, Math.min(1, p)) * words.length);
    if (lit !== litWords) {
      litWords = lit;
      words.forEach((w, i) => w.classList.toggle('is-lit', i < lit));
    }
  }

  // A covered card of the deck steps back a little.
  if (stack?.classList.contains('is-on')) {
    stackCards.forEach((card, i) => {
      const next = stackCards[i + 1];
      if (!next) return;
      const a = card.getBoundingClientRect();
      const b = next.getBoundingClientRect();
      const covered = Math.max(0, Math.min(1, (a.bottom - b.top) / a.height));
      card.style.scale = (1 - covered * 0.05).toFixed(4);
    });
  }
}

// --- Headings ---------------------------------------------------------------
// Section headings rise word by word, once. A re-render shows them in place.

const shownTitles = new Set<string>();
const titleObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target as HTMLElement;
      titleObserver.unobserve(el);
      shownTitles.add(el.dataset.titleKey!);
      el.classList.add('is-in');
    }
  },
  { rootMargin: '0px 0px -10% 0px', threshold: 0.2 },
);

function splitTitle(el: HTMLElement): void {
  const text = el.textContent?.trim() ?? '';
  if (!text) return;
  el.innerHTML = `<span class="tw-wrap">${text
    .split(/\s+/)
    .map((word, i) => {
      const span = document.createElement('span');
      span.textContent = word;
      return `<span class="tw"><span class="tw-i" style="--i:${i}">${span.innerHTML}</span></span>`;
    })
    .join(' ')}</span>`;
  const key = `${el.closest('section, footer')?.id ?? ''}:${el.className}`;
  el.dataset.titleKey = key;
  if (shownTitles.has(key)) el.classList.add('is-in', 'is-still');
  else titleObserver.observe(el);
}

/** Wrap every word of a paragraph, keeping its inline markup. */
function splitWords(el: HTMLElement): HTMLElement[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  const out: HTMLElement[] = [];
  for (const node of texts) {
    const frag = document.createDocumentFragment();
    for (const part of (node.nodeValue ?? '').split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        frag.append(part);
        continue;
      }
      const span = document.createElement('span');
      span.className = 'w';
      span.textContent = part;
      frag.append(span);
      out.push(span);
    }
    node.replaceWith(frag);
  }
  return out;
}

// --- Theme switch -----------------------------------------------------------

/** The new theme opens as a circle from the button that was pressed. */
export function themeReveal(origin: HTMLElement, update: () => void): boolean {
  if (!on || !('startViewTransition' in document)) return false;
  const r = origin.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.classList.add('vt-theme');
  const transition = document.startViewTransition(() => {
    update();
    heroField?.recolor();
    ctaField?.recolor();
  });
  void transition.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
  void transition.finished.finally(() => root.classList.remove('vt-theme'));
  return true;
}

// --- Frame loop -------------------------------------------------------------

let lastFrame = 0;
let prevY = 0;
let velocity = 0;

function frame(now: number): void {
  if (!on) return;
  const dt = Math.min(64, now - (lastFrame || now));
  lastFrame = now;
  stepScroll();
  const y = window.scrollY;
  velocity += (y - prevY - velocity) * 0.2;
  prevY = y;
  stepScrollLinked();
  stepPointer();
  stepMarquee(dt, velocity);
  heroField?.frame(now);
  ctaField?.frame(now);
  requestAnimationFrame(frame);
}

// --- Public -----------------------------------------------------------------

/** Re-attach what lives inside the rendered sections. Runs after every render. */
export function armFx(): void {
  if (!on) return;
  const place = (field: Field | null, slot: string) => {
    const host = document.querySelector<HTMLElement>(`[data-fx-slot="${slot}"]`);
    if (field && host && field.el.parentElement !== host) host.append(field.el);
  };
  place(heroField, 'hero');
  place(ctaField, 'cta');

  document.querySelectorAll<HTMLElement>('.section-title, .cta-title').forEach((el) => {
    if (!el.querySelector('.tw-wrap')) splitTitle(el);
  });

  wordsBox = document.querySelector<HTMLElement>('[data-words]');
  if (wordsBox) {
    const existing = wordsBox.querySelectorAll<HTMLElement>('.w');
    words = existing.length ? [...existing] : splitWords(wordsBox);
    litWords = -1;
  }

  marks = [...document.querySelectorAll<HTMLElement>('.fx-mark')].map((el) => ({
    el,
    section: el.parentElement!,
    depth: Number(el.dataset.depth) || 0,
    turn: Number(el.dataset.turn) || 0,
  }));

  heroInner = document.querySelector<HTMLElement>('.hero-inner');
  stack = document.querySelector<HTMLElement>('.case-stack');
  stackCards = stack ? [...stack.querySelectorAll<HTMLElement>(':scope > .case')] : [];
  measureStack();
  lastY = -1;
}

export function initFx(opts: { marquee: string[] }): void {
  if (reduced.matches) return;
  on = true;
  root.classList.add('fx');
  progress = document.getElementById('fx-progress');

  const small = window.innerWidth < 768;
  heroField = createField({ scheme: 'auto', shift: -0.3, cols: small ? 90 : 220, rows: small ? 80 : 140 });
  ctaField = heroField ? createField({ scheme: 'dark', shift: -0.1, cols: small ? 80 : 180, rows: small ? 60 : 100 }) : null;
  if (heroField) root.classList.add('has-field');

  initMarquee(opts.marquee);
  if (finePointer.matches) {
    initPointer();
    window.addEventListener('wheel', onWheel, { passive: false });
  }
  window.addEventListener('scroll', () => {
    if (!easing) scrollTarget = scrollPos = window.scrollY;
  });
  window.addEventListener('resize', () => {
    measureMarquee();
    measureStack();
    lastY = -1;
  });
  desktop.addEventListener('change', measureStack);
  void document.fonts.ready.then(() => {
    measureMarquee();
    measureStack();
  });
  document.addEventListener('click', (e) => {
    const target = e.target as Element;
    // Opening a case's details changes its height, so the deck is measured again,
    // now and once the panel has finished opening. The card stays where it was.
    const card = target.closest('[data-action="details"]')?.closest<HTMLElement>('.case-stack > .case');
    if (card) {
      keepInPlace(card, measureStack);
      window.setTimeout(() => card.isConnected && keepInPlace(card, measureStack), 450);
      return;
    }
    // A link to a case of the deck goes to the place where that case is on top.
    const link = target.closest<HTMLAnchorElement>('a[href^="#project-"]');
    if (!link || !stack?.classList.contains('is-on')) return;
    const index = stackCards.findIndex((c) => c.id === link.hash.slice(1));
    if (index < 0) return;
    e.preventDefault();
    goToCard(index);
    history.pushState(null, '', link.hash);
  });
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    on = false;
    root.classList.remove('fx', 'has-field');
  });

  measureMarquee();
  requestAnimationFrame(frame);
}
