import { icon, type IconName } from '../icons';

type Place = 'projects' | 'about' | 'services' | 'process' | 'stack';

interface Mark {
  icon: IconName;
  /** Horizontal position: a margin, or a distance in from an edge of the content column. */
  x: 'left' | 'right' | { fromLeft: number } | { fromRight: number };
  /** Vertical position: percent of the section's height, or pixels from its top. */
  y: number | { px: number };
  size: number;
  /** How far the mark lags behind the page per pixel scrolled. */
  depth: number;
  /** Degrees turned per pixel of that lag. */
  turn: number;
  accent?: boolean;
}

// Symbols of the work: code, servers, data, payments, messengers. Every section
// after the first screen has a few, large and faint. Most hang in the page
// margins; where a section has empty room of its own (beside a heading, under
// the process intro) a pair sits there instead.
const marksBySection: Record<Place, Mark[]> = {
  projects: [
    { icon: 'codeXml', x: { fromRight: 64 }, y: { px: 120 }, size: 96, depth: 0.1, turn: -0.12 },
    { icon: 'database', x: { fromRight: 214 }, y: { px: 150 }, size: 60, depth: 0.2, turn: 0.1, accent: true },
    { icon: 'server', x: 'left', y: 30, size: 76, depth: 0.16, turn: 0.06 },
    { icon: 'braces', x: 'right', y: 56, size: 68, depth: 0.24, turn: -0.08 },
    { icon: 'bot', x: 'left', y: 84, size: 92, depth: 0.14, turn: -0.05 },
  ],
  about: [
    { icon: 'cloud', x: 'right', y: 24, size: 100, depth: 0.18, turn: 0.05 },
    { icon: 'cpu', x: 'left', y: 72, size: 80, depth: 0.26, turn: -0.07, accent: true },
  ],
  services: [
    { icon: 'globe', x: 'right', y: 14, size: 104, depth: 0.14, turn: 0.06 },
    { icon: 'send', x: 'left', y: 46, size: 72, depth: 0.24, turn: 0.1, accent: true },
    { icon: 'creditCard', x: 'right', y: 80, size: 76, depth: 0.2, turn: -0.08 },
  ],
  process: [
    { icon: 'gitBranch', x: { fromLeft: 76 }, y: 68, size: 100, depth: 0.12, turn: 0.08 },
    { icon: 'workflow', x: { fromLeft: 214 }, y: 82, size: 60, depth: 0.22, turn: -0.1, accent: true },
  ],
  stack: [
    { icon: 'terminal', x: { fromRight: 64 }, y: { px: 116 }, size: 92, depth: 0.1, turn: -0.1 },
    { icon: 'layers', x: { fromRight: 206 }, y: { px: 132 }, size: 60, depth: 0.2, turn: 0.1, accent: true },
  ],
};

function left(x: Mark['x']): string {
  if (x === 'left') return 'var(--edge)';
  if (x === 'right') return 'calc(100% - var(--edge))';
  return 'fromLeft' in x ? `calc(var(--cl) + ${x.fromLeft}px)` : `calc(var(--cr) - ${x.fromRight}px)`;
}

/** The floating marks of one section. They go first in the section, behind its content. */
export function marks(place: Place): string {
  return marksBySection[place]
    .map((m, i) => {
      const top = typeof m.y === 'number' ? `${m.y}%` : `${m.y.px}px`;
      const inset = typeof m.x === 'object';
      return `<span class="fx-mark${m.accent ? ' is-accent' : ''}${inset ? ' is-inset' : ''}" style="left:${left(m.x)}; top:${top}; --sway:${7 + ((i * 3) % 5)}s; --lag:-${i * 1.7}s; --depth:${m.depth}; --turn:${m.turn}" data-depth="${m.depth}" data-turn="${m.turn}" aria-hidden="true"><span class="fx-mark-i">${icon(m.icon, m.size, 1)}</span></span>`;
    })
    .join('');
}
