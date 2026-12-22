/*
 * Tubotì - genera le scenette che coprono la pubblicità (web/common/ad/*.svg).
 * In ognuna il piccione di Tubotì si alza dalla TV, vola su un "bersaglio" della pubblicità e...
 * splat! Poi torna sulla TV. La TV ne sceglie una a caso ogni volta (vedi AD_SCENES in web/tv/app.js).
 * Uso: node tools/make-ad-scenes.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const BASE = { x: 108, y: 397 }; // piedi del piccione seduto sulla TV
const FONT = 'font-family="Arial Black, Arial, sans-serif" font-weight="900"';

function star(x, y, s, cls) {
  return `<path class="spark${cls ? " " + cls : ""}" transform="translate(${x},${y}) scale(${s})" d="M0 -14 l5 9 9 5 -9 5 -5 9 -5 -9 -9 -5 9 -5 Z" fill="#f4b860" stroke="#33333f" stroke-width="1.5"/>`;
}

const PIGEON = `
      <g transform="scale(1.15)" stroke="#33333f" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-10 -4 L-10 2 M-16 3 L-4 2 M10 -4 L10 2 M4 2 L16 3" fill="none" stroke="#ff9f1c"/>
        <path d="M-27 -30 Q-27 -60 0 -60 Q27 -60 27 -30 Q26 -2 0 -1 Q-26 -2 -27 -30 Z" fill="#a9b3c6"/>
        <g class="wing wl"><path d="M-25 -40 Q-48 -22 -20 -3 Q-13 -19 -16 -38 Z" fill="#7d889f"/></g>
        <g class="wing wr"><path d="M25 -40 Q48 -22 20 -3 Q13 -19 16 -38 Z" fill="#7d889f"/></g>
        <path d="M-17 -52 Q0 -62 17 -52 Q0 -40 -17 -52 Z" fill="#5fb08a"/>
        <path d="M-11 -49 Q0 -54 11 -49 Q0 -44 -11 -49 Z" fill="#9a6fc0" stroke="none"/>
        <circle cx="0" cy="-72" r="17" fill="#a9b3c6"/>
        <circle cx="-7" cy="-75" r="5" fill="#fff" stroke-width="2"/>
        <circle cx="7" cy="-75" r="5" fill="#fff" stroke-width="2"/>
        <circle cx="-6.5" cy="-74" r="2.3" fill="#222" stroke="none"/>
        <circle cx="7.5" cy="-74" r="2.3" fill="#222" stroke="none"/>
        <circle cx="-13" cy="-65" r="3" fill="#ff9db0" stroke="none"/>
        <circle cx="13" cy="-65" r="3" fill="#ff9db0" stroke="none"/>
        <path d="M-4 -68 L4 -68 L0 -60 Z" fill="#ff9f1c" stroke-width="2.5"/>
      </g>`;

const TV = `
  <g transform="translate(70,330) scale(.55)" stroke="#33333f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
    <path d="M142 122 L86 18 M142 122 L208 24" fill="none" stroke="#4a4a4a" stroke-width="9"/>
    <circle cx="86" cy="16" r="11" fill="#4a4a4a"/>
    <circle cx="208" cy="22" r="11" fill="#4a4a4a"/>
    <path d="M42 342 L34 360 M246 342 L254 360" fill="none" stroke-width="10"/>
    <path d="M108 126 Q142 86 176 126 Z" fill="#4a4a4a"/>
    <path d="M0 142 Q-4 124 16 122 L266 118 Q286 120 284 142 L290 320 Q288 342 268 342 L20 345 Q-2 344 0 322 Z" fill="#ff0033"/>
    <path d="M32 152 L210 149 Q226 151 225 168 L228 300 Q227 315 211 314 L33 317 Q18 316 19 300 L18 167 Q18 152 32 152 Z" fill="#fff6e9"/>
    <path d="M92 188 L92 278 L170 233 Z" fill="#ff9f1c"/>
    <circle cx="258" cy="190" r="14" fill="#ffd23f"/>
    <circle cx="258" cy="236" r="14" fill="#ffd23f"/>
  </g>`;

/**
 * @param {object} s  name, title, body (SVG del bersaglio), hover {x,y} (piedi del piccione sopra il
 *                    bersaglio), hit (y dove cade la cacchina), huh {x,y} (fumetto "?!"), extra (SVG sopra)
 */
function scene(s) {
  const dx = s.hover.x - BASE.x, dy = s.hover.y - BASE.y;
  const p1 = `${Math.round(dx * 0.36)}px, ${Math.round(Math.min(dy, -60) - 50)}px`;
  const p2 = `${Math.round(dx * 0.97)}px, ${Math.round(dy - 18)}px`;
  const p3 = `${Math.round(dx * 0.56)}px, ${Math.round(Math.min(dy, -60) - 80)}px`;
  const fall = s.hit - (s.hover.y + 10);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">
  <title>Tubotì: il piccione e la pubblicità (${s.title})</title>
  <!-- Generato da tools/make-ad-scenes.js: non modificare a mano. -->
  <style>
    .pg { animation: fly 7s ease-in-out infinite; }
    .wing { animation: flap .32s ease-in-out infinite alternate; }
    .wl { transform-origin: -20px -40px; }
    .wr { transform-origin: 20px -40px; }
    .drop { opacity: 0; animation: drop 7s linear infinite; }
    .splat { opacity: 0; animation: splat 7s ease-out infinite; }
    .huh { opacity: 0; animation: huh 7s ease-out infinite; }
    .shout { animation: shout 7s ease-in-out infinite; }
    .spark { animation: twinkle 1.1s ease-in-out infinite alternate; }
    .spark.b { animation-delay: .5s; }
    .bob { animation: bob 2.4s ease-in-out infinite; }
    .drift { animation: drift 7s ease-in-out infinite; }
    @keyframes fly {
      0%, 12% { transform: translate(0px, 0px); }
      24% { transform: translate(${p1}); }
      36% { transform: translate(${p2}); }
      40%, 58% { transform: translate(${dx}px, ${dy}px); }
      70% { transform: translate(${p3}); }
      85%, 100% { transform: translate(0px, 0px); }
    }
    @keyframes flap { from { transform: scaleY(1); } to { transform: scaleY(.35); } }
    @keyframes drop {
      0%, 44% { opacity: 0; transform: translateY(0px); }
      45% { opacity: 1; transform: translateY(0px); }
      52% { opacity: 1; transform: translateY(${fall}px); }
      53%, 100% { opacity: 0; transform: translateY(${fall}px); }
    }
    @keyframes splat {
      0%, 52% { opacity: 0; transform: scale(.2); }
      55% { opacity: 1; transform: scale(1.15); }
      58%, 92% { opacity: 1; transform: scale(1); }
      100% { opacity: 0; transform: scale(1); }
    }
    @keyframes huh {
      0%, 55% { opacity: 0; transform: translateY(10px); }
      60%, 88% { opacity: 1; transform: translateY(0px); }
      95%, 100% { opacity: 0; transform: translateY(0px); }
    }
    @keyframes shout { 0%, 50% { opacity: 1; } 54%, 92% { opacity: 0; } 100% { opacity: 1; } }
    @keyframes twinkle { from { opacity: .25; } to { opacity: 1; } }
    @keyframes bob { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-4px); } }
    @keyframes drift { 0%, 100% { transform: translateX(0px); } 50% { transform: translateX(-10px); } }
  </style>
  <ellipse cx="480" cy="505" rx="470" ry="26" fill="#e3ece1"/>
${TV}
${s.body}
  <g transform="translate(${s.hover.x},${s.hover.y + 10})">
    <g class="drop">
      <path d="M0 -10 Q8 0 7 6 Q6 13 0 13 Q-6 13 -7 6 Q-8 0 0 -10 Z" fill="#fffdf6" stroke="#8a7a66" stroke-width="2.5"/>
    </g>
  </g>
  <g transform="translate(${s.hover.x},${s.hit})">
    <g class="splat">
      <path d="M-24 2 Q-26 -10 -14 -10 Q-12 -20 0 -18 Q10 -26 18 -14 Q30 -14 26 -2 Q32 6 20 8 Q10 14 0 9 Q-12 14 -20 8 Q-30 8 -24 2 Z" fill="#fffdf6" stroke="#8a7a66" stroke-width="3"/>
      <circle cx="-6" cy="-6" r="3" fill="#d9cdb8"/>
      <circle cx="9" cy="-3" r="2.5" fill="#d9cdb8"/>
      <path d="M-34 -18 L-42 -26 M34 -18 L42 -26 M0 -30 L0 -40" stroke="#ff9f1c" stroke-width="4" stroke-linecap="round"/>
    </g>
  </g>
  <g transform="translate(${s.huh.x},${s.huh.y})">
    <g class="huh">
      <path d="M14 18 L32 36 L4 24 Z" fill="#fff" stroke="#33333f" stroke-width="4" stroke-linejoin="round"/>
      <circle r="24" fill="#fff" stroke="#33333f" stroke-width="4"/>
      <text y="10" text-anchor="middle" ${FONT} font-size="26" fill="#e0002b">?!</text>
    </g>
  </g>
${s.extra || ""}
  <g transform="translate(${BASE.x},${BASE.y})">
    <g class="pg">${PIGEON}
    </g>
  </g>
</svg>
`;
}

const SCENES = [];

// 1. Venditori col cartellone "SUPER OFFERTA!"
SCENES.push({
  name: "venditori", title: "venditori", hover: { x: 600, y: 180 }, hit: 272, huh: { x: 530, y: 236 },
  body: `
  <g stroke="#33333f" stroke-width="5" stroke-linejoin="round">
    <path d="M735 172 L735 300 M885 172 L885 300" stroke="#8a5a2b" stroke-width="10" stroke-linecap="round"/>
    <rect x="690" y="60" width="240" height="118" rx="14" fill="#ffd23f"/>
    <rect x="702" y="72" width="216" height="94" rx="10" fill="#fff" stroke-width="4"/>
  </g>
  <text x="810" y="110" text-anchor="middle" ${FONT} font-size="30" fill="#e0002b">SUPER</text>
  <text x="810" y="148" text-anchor="middle" ${FONT} font-size="30" fill="#e0002b">OFFERTA!</text>
  ${star(684, 84, 1)} ${star(944, 162, .8, "b")}
  <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <path d="M572 486 L576 430 M628 486 L624 430" stroke-width="12" stroke="#2f3b66"/>
    <path d="M556 340 Q600 322 644 340 L652 440 L548 440 Z" fill="#3a5bd9"/>
    <path d="M586 336 L600 362 L614 336 Z" fill="#fff"/>
    <path d="M600 344 L594 378 L600 392 L606 378 Z" fill="#e0002b" stroke-width="3"/>
    <circle cx="600" cy="300" r="30" fill="#f6c9a0"/>
    <path d="M572 290 Q574 262 600 264 Q628 262 630 290 Q616 278 600 280 Q584 278 572 290 Z" fill="#6b3f1f"/>
    <circle cx="590" cy="298" r="3.5" fill="#222" stroke="none"/>
    <circle cx="611" cy="298" r="3.5" fill="#222" stroke="none"/>
    <path d="M586 312 Q600 326 615 312" fill="#fff" stroke-width="3"/>
    <path d="M644 352 Q672 340 676 318" fill="none" stroke="#3a5bd9" stroke-width="14"/>
    <path d="M668 312 L700 288 L712 330 L676 326 Z" fill="#f2f2f2"/>
    <path d="M700 288 L712 330" stroke-width="6"/>
    <path d="M548 352 Q530 380 548 408" fill="none" stroke="#3a5bd9" stroke-width="14"/>
  </g>
  <g class="shout" stroke="#e0002b" stroke-width="5" stroke-linecap="round" fill="none">
    <path d="M722 296 L744 284 M726 312 L752 310 M722 328 L744 338"/>
  </g>
  <g class="bob">
    <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
      <path d="M800 486 L804 440 M840 486 L836 440" stroke-width="11" stroke="#7a2d6b"/>
      <path d="M782 346 Q820 330 858 346 L872 446 L768 446 Z" fill="#e85aa8"/>
      <circle cx="820" cy="306" r="29" fill="#e0a77a"/>
      <path d="M790 304 Q788 268 820 268 Q852 268 850 304 Q858 330 846 344 Q850 300 820 290 Q790 300 794 344 Q782 330 790 304 Z" fill="#f0b429"/>
      <circle cx="810" cy="304" r="3.5" fill="#222" stroke="none"/>
      <circle cx="831" cy="304" r="3.5" fill="#222" stroke="none"/>
      <path d="M807 317 Q820 330 834 317" fill="#fff" stroke-width="3"/>
      <rect x="788" y="368" width="64" height="52" rx="6" fill="#2fd0c0"/>
      <path d="M788 384 L852 384" stroke-width="3"/>
      <path d="M776 380 Q770 396 790 402 M864 380 Q870 396 850 402" fill="none" stroke="#e85aa8" stroke-width="12"/>
    </g>
    <text x="820" y="412" text-anchor="middle" ${FONT} font-size="13" fill="#fff">NUOVO!</text>
  </g>`
});

// 2. Salone delle auto in "SALDI!"
function car(x, y, s, color) {
  return `<g transform="translate(${x},${y}) scale(${s})" stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <path d="M0 80 L0 52 Q2 32 30 30 L58 28 Q80 0 120 0 L150 2 Q178 4 192 30 L212 36 Q228 40 228 60 L228 80 Z" fill="${color}"/>
    <path d="M72 28 Q88 10 118 10 L128 10 L128 28 Z M138 10 L150 11 Q166 14 176 28 L138 28 Z" fill="#d8eefc" stroke-width="3"/>
    <path d="M216 50 L228 52" stroke="#ffd23f" stroke-width="7"/>
    <circle cx="52" cy="82" r="22" fill="#33333f"/><circle cx="52" cy="82" r="9" fill="#cfd4da"/>
    <circle cx="178" cy="82" r="22" fill="#33333f"/><circle cx="178" cy="82" r="9" fill="#cfd4da"/>
  </g>`;
}
SCENES.push({
  name: "auto", title: "auto in saldo", hover: { x: 640, y: 262 }, hit: 362, huh: { x: 560, y: 320 },
  body: `
  <g stroke="#33333f" stroke-width="5" stroke-linejoin="round">
    <path d="M560 130 L560 250 M900 130 L900 250" stroke="#8a5a2b" stroke-width="8" stroke-linecap="round"/>
    <path d="M540 66 L920 66 L900 97 L920 128 L540 128 L560 97 Z" fill="#e85a5a"/>
  </g>
  <text x="730" y="110" text-anchor="middle" ${FONT} font-size="34" fill="#fff">SALDI AUTO!</text>
  ${star(548, 56, .9)} ${star(926, 142, .8, "b")}
  ${car(520, 360, 1, "#f08a4b")}
  <g class="bob">${car(770, 392, .72, "#5b8def")}</g>`
});

// 3. Palazzi con il cartellone "COMPRA ORA!"
function windows(x0, y0, cols, rows, dx, dy, w, h, color) {
  let out = "";
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out += `<rect x="${x0 + c * dx}" y="${y0 + r * dy}" width="${w}" height="${h}" rx="3" fill="${color}"/>`;
  return out;
}
SCENES.push({
  name: "palazzi", title: "palazzi", hover: { x: 585, y: 126 }, hit: 222, huh: { x: 500, y: 192 },
  body: `
  <g stroke="#33333f" stroke-width="4" stroke-linejoin="round">
    <rect x="520" y="262" width="130" height="240" fill="#9fb8d8"/>
    <rect x="660" y="170" width="140" height="332" fill="#c7b0dc"/>
    <rect x="810" y="290" width="110" height="212" fill="#a9d4b8"/>
  </g>
  <g stroke="#33333f" stroke-width="2">
    ${windows(536, 280, 3, 5, 38, 42, 24, 26, "#fdf3c4")}
    ${windows(676, 190, 3, 7, 42, 42, 26, 26, "#fdf3c4")}
    ${windows(826, 308, 2, 4, 46, 44, 30, 28, "#fdf3c4")}
  </g>
  <g stroke="#33333f" stroke-width="5" stroke-linejoin="round">
    <path d="M548 250 L548 262 M622 250 L622 262" stroke="#555" stroke-width="7"/>
    <rect x="520" y="206" width="130" height="46" rx="8" fill="#fff"/>
  </g>
  <text x="585" y="235" text-anchor="middle" ${FONT} font-size="16" fill="#e0002b">COMPRA ORA!</text>
  ${star(512, 200, .8)} ${star(660, 258, .7, "b")}`
});

// 4. Animaletti testimonial: un gatto con gli occhiali da sole e un cane col papillon
SCENES.push({
  name: "animali", title: "animaletti testimonial", hover: { x: 640, y: 228 }, hit: 328, huh: { x: 566, y: 300 },
  body: `
  <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <rect x="560" y="440" width="160" height="40" rx="10" fill="#e8b4d4"/>
    <ellipse cx="640" cy="418" rx="54" ry="36" fill="#f4a261"/>
    <path d="M684 420 Q720 400 708 372" fill="none" stroke="#f4a261" stroke-width="12"/>
    <path d="M612 340 L606 302 L630 326 Z M668 340 L674 302 L650 326 Z" fill="#f4a261"/>
    <circle cx="640" cy="362" r="34" fill="#f4a261"/>
    <path d="M616 354 L664 354" stroke-width="3"/>
    <rect x="614" y="348" width="22" height="14" rx="5" fill="#33333f"/>
    <rect x="644" y="348" width="22" height="14" rx="5" fill="#33333f"/>
    <path d="M632 376 Q640 382 648 376" fill="none" stroke-width="3"/>
    <path d="M606 372 L590 370 M606 378 L592 382 M674 372 L690 370 M674 378 L688 382" stroke-width="2"/>
  </g>
  <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <rect x="780" y="302" width="120" height="44" rx="10" fill="#fff"/>
  </g>
  <text x="840" y="331" text-anchor="middle" ${FONT} font-size="18" fill="#e0002b">CROCCHE★</text>
  <g class="bob" stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
    <ellipse cx="840" cy="440" rx="44" ry="34" fill="#c9a27e"/>
    <circle cx="840" cy="388" r="30" fill="#c9a27e"/>
    <path d="M812 372 Q796 392 810 412 Q818 396 818 380 Z M868 372 Q884 392 870 412 Q862 396 862 380 Z" fill="#8a6a4f"/>
    <circle cx="830" cy="384" r="3.5" fill="#222" stroke="none"/>
    <circle cx="850" cy="384" r="3.5" fill="#222" stroke="none"/>
    <ellipse cx="840" cy="398" rx="7" ry="5" fill="#33333f"/>
    <path d="M826 420 L840 428 L854 420 L854 436 L840 428 L826 436 Z" fill="#e85a5a" stroke-width="3"/>
  </g>
  ${star(720, 330, .8)} ${star(900, 290, .7, "b")}`
});

// 5. Furgone della pubblicità con l'altoparlante (marchio di fantasia, nessun logo vero)
SCENES.push({
  name: "furgone", title: "furgone della pubblicità", hover: { x: 690, y: 232 }, hit: 334, huh: { x: 610, y: 300 },
  body: `
  <g class="drift">
    <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
      <path d="M520 470 L520 352 Q520 336 536 336 L800 336 Q812 336 816 346 L850 400 L900 412 Q916 416 916 432 L916 470 Z" fill="#f3f0e8"/>
      <path d="M818 352 L846 400 L818 400 Z" fill="#d8eefc" stroke-width="3"/>
      <rect x="540" y="356" width="250" height="84" rx="10" fill="#fff"/>
      <!-- simbolo di fantasia: due antennine e un triangolo "play" -->
      <path d="M573 382 L561 362 M573 382 L587 364" stroke-width="3"/>
      <circle cx="561" cy="361" r="3.5" fill="#33333f"/>
      <circle cx="587" cy="363" r="3.5" fill="#33333f"/>
      <path d="M558 386 L558 424 L594 405 Z" fill="#f08a4b" stroke-width="3"/>
      <circle cx="590" cy="476" r="26" fill="#33333f"/><circle cx="590" cy="476" r="10" fill="#cfd4da"/>
      <circle cx="840" cy="476" r="26" fill="#33333f"/><circle cx="840" cy="476" r="10" fill="#cfd4da"/>
      <path d="M680 336 L680 318" stroke-width="6"/>
      <path d="M660 318 L700 318 L716 296 L644 296 Z" fill="#cfd4da"/>
    </g>
    <text x="696" y="394" text-anchor="middle" ${FONT} font-size="26" fill="#e0002b">PUBBLICITÀ</text>
    <text x="696" y="424" text-anchor="middle" ${FONT} font-size="16" fill="#33333f">COMPRA! COMPRA!</text>
    <g class="shout" stroke="#e85a5a" stroke-width="4" stroke-linecap="round" fill="none">
      <path d="M632 286 L616 270 M690 280 L690 258 M748 286 L764 270"/>
    </g>
  </g>`
});

// 6. Dirigibile con lo striscione "OFFERTA!"
SCENES.push({
  name: "dirigibile", title: "dirigibile", hover: { x: 700, y: 132 }, hit: 196, huh: { x: 610, y: 180 },
  body: `
  <g class="drift">
    <g stroke="#33333f" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
      <ellipse cx="700" cy="250" rx="160" ry="58" fill="#9fc9e0"/>
      <path d="M548 230 L516 206 L520 250 L516 294 L548 270 Z" fill="#7fb2cf"/>
      <path d="M560 250 L840 250" stroke-width="3"/>
      <rect x="660" y="306" width="80" height="26" rx="8" fill="#f3f0e8"/>
      <path d="M680 306 L686 296 M720 306 L714 296" stroke-width="3"/>
      <path d="M860 250 L950 250" stroke-width="2"/>
      <path d="M950 236 L950 264 L910 280 L870 266 L870 234 L910 220 Z" fill="#fff"/>
    </g>
    <text x="700" y="262" text-anchor="middle" ${FONT} font-size="30" fill="#fff" stroke="#33333f" stroke-width="1.5">OFFERTA!</text>
    <text x="910" y="257" text-anchor="middle" ${FONT} font-size="13" fill="#e0002b">-50%</text>
  </g>
  <g stroke="#33333f" stroke-width="4" stroke-linejoin="round">
    <path d="M600 500 L600 440" stroke="#8a5a2b" stroke-width="10"/>
    <circle cx="600" cy="420" r="34" fill="#8cc49a"/>
    <path d="M820 500 L820 450" stroke="#8a5a2b" stroke-width="10"/>
    <circle cx="820" cy="430" r="28" fill="#8cc49a"/>
  </g>`
});

const outDir = path.join(__dirname, "..", "web", "common", "ad");
fs.mkdirSync(outDir, { recursive: true });
for (const s of SCENES) {
  fs.writeFileSync(path.join(outDir, s.name + ".svg"), scene(s));
  console.log(s.name + ".svg");
}
console.log("Scene: " + JSON.stringify(SCENES.map((s) => s.name)));
