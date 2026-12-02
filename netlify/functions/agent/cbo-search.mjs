// Busca na CBO 2002 (Classificação Brasileira de Ocupações, MTE).
// Os dados ficam em cbo-data.mjs, gerado a partir das tabelas oficiais.

import CBO from "./cbo-data.mjs";

export const cboAvailable = !!(CBO && CBO.occ && CBO.occ.length);

const STOP = new Set(["de", "da", "do", "das", "dos", "e", "em", "na", "no", "a", "o", "para", "com", "por"]);

export const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .trim();

// Palavras curtas do dia a dia que viram a forma usada na CBO.
const EXPAND = { moto: "motociclista", motoca: "motociclista", motoqueiro: "motociclista", bike: "bicicleta", zap: "whatsapp" };
const tokens = (s) =>
  norm(s)
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => EXPAND[w] || w);

// Nomes populares que não aparecem na tabela oficial de sinônimos.
// Complemento do Fikra Guide; o código é sempre o da ocupação oficial.
const POPULAR = [
  ["Motoboy", "519110"], ["Entregador motociclista", "519110"], ["Entregador de moto", "519110"],
  ["Entregador de aplicativo", "519110"], ["Entregador de delivery", "519110"],
  ["Ciclista entregador", "519105"], ["Entregador de bicicleta", "519105"],
  ["Diarista", "512105"], ["Faxineira", "514320"],
];

// Índice: cada título e sinônimo vira uma lista de palavras.
let INDEX = null;
function index() {
  if (INDEX) return INDEX;
  INDEX = [];
  const add = (code, name, kind) => {
    const toks = tokens(name);
    INDEX.push({ code, name, kind, toks, joined: toks.join("") });
  };
  for (const [code, title] of CBO.occ) add(code, title, "titulo");
  for (const [name, code] of CBO.syn || []) add(code, name, "sinonimo");
  const known = new Set(CBO.occ.map(([c]) => c));
  for (const [name, code] of POPULAR) if (known.has(code)) add(code, name, "popular");
  return INDEX;
}

const wordHit = (w, toks, joined) =>
  toks.some((t) => t === w || (Math.min(t.length, w.length) >= 5 && (t.startsWith(w) || w.startsWith(t)))) ||
  (w.length >= 6 && joined.includes(w));

const TITLE = () => {
  const m = new Map();
  for (const [code, title, fam] of CBO.occ) m.set(code, { title, fam });
  return m;
};
let TITLES = null;

export function searchOccupations(query, limit = 6) {
  if (!cboAvailable) return [];
  TITLES = TITLES || TITLE();
  const q = tokens(query);
  if (!q.length) return [];
  const best = new Map();
  for (const e of index()) {
    let hit = 0;
    for (const w of q) if (wordHit(w, e.toks, e.joined)) hit++;
    if (!hit) continue;
    const score = hit / q.length + (hit / Math.max(e.toks.length, 1)) * 0.5 + (e.kind === "titulo" ? 0.05 : 0);
    const prev = best.get(e.code);
    if (!prev || score > prev.score) best.set(e.code, { score, matched: e.name });
  }
  return [...best.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit)
    .map(([code, v]) => ({ code: fmt(code), title: TITLES.get(code)?.title || v.matched, matched_name: v.matched }));
}

const fmt = (c) => (String(c).length === 6 ? `${String(c).slice(0, 4)}-${String(c).slice(4)}` : String(c));

export function occupationProfile(code) {
  if (!cboAvailable) return null;
  TITLES = TITLES || TITLE();
  const digits = String(code || "").replace(/\D/g, "");
  const famCode = digits.slice(0, 4);
  const fam = CBO.fam?.[famCode];
  if (!fam) return null;
  const occupations = CBO.occ.filter(([, , f]) => f === famCode).map(([c, t]) => `${fmt(c)} ${t}`);
  let budget = 45;
  const areas = [];
  for (const [area, acts] of fam.areas || []) {
    if (budget <= 0) break;
    const take = acts.slice(0, Math.min(8, budget));
    budget -= take.length;
    areas.push({ area, activities: take });
  }
  return {
    family: `${famCode} ${fam.title}`,
    occupations: occupations.slice(0, 12),
    typical_activities: areas,
    personal_competences: (fam.comp || []).slice(0, 15),
    source: "CBO 2002 - Ministério do Trabalho e Emprego",
  };
}
