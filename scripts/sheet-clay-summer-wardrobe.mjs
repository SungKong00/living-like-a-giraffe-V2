/** Compose project-rendered PNGs, not illustrations, into the wardrobe contact sheets. */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const [dir] = process.argv.slice(2);
if (!dir)
  throw Error("Pass the folder created by render-clay-summer-wardrobe.py");

const looks = [
  {
    id: "cherry-camp",
    en: "Cherry Camp",
    top: "체리 링거 반팔",
    bottom: "캠프 롤업 반바지",
    ink: "#803B42",
    paper: "#F3E8D9",
    mood: "01  /  FIELD",
  },
  {
    id: "sorbet-run",
    en: "Sorbet Run",
    top: "소르베 배색 반팔",
    bottom: "코랄 러닝 반바지",
    ink: "#973E3F",
    paper: "#F3E1DA",
    mood: "02  /  SPORT",
  },
  {
    id: "marina-dock",
    en: "Marina Dock",
    top: "마리나 줄무늬 반팔",
    bottom: "항구 작업 반바지",
    ink: "#385C68",
    paper: "#DFE8E8",
    mood: "03  /  PORT",
  },
];
const width = 1500;
const start = 193;
const bx = (i) => 56 + 470 * i;
const out = (name) => path.join(dir, name);
const body = (x, y, content, options = "") =>
  `<text x="${x}" y="${y}" ${options}>${content}</text>`;
const korean =
  'font-family="Apple SD Gothic Neo, Noto Sans CJK KR, sans-serif"';
const heading = 'font-family="Georgia, serif" font-weight="400"';
const svg = (h, content) =>
  Buffer.from(
    `<svg width="${width}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#FAF7F0"/>${content}</svg>`,
  );
async function photo(file, x, y, w, h) {
  const input = await sharp(await fs.readFile(out(file + ".png")))
    .trim({ background: "#00000000", threshold: 10 })
    .resize(w, h, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  return { input, left: x, top: y };
}
const intro = (right, title, note) =>
  [
    body(
      56,
      63,
      "LIVING LIKE A GIRAFFE",
      'font-family="sans-serif" font-size="16" letter-spacing="5" fill="#5C5C49"',
    ),
    body(
      1444,
      63,
      right,
      'font-family="sans-serif" text-anchor="end" font-size="16" letter-spacing="4" fill="#686454"',
    ),
    body(53, 133, title, `${heading} font-size="62" fill="#222820"`),
    body(57, 166, note, `${korean} font-size="19" fill="#686454"`),
  ].join("");
let panel = intro(
  "CLAY WARDROBE  /  SUMMER",
  "The Warm Days Edit",
  "반팔과 반바지 6종 · 기본 자세의 앞·뒤와 옷감 디테일",
);
const shots = [];
for (const [i, l] of looks.entries()) {
  const x = bx(i);
  panel += `<rect x="${x}" y="${start}" width="448" height="830" rx="18" fill="${l.paper}"/>`;
  panel += body(
    x + 24,
    228,
    l.mood,
    `font-family="sans-serif" font-size="14" font-weight="700" letter-spacing="3" fill="${l.ink}"`,
  );
  panel += body(x + 24, 272, l.en, `${heading} font-size="42" fill="#282821"`);
  panel += body(
    x + 25,
    303,
    l.top + " × " + l.bottom,
    `${korean} font-size="19" fill="#555347"`,
  );
  panel += `<path d="M${x + 24} 327h400" stroke="${l.ink}" stroke-opacity=".25"/>`;
  panel += body(
    x + 125,
    695,
    "FRONT",
    'font-family="sans-serif" text-anchor="middle" font-size="12" letter-spacing="3" fill="#65604F"',
  );
  panel += body(
    x + 321,
    695,
    "BACK",
    'font-family="sans-serif" text-anchor="middle" font-size="12" letter-spacing="3" fill="#65604F"',
  );
  panel += `<rect x="${x + 24}" y="723" width="400" height="270" rx="13" fill="#FAF7F0" fill-opacity=".54"/>`;
  panel += body(
    x + 42,
    754,
    "DETAIL",
    'font-family="sans-serif" font-size="12" letter-spacing="3" fill="#65604F"',
  );
  shots.push(await photo(l.id + "-front", x + 19, 332, 208, 352));
  shots.push(await photo(l.id + "-back", x + 219, 332, 208, 352));
  shots.push(await photo(l.id + "-detail", x + 106, 730, 239, 251));
}
await sharp(svg(1082, panel))
  .composite(shots)
  .png()
  .toFile(out("clay-summer-lookbook.png"));

let motion = intro(
  "CLAY WARDROBE  /  MOTION QA",
  "Made to Move",
  "실제 기린 리그 · Kimodo 걷기와 발굽 인사",
);
const motionShots = [];
for (const [i, l] of looks.entries()) {
  const x = bx(i);
  motion += `<rect x="${x}" y="${start}" width="448" height="490" rx="18" fill="${l.paper}"/>`;
  motion += body(x + 24, 238, l.en, `${heading} font-size="33" fill="#282821"`);
  motion += body(
    x + 111,
    650,
    "WALK",
    'font-family="sans-serif" text-anchor="middle" font-size="12" letter-spacing="3" fill="#65604F"',
  );
  motion += body(
    x + 336,
    650,
    "WAVE",
    'font-family="sans-serif" text-anchor="middle" font-size="12" letter-spacing="3" fill="#65604F"',
  );
  motionShots.push(await photo(l.id + "-walk", x + 7, 256, 218, 375));
  motionShots.push(await photo(l.id + "-wave", x + 221, 256, 218, 375));
}
await sharp(svg(730, motion))
  .composite(motionShots)
  .png()
  .toFile(out("clay-summer-motion-qa.png"));
