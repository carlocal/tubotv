/*
 * Tubotì - genera le scene a tutto schermo dei piccioni (web/common/show/*.svg).
 * Stessa storia in quattro luoghi: tre piccioncini passano in volo; due persone allegre chiacchierano,
 * alzano la testa, indicano i piccioni e si scansano quando arriva la cacchina; due persone incollate
 * a telefono e tablet non si accorgono di niente, e la cacchina finisce in testa a una di loro.
 * Persone, piccioni e tempi stanno in tools/pigeon-show.template.svg; qui cambia solo lo sfondo.
 * La TV le mostra come salvaschermo e ogni tanto all'avvio (vedi PIGEON_SHOWS in web/tv/app.js).
 * Uso: node tools/make-pigeon-show.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const template = fs.readFileSync(path.join(__dirname, "pigeon-show.template.svg"), "utf8");

// Persone sul piano y=228 alle x 120-190, 289-320, 398-430: gli oggetti dello sfondo stanno negli spazi liberi.
const SCENES = {
  strada: {
    title: "strada di città",
    bg: `
  <rect width="480" height="270" fill="#e7f1f2"/>
  <g fill="#d6e3df">
    <rect x="20" y="96" width="60" height="132"/><rect x="90" y="120" width="44" height="108"/>
    <rect x="196" y="104" width="54" height="124"/><rect x="350" y="90" width="70" height="138"/>
    <rect x="430" y="126" width="44" height="102"/>
  </g>
  <g fill="#eef5f3">
    <rect x="30" y="108" width="10" height="12"/><rect x="56" y="108" width="10" height="12"/><rect x="30" y="134" width="10" height="12"/>
    <rect x="206" y="116" width="10" height="12"/><rect x="230" y="116" width="10" height="12"/><rect x="362" y="104" width="10" height="12"/>
    <rect x="392" y="104" width="10" height="12"/><rect x="362" y="130" width="10" height="12"/>
  </g>
  <rect y="228" width="480" height="18" fill="#d9d2c4"/>
  <rect y="246" width="480" height="24" fill="#a3a9ad"/>
  <path d="M10 258 L50 258 M90 258 L130 258 M170 258 L210 258 M250 258 L290 258 M330 258 L370 258 M410 258 L450 258" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <g stroke="#33333f" stroke-width="2"><path d="M252 228 L252 168" stroke="#6f8289" stroke-width="4"/><circle cx="252" cy="164" r="7" fill="#fdf3c4"/></g>`
  },
  parco: {
    title: "parco",
    bg: `
  <rect width="480" height="270" fill="#e6f3ee"/>
  <circle cx="420" cy="46" r="20" fill="#fbe3a0"/>
  <path d="M0 200 Q80 160 170 196 Q260 150 360 192 Q420 170 480 186 L480 230 L0 230 Z" fill="#cfe5cf"/>
  <rect y="226" width="480" height="44" fill="#b9dcae"/>
  <path d="M0 240 Q240 232 480 240 L480 252 Q240 244 0 252 Z" fill="#e6dcc6"/>
  <g stroke="#33333f" stroke-width="2" stroke-linejoin="round">
    <path d="M50 228 L50 186" stroke="#8a5a2b" stroke-width="6"/><circle cx="50" cy="168" r="26" fill="#8cc49a"/>
    <path d="M460 228 L460 196" stroke="#8a5a2b" stroke-width="6"/><circle cx="460" cy="180" r="20" fill="#9fd0a8"/>
    <path d="M228 214 L280 214 M232 214 L232 228 M276 214 L276 228" stroke="#8a5a2b" stroke-width="4"/>
    <rect x="225" y="200" width="58" height="8" rx="3" fill="#c98f6a"/>
  </g>
  <g fill="#f4a3b5"><circle cx="350" cy="232" r="3"/><circle cx="362" cy="236" r="3"/><circle cx="90" cy="234" r="3"/></g>`
  },
  spiaggia: {
    title: "spiaggia",
    bg: `
  <rect width="480" height="270" fill="#e3f2f7"/>
  <circle cx="420" cy="48" r="22" fill="#fbe3a0"/>
  <rect y="168" width="480" height="62" fill="#9fd3e4"/>
  <path d="M20 186 Q30 182 40 186 M120 200 Q130 196 140 200 M300 182 Q310 178 320 182 M420 204 Q430 200 440 204" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>
  <rect y="226" width="480" height="44" fill="#f1dfb4"/>
  <g stroke="#33333f" stroke-width="2" stroke-linejoin="round">
    <path d="M252 236 L252 150" stroke="#8a7a66" stroke-width="3"/>
    <path d="M212 156 Q252 118 292 156 Z" fill="#f2a65a"/>
    <path d="M232 156 Q252 118 272 156" fill="#fff" stroke-width="1.5"/>
    <rect x="40" y="236" width="56" height="12" rx="3" fill="#8cc4d8"/>
    <circle cx="370" cy="242" r="9" fill="#fff"/><path d="M361 242 L379 242 M370 233 L370 251" stroke="#e85a5a" stroke-width="2"/>
  </g>`
  },
  fermata: {
    title: "fermata dell'autobus",
    bg: `
  <rect width="480" height="270" fill="#ebeff4"/>
  <g fill="#dde3ea">
    <rect x="10" y="110" width="70" height="118"/><rect x="330" y="100" width="56" height="128"/><rect x="440" y="120" width="40" height="108"/>
  </g>
  <rect y="228" width="480" height="18" fill="#d9d2c4"/>
  <rect y="246" width="480" height="24" fill="#a3a9ad"/>
  <path d="M10 258 L50 258 M90 258 L130 258 M170 258 L210 258 M250 258 L290 258 M330 258 L370 258 M410 258 L450 258" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <g stroke="#33333f" stroke-width="2" stroke-linejoin="round">
    <path d="M224 228 L224 152 M282 228 L282 152" stroke="#6f8289" stroke-width="4"/>
    <rect x="218" y="144" width="70" height="10" rx="3" fill="#6fb5a5"/>
    <rect x="230" y="160" width="46" height="46" fill="#dff1f5" opacity=".85"/>
    <path d="M362 228 L362 150" stroke="#6f8289" stroke-width="4"/>
    <circle cx="362" cy="142" r="13" fill="#fff"/>
  </g>
  <text x="362" y="146" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="9" fill="#3f8f80">BUS</text>`
  }
};

const outDir = path.join(__dirname, "..", "web", "common", "show");
fs.mkdirSync(outDir, { recursive: true });
for (const name of Object.keys(SCENES)) {
  const s = SCENES[name];
  const svg = template.replace("__TITLE__", s.title)
    .replace("<!--BACKGROUND-->", "<!-- sfondo: " + s.title + " (generato da tools/make-pigeon-show.js) -->" + s.bg);
  fs.writeFileSync(path.join(outDir, name + ".svg"), svg);
  console.log(name + ".svg");
}
