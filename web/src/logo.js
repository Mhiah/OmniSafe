// OmniSafe's logo, the Sliding O (Mia's choice, 2026-12-18): the O of the
// name as two halves sliding into place, everything moving into one safe.
// Drawn on a 24 x 24 grid in two planes, the right one lighter. Used by the
// page header (ui.jsx Logo) and by web/brand/make-images.mjs for the icons
// and the link-preview image, so they can't drift apart.
export const LOGO_PLANES = {
  front: 'M11.5 2.5a8 8 0 0 0 0 16z',
  back: 'M12.5 5.5a8 8 0 0 1 0 16z',
};
export const LOGO_BACK_OPACITY = 0.55;
export const LOGO_GREEN = '#0D6A4D';

/** The logo as an SVG string: the white mark on the rounded green square. */
export function logoSvg({ size = 64, radius = 14 } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">`
    + `<rect width="64" height="64" rx="${radius}" fill="${LOGO_GREEN}"/>`
    + '<svg x="14" y="14" width="36" height="36" viewBox="0 0 24 24">'
    + `<path fill="#FFFFFF" d="${LOGO_PLANES.front}"/>`
    + `<path fill="#FFFFFF" fill-opacity="${LOGO_BACK_OPACITY}" d="${LOGO_PLANES.back}"/>`
    + '</svg></svg>';
}
