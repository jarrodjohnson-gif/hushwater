// Every drawing in the game, made from shapes. Rooms are 100 units from centre to corner.
export const COLORS = ['#ffd04a', '#6fcf7c', '#ff7a5c', '#9dbbff'];
const FLOOR = { landing: '#f6ead6', vault: '#ffd9ef', spring: '#cfeee8', moss: '#cfdba8', chimes: '#ecd3a0', peddler: '#f0c5a6' };
export const hex = r => Array.from({ length: 6 }, (_, i) => { const a = (i * 60 - 30) * Math.PI / 180; return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`; }).join(' ');
const pearl = (x, y) => `<circle cx="${x}" cy="${y}" r="9" fill="#fff" stroke="#8d7f86" stroke-width="3"/><circle cx="${x - 3}" cy="${y - 3}" r="2.5" fill="#d9c4d6"/>`;
export const gem = v => `<path d="M-24-8L-12-26H12L24-8L0 26Z" fill="#ff7fc4" stroke="#7c1f55" stroke-width="4" stroke-linejoin="round"/><path d="M-24-8H24M-12-26L-6-8L0 26L6-8L12-26" fill="none" stroke="#7c1f55" stroke-width="2.5"/>${v ? `<text y="58" text-anchor="middle" font-family="Rakkas,serif" font-size="38" fill="#ffd9ef" stroke="#3b0d28" stroke-width="7" paint-order="stroke">${v}</text>` : ''}`;
const ICON = {
  pearls: (r) => r.used ? '' : [[-14, 6], [12, 9], [0, -10], [22, -8]].slice(0, r.n + 1).map(p => pearl(...p)).join(''),
  chest: r => `<g stroke="#3d2718" stroke-width="4" stroke-linejoin="round"><path d="M-26-2H26V22H-26Z" fill="#a8683a"/><path d="${r.used ? 'M-26-6L-20-28H32L26-6Z' : 'M-26-2Q-26-22 0-22T26-2Z'}" fill="${r.used ? '#7a4a28' : '#c4824c'}"/><path d="M-5-4H5V8H-5Z" fill="#f3d27a"/></g>`,
  spring: () => `<circle r="24" fill="#4fb6b4" stroke="#2b7f82" stroke-width="5"/><path d="M-12 2q6-7 12 0t12 0M-8-9q4-5 8 0t8 0" stroke="#eafffb" stroke-width="4" fill="none"/>`,
  chimes: () => `<path d="M-28-24H28" stroke="#5a4020" stroke-width="6" stroke-linecap="round"/>${[-20, -7, 7, 20].map((x, i) => `<path d="M${x}-22V${[10, 20, 14, 24][i]}" stroke="#b07d1f" stroke-width="7" stroke-linecap="round"/>`).join('')}`,
  moss: () => [[-14, 4, 14], [10, 8, 17], [2, -10, 13]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#6b8f3c" stroke="#48662a" stroke-width="3"/>`).join(''),
  peddler: () => `<path d="M-28-6L-20-26H20L28-6Z" fill="#c8452f" stroke="#5b1d14" stroke-width="4"/><path d="M-9-26L-12-6M9-26L12-6" stroke="#fbe6cf" stroke-width="7"/><path d="M-24-4V24M24-4V24M-26 10H26" stroke="#5a3a24" stroke-width="5"/>`,
  landing: () => `<path d="M-30 6H30L20 24H-20Z" fill="#8a5434" stroke="#40240f" stroke-width="4"/><path d="M0 6V-28L22-2H0" fill="#fff" stroke="#40240f" stroke-width="4" stroke-linejoin="round"/>`,
  vault: () => '', plain: () => '',
};
const EDGE = d => { const a = d * Math.PI / 3; return [86.6 * Math.cos(a), 86.6 * Math.sin(a)]; };
export function room(r, wet) {
  const f = FLOOR[r.kind] ?? '#e2d3bd', lines = r.doors.map(d => { const [x, y] = EDGE(d); return `M0 0L${x.toFixed(1)} ${y.toFixed(1)}`; }).join('');
  return `<polygon points="${hex(97)}" fill="#5d5357" stroke="#352e33" stroke-width="5"/><path d="${lines}" stroke="#352e33" stroke-width="50"/><circle r="56" fill="#352e33"/><path d="${lines}" stroke="${f}" stroke-width="40"/><circle r="51" fill="${f}"/><path d="M-34 18l14 6M20-36l12 8M-12-40l-10 6" stroke="#0002" stroke-width="4" stroke-linecap="round"/>${ICON[r.kind]?.(r) ?? ''}${wet ? `<polygon points="${hex(97)}" fill="#1689a0" opacity=".62"/><path d="M-60-30q15-14 30 0t30 0t30 0M-62 34q15-14 30 0t30 0t30 0" stroke="#dffaf6" stroke-width="5" fill="none" opacity=".7"/>` : ''}`;
}
export const thief = (c, relic) => `<g class="bob"><ellipse cy="26" rx="20" ry="7" fill="#0006"/><path d="M-20 24Q-22-4-9-18Q0-36 9-18Q22-4 20 24Z" fill="${c}" stroke="#16201f" stroke-width="5" stroke-linejoin="round"/><ellipse cy="-9" rx="9" ry="10" fill="#16201f"/><circle cx="-3.5" cy="-9" r="2.4" fill="#fff"/><circle cx="4" cy="-9" r="2.4" fill="#fff"/>${relic ? `<g transform="translate(20 6) scale(.55)">${gem()}</g>` : ''}</g>`;
// The Listener: a pale spiral shell on thin legs, with one long feeler. No eyes.
export const listener = () => `<g class="bob"><path d="M-30 14L-46 38M-14 22L-20 44M14 22L22 44M30 12L48 36M-34 2L-54 14M34 0L56 10" stroke="#2a1b30" stroke-width="6" stroke-linecap="round"/><circle r="34" fill="#f4eef0" stroke="#2a1b30" stroke-width="6"/><path d="M0 0c6-6 14 2 8 10s-24 4-22-10S6-24 20-12s8 34-12 36" fill="none" stroke="#a07893" stroke-width="6" stroke-linecap="round"/><path d="M-20-28Q-34-56-14-62" fill="none" stroke="#2a1b30" stroke-width="5" stroke-linecap="round"/><circle cx="-13" cy="-62" r="6" fill="#ff7fc4"/></g>`;
export function scene() {
  const arch = (x, y, w, h, c) => `<path d="M${x} ${y + h}V${y + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${y + h}h${-w * .22}V${y + w / 2}a${w * .28} ${w * .28} 0 0 0 ${-w * .56} 0V${y + h}Z" fill="${c}"/>`;
  return `<rect width="400" height="230" fill="#17636b"/><circle cx="200" cy="60" r="120" fill="#23818a"/><circle cx="200" cy="60" r="70" fill="#3aa2a5"/>${arch(10, 60, 70, 170, '#125059')}${arch(320, 50, 76, 180, '#125059')}${arch(86, 34, 92, 196, '#0f434b')}${arch(222, 34, 92, 196, '#0f434b')}
  <path d="M150 230V168H250V230Z" fill="#e2d3bd"/><path d="M142 158H258V172H142Z" fill="#f6ead6"/><g transform="translate(200 122) scale(1.15)">${gem()}</g>
  <g transform="translate(112 178) scale(1.25)">${thief(COLORS[0])}</g><g transform="translate(288 178) scale(1.25)">${thief(COLORS[2])}</g><g transform="translate(200 38) scale(.62) rotate(180)">${listener()}</g>
  <path d="M0 206q12-10 25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0V230H0Z" fill="#1689a0" opacity=".85"/>`;
}
