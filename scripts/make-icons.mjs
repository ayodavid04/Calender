// Generates the app icons in public/icons. Run: node scripts/make-icons.mjs
import sharp from "sharp";

const tile = (size, pad = 0) => {
  const r = size * 0.22;
  const inner = size - pad * 2;
  const s = inner / 100;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${pad ? 0 : r}" fill="#4f46e5"/>
  <g transform="translate(${pad} ${pad}) scale(${s})" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <rect x="22" y="26" width="56" height="52" rx="9" stroke-width="6"/>
    <path d="M22 41h56" stroke-width="6"/>
    <path d="M36 19v13M64 19v13" stroke-width="6"/>
    <path d="m38 59 8 8 16-16" stroke-width="7"/>
  </g>
</svg>`;
};

const badge = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
  <rect x="22" y="26" width="56" height="52" rx="9" stroke-width="7"/><path d="m38 57 8 8 16-16" stroke-width="8"/></svg>`;

const out = [
  ["icon-192.png", tile(192)],
  ["icon-512.png", tile(512)],
  ["maskable-512.png", tile(512, 80)],
  ["apple-touch-icon.png", tile(180, 18)],
  ["badge-72.png", badge],
];
for (const [name, svg] of out) await sharp(Buffer.from(svg)).png().toFile(`public/icons/${name}`);
await sharp(Buffer.from(tile(64))).png().toFile("src/app/icon.png");
console.log("icons done");
