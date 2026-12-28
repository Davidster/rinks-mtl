/**
 * The picture above a park's details, which shows where to look after clicking a dot: a
 * rink in the snow, in front of Mount Royal and downtown. It is the same for every park, but has
 * skaters if a rink is open. Otherwise it is evening, snow covers the ice, and there is a sign with an
 * X next to it.
 */

interface Skater {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly coat: string;
  /** Whether they skate to the left */
  readonly isLeft?: boolean;
}

const SKATERS: readonly Skater[] = [
  { x: 142, y: 86, scale: 0.8, coat: "#e2574c" },
  { x: 192, y: 100, scale: 1.05, coat: "#f2b134", isLeft: true },
  { x: 232, y: 87, scale: 0.8, coat: "#7b5ea7", isLeft: true },
  { x: 109, y: 103, scale: 1.05, coat: "#2477b3" },
];

/** Orange, like the accent in the logo (pages/logo.ts) */
const TUQUE = `<path d="M-0.9-21a2.9 2.9 0 0 1 5.8 0z" fill="#f2672a" /><circle cx="2" cy="-24.9" r="1.6" fill="#f2672a" />`;

const DAY = {
  sky: ["#4f9fd6", "#bfe1f5"],
  mountain: "#8fbcd9",
  city: "#74a6c9",
  windows: "#d9edf8",
  snow: "#e1edf7",
  hills: "#cddfee",
  ice: "#c9e6f6",
  boards: "#fff",
  boardsEdge: "#b7cbd9",
  tree: "#2f7d5b",
  brightest: "#fff", // The snowflakes, the cross, and the snow on the trees
};
// Little light and little color, so that it looks closed at a glance
const EVENING: typeof DAY = {
  sky: ["#2a4259", "#6b8295"],
  mountain: "#52697d",
  city: "#40576b",
  windows: "#cdb47c",
  snow: "#a7b6c3",
  hills: "#95a6b5",
  ice: "#b0bfcb", // Covered by snow
  boards: "#bac7d1",
  boardsEdge: "#62788a",
  tree: "#264d41",
  brightest: "#c3ced7",
};

function skaterSvg({ x, y, scale, coat, isLeft = false }: Skater): string {
  return `<g transform="translate(${x} ${y}) scale(${isLeft ? -scale : scale} ${scale})" fill="none" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="0" cy="0.6" rx="7" ry="1.4" fill="#9cc7e0" /><path d="M0-9L3.5-5 2.5-0.6M0-9L-3-5.5-7-3" stroke="#34495e" stroke-width="2.4" /><path d="M1-15.5L0-9.5" stroke="${coat}" stroke-width="5" /><path d="M1-15L5.5-12M1-15L-4-12.5" stroke="${coat}" stroke-width="2.2" /><circle cx="2" cy="-20.5" r="2.9" fill="#f3c9a5" />${TUQUE}</g>`;
}

function treeSvg(x: number, y: number, scale: number, colors: typeof DAY): string {
  return `<g transform="translate(${x} ${y}) scale(${scale})"><path d="M-2-5h4V1h-4z" fill="#6b5040" /><path d="M0-40L-9-24h5l-8 11h6l-8 9h28l-8-9h6L4-24h5z" fill="${colors.tree}" /><path d="M0-40L-5.5-30.2 -1.5-32 1.5-29.5 5.5-30.2zM-8-18.5L-12-13l5-1.5 3 1.5zM8-18.5L12-13l-5-1.5-3 1.5z" fill="${colors.brightest}" /></g>`;
}

/** A red X, painted on a board that leans a bit. It needs no words. */
const CLOSED_SIGN = `<g class="closed-sign"><g transform="rotate(5 322 118)"><path d="M316 60h9v58h-9z" fill="#64493a" /><path d="M318.5 88v30" stroke="#523b2d" stroke-width="1.2" /><rect x="294" y="36" width="54" height="42" rx="2.5" fill="#d8d4ca" /><path d="M294 50h54M294 64h54" stroke="#bdb6a8" stroke-width="1.2" /><path d="M306 44.5C314 52 324 61 336.5 70M336 43.5C327 51 317 60 305.5 71" fill="none" stroke="#b9352e" stroke-width="6.3" stroke-linecap="round" /><g fill="#7d776b"><circle cx="298" cy="40.5" r="1" /><circle cx="344" cy="40.5" r="1" /><circle cx="298" cy="74" r="1" /><circle cx="344" cy="74" r="1" /></g><path d="M291 38q3-6 10-5 7-4 14 0 8-3 14 0 6-3 11 0 8-1 11 5-4 4-9 0-6 4-12 0-7 4-13 0-6 4-12 0-7 5-14 0z" fill="#c3ced7" /></g><path d="M291 124c5-9 15-12 30-12s25 4 30 12z" fill="#bac7d1" /></g>`;

/** Marks that skates left on the ice */
const SKATE_MARKS = `<path d="M116 84q22-5 44 1M142 101q30 6 58-2M208 86q18 5 34-1M104 98q10 3 20 1M226 104q14 1 22-4M172 88q8 4 18 2" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" />`;

/** Snow that nobody has cleared off the ice */
const SNOWDRIFTS = `<g transform="translate(0.25 0) scale(0.925 1)"><path d="M92 90c20-9 44-8 66-2s52 6 74-1 40-5 56 2l9 16q3 7.5-7 7.5H89q-10 0-7-7.5z" fill="#c3ced7" /><path d="M100 104c24-7 48-4 70 0s60 4 84-2M128 90c16-4 30-3 44 0M214 92c14-3 26-4 40-1" fill="none" stroke="#93a8b8" stroke-width="2" stroke-linecap="round" /></g>`;

const SNOWFLAKES = [
  [10, 54],
  [66, 20],
  [118, 34],
  [137, 12],
  [171, 45],
  [214, 18],
  [230, 34],
  [297, 10],
  [352, 16],
  [96, 58],
  [238, 8],
  [190, 64],
  [-14, 22],
  [392, 40],
  [-70, 30],
  [440, 20],
  [-130, 12],
  [505, 44],
] as const;

/**
 * Draws the picture. The computers' sidebar shows its middle 380 units. The landscape goes on at the
 * sides, so that wider phones and tablets show more of it, rather than enlarge it and cut off its top.
 * @param isOpen - Whether any of the park's rinks is open
 */
export function parkPictureHtml(isOpen: boolean): string {
  const snow = SNOWFLAKES.map(([x, y], index) => {
    const radius = index % 3 === 0 ? 1.8 : 1.3;
    return `<circle cx="${x}" cy="${y}" r="${radius}" />`;
  }).join("");
  const colors = isOpen ? DAY : EVENING;
  const tree = (x: number, y: number, scale: number): string => treeSvg(x, y, scale, colors);
  const sideTrees = [
    ...[tree(-150, 95, 0.95), tree(-78, 86, 0.65), tree(-38, 99, 0.9)],
    ...[tree(418, 99, 0.9), tree(455, 86, 0.65), tree(530, 95, 0.95)],
  ];
  const trees = [tree(26, 96, 0.95), tree(52, 87, 0.65), tree(367, 90, 0.7), ...sideTrees].join("");
  // The sign is where the biggest tree on the right would be
  const scene = isOpen
    ? tree(316, 87, 0.65) + tree(341, 97, 1) + SKATERS.map(skaterSvg).join("")
    : CLOSED_SIGN;
  return `<svg class="park-picture" viewBox="0 0 380 124" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <defs><linearGradient id="park-sky" gradientUnits="userSpaceOnUse" x2="0" y2="124"><stop stop-color="${colors.sky[0]}" /><stop offset="0.75" stop-color="${colors.sky[1]}" /></linearGradient></defs>
    <path d="M-200-40h780v164h-780z" fill="url(#park-sky)" />
    <path d="M-200 78V72C-120 72-50 70 0 68 52 66 96 34 158 33c50 0 74 24 124 32l40 13z" fill="${colors.mountain}" />
    <path class="cross" d="M158 34V19M153.5 24h9" stroke="${colors.brightest}" stroke-width="2" />
    <path d="M208 80V58h9V48h13v10h5V38h15v14h5V30l8-9 8 9v26h6V42h16v18h5V50h13v12h6v-8h12v26z" fill="${colors.city}" />
    <path d="M238 43h9M238 48h9M238 53h9M258 35h10M258 41h10M258 47h10M280 48h10M280 54h10" stroke="${colors.windows}" stroke-width="1.5" stroke-dasharray="2 1.5" />
    <path d="M-200 78c60 4 140 6 200-2 50-8 110-5 180-3s140-6 200-1c70 6 140 4 200 3v49h-780z" fill="${colors.snow}" />
    <path d="M-200 92c80 6 140 8 200 3 30-4 56 4 70 29h-270zM580 94c-70-6-140-2-200-8-36-3-66 8-86 38h286z" fill="${colors.hills}" />
    ${trees}
    <path d="M100 74h152q12 0 17 9l12 22q5 11-9 11H80q-14 0-9-11l12-22q5-9 17-9z" fill="${colors.ice}" stroke="${colors.boards}" stroke-width="5" />
    ${isOpen ? SKATE_MARKS : SNOWDRIFTS}
    <path d="M100 71.5h152q12 0 17 9l12 22q5 11-9 11H80q-14 0-9-11l12-22q5-9 17-9z" fill="none" stroke="${colors.boardsEdge}" stroke-width="1" />
    <g fill="${colors.brightest}">${snow}</g>
    ${scene}
  </svg>`;
}
