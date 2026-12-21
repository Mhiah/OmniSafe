// OmniSafe's logo (Mia's own, 2026-12-21): two linked frames, one black and
// one green (the site's green; her picture's was orange), each passing over the other once. It is the browser tab and
// home-screen icon, and, without its white square, it stands in front of the
// name in the header of the landing page and the app (Mia, 2026-12-21).
// web/brand/make-images.mjs draws all three from here.
export const LOGO_BLACK = '#000000';
export const LOGO_GREEN = '#0D6A4D';

// Measured from her picture, in its pixels, from the middle of the black
// frame: half its height and width, its slant, its tight and wide corners,
// and how far down and right the green frame sits.
const H = 150, W = 171, SLANT = 0.665, TIGHT = 46.5, WIDE = 69, DX = 89, DY = 129.5;

const n = (x) => Number(x.toFixed(2));

/** A slanted frame with round corners, as an SVG path, centred on x, y. */
function frame(x, y) {
  const o = SLANT * H;
  const corners = [[x + W + o, y - H, TIGHT], [x + W - o, y + H, WIDE], [x - W - o, y + H, TIGHT], [x - W + o, y - H, WIDE]];
  const toward = ([ax, ay], [bx, by], by_) => { const d = Math.hypot(bx - ax, by - ay); return [n(ax + ((bx - ax) * by_) / d), n(ay + ((by - ay) * by_) / d)]; };
  return corners.map((c, i) => {
    const before = corners.at(i - 1), after = corners[(i + 1) % 4];
    const u = Math.atan2(before[1] - c[1], before[0] - c[0]) - Math.atan2(after[1] - c[1], after[0] - c[0]);
    const cut = c[2] / Math.tan(Math.abs(Math.atan2(Math.sin(u), Math.cos(u))) / 2);
    return `${i ? 'L' : 'M'}${toward(c, before, cut)}A${c[2]} ${c[2]} 0 0 1 ${toward(c, after, cut)}`;
  }).join('') + 'z';
}

/**
 * The logo as an SVG string, on a white square so the black frame shows on a
 * dark tab bar (background null: none). line and gap are in her picture's pixels: 18 and 12 are the
 * picture's own; the tab icon needs heavier ones to be seen at 16 pixels.
 */
export function logoSvg({ size = 64, side = 640, line = 18, gap = 12, background = '#FFFFFF' } = {}) {
  const all = `M-999-999H999V999H-999z`;
  const band = (y, x, w) => `M${x} ${n(y - line / 2 - gap)}h${w}v${n(line + 2 * gap)}h-${w}z`;
  const clip = (id, d) => `<clipPath id="${id}"><path clip-rule="evenodd" d="${all}${d}"/></clipPath>`;
  const stroke = (id, colour, x, y) => `<path clip-path="url(#${id})" stroke="${colour}" d="${frame(x, y)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(DX / 2 - side / 2)} ${n(DY / 2 - side / 2)} ${side} ${side}" width="${size}" height="${size}">`
    + clip('k', band(DY - H, 90, 180)) + clip('o', band(H, DX - 270, 180))
    + (background ? `<path fill="${background}" d="${all}"/>` : '')
    + `<g fill="none" stroke-width="${line}">${stroke('k', LOGO_BLACK, 0, 0)}${stroke('o', LOGO_GREEN, DX, DY)}</g></svg>`;
}

/** The tab icon: the same drawing with heavier lines, filling its square. */
export const tabIconSvg = () => logoSvg({ side: 660, line: 44, gap: 24 });

/** The header's logo (web/logo.svg): the tab icon's drawing with no background. */
export const markSvg = () => logoSvg({ size: 28, side: 660, line: 44, gap: 24, background: null });
