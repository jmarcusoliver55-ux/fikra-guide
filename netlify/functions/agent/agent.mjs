// Função do Netlify: o agente Fikra Guide.
// A chave fica SÓ na variável de ambiente ANTHROPIC_API_KEY do Netlify.
// Ela nunca vai para o navegador nem para o GitHub.

import {
  interviewPrompt, INTERVIEW_TOOLS, CBO_TOOLS,
  CV_PROMPT, CV_TOOL, LINKEDIN_PROMPT, LINKEDIN_TOOL, LANGUAGES,
  IMPORT_PROMPT, IMPORT_WORK_TOOL, IMPORT_STUDY_TOOL,
} from "./prompts.mjs";
import { cboAvailable, searchOccupations, occupationProfile } from "./cbo-search.mjs";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";
const API_URL = "https://api.anthropic.com/v1/messages";

// Limites para proteger os créditos e o tempo de resposta.
export const MAX_MESSAGES = 80;          // mensagens por conversa
const MAX_USER_CHARS = 4000;
const MAX_ASSISTANT_CHARS = 8000;
const MAX_PROFILE_CHARS = 20000;
const MAX_STEPS = 4;                     // chamadas à IA por resposta
const TIME_BUDGET_MS = 6500;             // depois disso, a IA só escreve a resposta
const MAX_TOKENS = { interview: 1500, cv: 4000, linkedin: 3500, importWork: 3500, importStudy: 2000 };
const IMPORT_TIMEOUT_MS = 9000;          // o servidor encerra em 10 s: responde antes com o que tiver

// Arquivo enviado pela pessoa (currículo antigo ou comprovante): só imagem ou PDF.
export const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

const PROFILE_KEYS = [
  "full_name", "city", "state", "phone", "email", "target_roles", "career_goal", "work_documents",
  "experience", "education", "courses",
  "languages", "technical_skills", "behavioral_skills", "driving_licence", "availability", "relocation",
  "completed_topics",
];

// O que nunca vai para o currículo nem para o LinkedIn.
const PRIVATE_KEYS = ["work_documents", "career_goal", "completed_topics"];
export const forCv = (p) => {
  const out = cleanProfile(p);
  for (const k of PRIVATE_KEYS) delete out[k];
  return out;
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// ---------- juntar o que chega ao que já está salvo ----------
// A IA manda só o que mudou. Empregos e estudos são casados pelo índice ou pelo nome e
// nunca são apagados por omissão: um envio parcial não some com o resto do currículo.
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const HELPERS = ["index", "remove", "replace_activities"];
const strip = (x) => {
  const o = {};
  for (const [k, v] of Object.entries(x || {})) if (!HELPERS.includes(k) && v !== undefined && v !== null && v !== "") o[k] = v;
  return o;
};
function unionList(a, b) {
  const out = list(a).slice();
  const key = (x) => (typeof x === "string" ? norm(x) : JSON.stringify(x));
  const seen = new Set(out.map(key));
  for (const x of list(b)) if (!seen.has(key(x))) { seen.add(key(x)); out.push(x); }
  return out;
}
const ITEM_KEYS = {
  experience: (x) => [norm(x.employer_original || x.employer_latin), norm(x.role || x.role_said)],
  education: (x) => [norm(x.institution_original || x.institution_latin), norm(x.course || x.level)],
  courses: (x) => [norm(x.institution), norm(x.name)],
  languages: (x) => ["", norm(x.language)],
};
function findItem(items, item, kind) {
  const [a, b] = ITEM_KEYS[kind](item);
  if (!a && !b) return -1;
  return items.findIndex((x) => {
    if (!x) return false;
    const [xa, xb] = ITEM_KEYS[kind](x);
    if (a && xa) return a === xa && (!b || !xb || b === xb);
    return !!b && b === xb;
  });
}
function mergeItems(current, incoming, kind, preferExisting) {
  const out = list(current).map((x) => ({ ...x }));
  for (const raw of list(incoming)) {
    if (!raw || typeof raw !== "object") continue;
    const item = strip(raw);
    const byIndex = Number.isInteger(raw.index) && raw.index >= 0 && raw.index < out.length && out[raw.index];
    const i = byIndex ? raw.index : findItem(out, item, kind);
    if (raw.remove === true) { if (i >= 0) out[i] = null; continue; }
    if (i < 0) { if (Object.keys(item).length) out.push(item); continue; }
    const cur = out[i];
    for (const [k, v] of Object.entries(item)) {
      if (Array.isArray(v)) cur[k] = k === "activities" && raw.replace_activities === true ? list(v) : unionList(cur[k], v);
      else if (typeof v === "string" && typeof cur[k] === "string" && norm(v) === norm(cur[k])) continue; // mesma coisa: mantém a grafia salva
      else if (!preferExisting || cur[k] === undefined || cur[k] === "") cur[k] = v;
    }
  }
  return out.filter(Boolean);
}
const ADDITIVE = ["technical_skills", "behavioral_skills", "completed_topics"];

// preferExisting: o que já foi dito pela pessoa vale mais (usado ao ler um documento).
export function mergeProfile(base, add, { preferExisting = false } = {}) {
  const out = cleanProfile(base);
  for (const [k, v] of Object.entries(cleanProfile(add))) {
    if (k in ITEM_KEYS) {
      const m = mergeItems(out[k], v, k, preferExisting);
      if (m.length) out[k] = m; else delete out[k];
    } else if (ADDITIVE.includes(k)) {
      const m = unionList(out[k], v);
      if (m.length) out[k] = m;
    } else if (k === "work_documents" && v && typeof v === "object") {
      out[k] = preferExisting ? { ...v, ...(out[k] || {}) } : { ...(out[k] || {}), ...v };
    } else if (Array.isArray(v)) {
      if (!preferExisting || !list(out[k]).length) out[k] = list(v);
    } else if (v !== "" && (!preferExisting || out[k] === undefined || out[k] === "")) {
      out[k] = v;
    }
  }
  return out;
}

// ---------- chamadas de ferramenta escritas como texto ----------
// Às vezes a IA escreve "update_profile({...})" na mensagem em vez de usar a ferramenta.
// Aqui o comando sai do texto (a pessoa nunca vê código) e os dados são salvos mesmo assim.
const PSEUDO = "update_profile|request_confirmation|search_occupations|get_occupation_profile";
function closeBrace(s, i) {
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return j;
  }
  return -1;
}
export function extractPseudoCalls(text) {
  let s = String(text || "");
  const calls = [];
  s = s.replace(/<(function_calls|invoke|tool_use|tool_call)\b[\s\S]*?(<\/\1>|$)/gi, "");
  s = s.replace(/```[\s\S]*?(```|$)/g, "");
  const re = new RegExp(`_?(${PSEUDO})\\s*[:(]?\\s*(?=\\{)`, "i");
  for (let guard = 0; guard < 10; guard++) {
    const m = re.exec(s);
    if (!m) break;
    const open = m.index + m[0].length;
    const end = closeBrace(s, open);
    if (end < 0) { s = s.slice(0, m.index); break; }     // comando cortado: descarta o resto
    try { calls.push({ name: m[1].toLowerCase(), input: JSON.parse(s.slice(open, end + 1)) }); } catch { /* JSON inválido: só remove */ }
    let k = end + 1;
    while (k < s.length && /[)\s;]/.test(s[k]) && s[k] !== "\n") k++;
    s = s.slice(0, m.index) + s.slice(k);
  }
  s = s.replace(new RegExp(`_?(${PSEUDO})\\s*\\(\\s*\\)?`, "gi"), "");
  return { text: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), calls };
}

// ---------- o que já sabemos e o que falta ----------
// Calculado aqui, não pela IA: assim o agente pergunta só o que falta de verdade.
const list = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined && x !== "") : []);
const DOCS = ["cpf", "carteira_de_trabalho_digital", "documento_para_trabalhar"];

export function gapsOf(profile) {
  const p = cleanProfile(profile);
  const done = new Set(list(p.completed_topics));
  const g = [];
  if (!p.city) g.push({ topic: "contact", ask: "City and state where the person lives in Brazil" });
  if (!list(p.target_roles).length) g.push({ topic: "goal", ask: "What work the person wants now (1 to 3 jobs or areas)" });

  const jobs = list(p.experience);
  if (!jobs.length && !done.has("experience")) {
    g.push({ topic: "experience", ask: "Their work story: what they did, where and when (most recent first; formal or informal)" });
  }
  const yearOf = (v) => {
    if (/atual|present|hoje|current|actual/i.test(String(v || ""))) return 9999;
    const y = String(v || "").match(/(19|20)\d{2}/g);
    return y ? Number(y[y.length - 1]) : 0;
  };
  const recent = new Set(jobs.map((x, i) => [i, Math.max(yearOf(x.end), yearOf(x.start))]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i]) => i));
  jobs.forEach((x, i) => {
    const name = x.role || x.role_said || `job ${i + 1}`;
    const miss = [];
    if (!x.employer_original && !x.employer_latin && !x.self_employed && !x.employer_unknown) miss.push("where (employer, or own work; if they don't know, set employer_unknown)");
    if (!x.start) miss.push("roughly when (start and end)");
    if (recent.has(i) && !x.city && !x.country) miss.push("city or country");
    if (recent.has(i) && !list(x.activities).length) miss.push("what they did day to day");
    if (miss.length) g.push({ topic: "experience", ask: `Job [${i}] "${name}": ${miss.join("; ")}` });
  });
  if (jobs.length && !done.has("experience")) {
    g.push({ topic: "experience", ask: "Once: any other work not mentioned yet (in Brazil, informal, odd jobs, family business, volunteering)" });
  }
  if (!list(p.education).length && !done.has("education")) g.push({ topic: "education", ask: "Studies: highest level, course, school, country, finished or not" });

  const langs = list(p.languages);
  const pt = langs.some((l) => /portugu/i.test(l?.language || ""));
  if (!done.has("languages") && (!pt || langs.length < 2)) {
    g.push({ topic: "languages", ask: pt ? "Other languages they speak (and native language)" : "How well they speak, read and write Portuguese; and their other languages" });
  }
  if (!list(p.technical_skills).length && !done.has("skills")) g.push({ topic: "skills", ask: "Practical skills, tools, machines or software" });
  if (!p.driving_licence && !done.has("licence")) g.push({ topic: "skills", ask: "Driving licence category, if any (ask once)" });
  if (!list(p.courses).length && !done.has("courses")) g.push({ topic: "education", ask: "Short courses or certificates (ask once; fine if none)" });
  if (!p.availability) g.push({ topic: "availability", ask: "Availability (shifts, full or part time, start date) and whether they could move to another city" });
  const docs = p.work_documents || {};
  if (!done.has("documents") && !DOCS.every((k) => docs[k])) g.push({ topic: "documents", ask: "Work documents check (yes/no only, one document per question)" });
  return g;
}

// Progresso mostrado na tela, por seção do currículo.
export const SECTIONS = ["contact", "goal", "experience", "education", "languages", "skills", "availability", "documents"];
export function progressOf(profile) {
  const p = cleanProfile(profile);
  const open = new Set(gapsOf(p).map((x) => x.topic));
  const done = {
    contact: !!(p.full_name && p.phone && p.email && p.city),
    goal: list(p.target_roles).length > 0,
    experience: list(p.experience).length > 0 && !open.has("experience"),
    education: list(p.education).length > 0 || list(p.completed_topics).includes("education"),
    languages: !open.has("languages"),
    skills: list(p.technical_skills).length > 0 || list(p.completed_topics).includes("skills"),
    availability: !!p.availability,
    documents: !open.has("documents"),
  };
  const n = SECTIONS.filter((k) => done[k]).length;
  return { done, percent: Math.round((n / SECTIONS.length) * 100) };
}

// ---------- validação e limpeza ----------

// Limpa o histórico em vez de recusar: remove mensagens vazias e junta
// mensagens seguidas do mesmo lado, para a conversa nunca "travar".
export function cleanMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") continue;
    const raw = m.role === "assistant" ? extractPseudoCalls(m.content).text : m.content;
    const content = raw.trim().slice(0, m.role === "user" ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS);
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += "\n" + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export function cleanProfile(p) {
  const out = {};
  if (!p || typeof p !== "object") return out;
  for (const k of PROFILE_KEYS) if (p[k] !== undefined && p[k] !== null) out[k] = p[k];
  return out;
}

export function validate(body) {
  if (!body || typeof body !== "object") return "invalid body";
  const { mode, lang } = body;
  if (!["interview", "cv", "linkedin", "import"].includes(mode)) return "invalid mode";
  if (!Object.hasOwn(LANGUAGES, lang)) return "invalid language";
  if (JSON.stringify(body.profile || {}).length > MAX_PROFILE_CHARS) return "profile too large";

  if (mode === "interview") {
    if (!Array.isArray(body.messages)) return "messages required";
    if (body.messages.length > MAX_MESSAGES) return "conversation too long";
    const last = body.messages[body.messages.length - 1];
    if (!last || last.role !== "user" || typeof last.content !== "string" || !last.content.trim()) return "last message must be from user";
    if (last.content.length > MAX_USER_CHARS) return "message too long";
  } else if (mode === "import") {
    const f = body.file;
    if (!f || typeof f !== "object") return "file required";
    if (!FILE_TYPES.includes(f.type)) return "file type not accepted";
    if (typeof f.data !== "string" || !f.data || !/^[A-Za-z0-9+/=]+$/.test(f.data)) return "invalid file";
    if (Math.floor(f.data.length * 3 / 4) > MAX_FILE_BYTES) return "file too large";
  } else if (!body.profile || typeof body.profile !== "object") {
    return "profile required";
  }
  return null;
}

// ---------- chamadas à IA ----------

const textOf = (content) => content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

// Só os campos que a API aceita de volta.
const sanitize = (content) =>
  (content || [])
    .map((b) => (b.type === "text" ? { type: "text", text: b.text } : b.type === "tool_use" ? { type: "tool_use", id: b.id, name: b.name, input: b.input || {} } : null))
    .filter(Boolean);

async function callClaude(key, payload, { timeoutMs } = {}) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(payload),
    ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Anthropic API error", res.status, detail.slice(0, 300));
    const err = new Error("ai error");
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---------- ferramentas do agente ----------

export function runTools(content, profile) {
  let next = { ...profile };
  let confirm = null;
  const results = [];
  const used = [];
  for (const block of content) {
    if (block.type !== "tool_use") continue;
    used.push(block.name);
    let out;
    if (block.name === "update_profile") {
      next = mergeProfile(next, block.input);
      out = "Saved.";
    } else if (block.name === "request_confirmation") {
      confirm = { summary_user_language: String(block.input?.summary_user_language || "") };
      out = "The summary is now shown to the person with buttons to confirm or correct. Ask them to check it.";
    } else if (block.name === "search_occupations") {
      const found = searchOccupations(block.input?.query || "");
      out = found.length ? JSON.stringify(found) : "No occupation found. Try other Portuguese words.";
    } else if (block.name === "get_occupation_profile") {
      const prof = occupationProfile(block.input?.code || "");
      out = prof ? JSON.stringify(prof) : "Code not found.";
    } else {
      results.push({ type: "tool_result", tool_use_id: block.id, content: "Unknown tool.", is_error: true });
      continue;
    }
    results.push({ type: "tool_result", tool_use_id: block.id, content: out });
  }
  return { profile: next, confirm, results, used };
}

// Um turno da entrevista: o agente pode usar várias ferramentas (consultar a CBO,
// salvar o perfil, pedir confirmação) antes de escrever a mensagem para a pessoa.
export async function interviewTurn(key, body, now = () => Date.now()) {
  const messages = cleanMessages(body.messages);
  if (!messages.length) messages.push({ role: "user", content: body.messages[body.messages.length - 1].content.trim() });
  let profile = cleanProfile(body.profile);
  const tools = cboAvailable ? [...INTERVIEW_TOOLS, ...CBO_TOOLS] : INTERVIEW_TOOLS;
  const t0 = now();
  const first = messages.filter((m) => m.role === "user").length === 1 && !messages.some((m) => m.role === "assistant");
  const doc = body.doc === true;
  const hasCv = list(profile.experience).length > 0 || list(profile.education).length > 0;
  const start = hasCv ? "cv" : doc ? "cv_unreadable" : "story";

  let convo = [...messages];
  let reply = "";
  let confirm = null;
  const toolsUsed = [];
  let steps = 0, pseudo = 0, reserve = false;

  // Comandos escritos como texto: salva os dados e tira o comando da mensagem.
  const takePseudo = (text) => {
    const ex = extractPseudoCalls(text);
    const calls = ex.calls.filter((c) => c.name === "update_profile" || c.name === "request_confirmation");
    if (calls.length) {
      pseudo += calls.length;
      const ran = runTools(calls.map((c, i) => ({ type: "tool_use", id: "text" + i, name: c.name, input: c.input })), profile);
      profile = ran.profile;
      if (ran.confirm) confirm = ran.confirm;
    }
    return ex.text;
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    const finalStep = step === MAX_STEPS - 1 || now() - t0 > TIME_BUDGET_MS;
    steps = step + 1;
    let res;
    try {
      res = await callClaude(key, {
        model: MODEL,
        max_tokens: MAX_TOKENS.interview,
        system: interviewPrompt(body.lang, profile, { cbo: cboAvailable, first, start, doc, missing: gapsOf(profile).map((x) => x.ask), toolsOff: finalStep }),
        tools,
        ...(finalStep ? { tool_choice: { type: "none" } } : {}),
        messages: convo,
      });
    } catch (e) {
      if (step === 0) throw e;
      break; // usa o que já tiver; a reserva abaixo garante uma mensagem
    }
    const raw = sanitize(res.content);
    const text = takePseudo(textOf(raw));
    // o histórico que volta para a IA leva só o texto limpo
    const content = raw.flatMap((b) => (b.type !== "text" ? [b] : text ? [{ type: "text", text }] : []));
    if (text) reply = text; // fica a mensagem mais recente
    const uses = content.filter((b) => b.type === "tool_use");
    if (!uses.length) break;

    const ran = runTools(content, profile);
    profile = ran.profile;
    if (ran.confirm) confirm = ran.confirm;
    toolsUsed.push(...ran.used);

    const lookedUp = ran.used.some((n) => n === "search_occupations" || n === "get_occupation_profile");
    // já salvou e já escreveu uma mensagem que termina em pergunta (ou mostrou o resumo): pronto.
    // Sem pergunta, a conversa travaria: deixa a IA escrever a mensagem completa.
    if (text && !lookedUp && (ran.confirm || confirm || /[?？؟]/.test(text))) break;
    convo = [...convo, { role: "assistant", content }, { role: "user", content: ran.results }];
  }

  if (!reply) {
    // Reserva: pede só a próxima mensagem, sem ferramentas, com o perfil já salvo.
    const note = confirm
      ? "(The summary is now shown to the person. Ask them to check it and confirm or correct.)"
      : "(Your notes were saved. Now write your next short message to the person.)";
    const last = messages[messages.length - 1];
    reserve = true;
    const plain = await callClaude(key, {
      model: MODEL,
      max_tokens: 600,
      system: interviewPrompt(body.lang, profile, { cbo: false, first, start, doc, missing: gapsOf(profile).map((x) => x.ask), toolsOff: true }),
      messages: [...messages.slice(0, -1), { role: "user", content: last.content + "\n\n" + note }],
    });
    reply = takePseudo(textOf(sanitize(plain.content)));
  }

  console.log("turn", JSON.stringify({ ms: now() - t0, steps, tools: toolsUsed, pseudo, reserve, missing: gapsOf(profile).length }));
  return { reply, profile, confirm, progress: progressOf(profile), tools_used: toolsUsed };
}

// ---------- montagem fiel do currículo ----------
// A IA escreve só os textos. Nomes de empresas, escolas, lugares e datas vêm do
// perfil confirmado pela pessoa: assim a IA não consegue inventar um nome.

const STATUS = {
  pt: { concluido: "Concluído", em_andamento: "Em andamento", incompleto: "Incompleto" },
  en: { concluido: "Completed", em_andamento: "In progress", incompleto: "Incomplete" },
};
const PRESENT = { pt: "atual", en: "present" };
const SELF = { pt: "Autônomo(a)", en: "Self-employed" };

const period = (start, end, lang) => {
  const e = /^(atual|atualmente|hoje|presente|current|present)$/i.test(String(end || "").trim()) ? PRESENT[lang] : end;
  return [start, e].filter(Boolean).join(" – ");
};
// Nome em alfabeto latino: o original, se já for latino (com acentos); senão a transliteração.
const LATIN = /^[\u0000-\u024F\u1E00-\u1EFF\s.,&'’()\-\/0-9]*$/;
const latinName = (orig, lat) => (orig && LATIN.test(orig) ? orig : lat || orig || "");
const employerOf = (x, lang) => (x?.self_employed && !x?.employer_latin && !x?.employer_original ? SELF[lang] : latinName(x?.employer_original, x?.employer_latin));
const institutionOf = (x) => latinName(x?.institution_original, x?.institution_latin);

export function assembleCv(ai, profile) {
  const p = cleanProfile(profile);
  const header = {
    name: p.full_name || "",
    location: [p.city, p.state].filter(Boolean).join(" – "),
    phone: p.phone || "",
    email: p.email || "",
  };
  const side = (lang) => {
    const s = ai?.[lang] || {};
    const used = new Set();
    const experience = (s.experience || [])
      .filter((x) => Number.isInteger(x.ref) && p.experience?.[x.ref] && !used.has(x.ref) && used.add(x.ref))
      .map((x) => {
        const src = p.experience[x.ref];
        return {
          title: x.title || src.role || "",
          company: employerOf(src, lang),
          location: [src.city, lang === "pt" ? src.country : x.country || src.country].filter(Boolean).join(", "),
          period: period(src.start, src.end, lang),
          bullets: (x.bullets || []).filter(Boolean),
        };
      });
    const usedE = new Set();
    const education = (s.education || [])
      .filter((x) => Number.isInteger(x.ref) && p.education?.[x.ref] && !usedE.has(x.ref) && usedE.add(x.ref))
      .map((x) => {
        const src = p.education[x.ref];
        return {
          degree: x.degree || "",
          course: x.course || src.course || "",
          institution: institutionOf(src),
          status: STATUS[lang][src.status] || x.status || "",
          year: src.year || "",
        };
      });
    const courses = (s.courses || [])
      .filter((x) => Number.isInteger(x.ref) && p.courses?.[x.ref])
      .map((x) => {
        const src = p.courses[x.ref];
        return { name: x.name || src.name || "", institution: src.institution || "", year: src.year || "", hours: src.hours || "" };
      });
    return {
      ...header,
      headline: s.headline || "",
      objective: s.objective || "",
      presentation: s.presentation || "",
      experience,
      education,
      courses,
      languages: (s.languages || []).filter((x) => x && x.language),
      technical_skills: (s.technical_skills || []).filter(Boolean),
      behavioral_skills: (s.behavioral_skills || []).filter(Boolean),
      licence: s.licence || "",
      availability: s.availability || "",
    };
  };
  return { pt: side("pt"), en: side("en") };
}

export function assembleLinkedin(ai, profile) {
  const p = cleanProfile(profile);
  const usedX = new Set();
  const experiences = (ai?.experiences || [])
    .filter((x) => Number.isInteger(x.ref) && p.experience?.[x.ref] && !usedX.has(x.ref) && usedX.add(x.ref))
    .map((x) => {
      const src = p.experience[x.ref];
      return {
        title: x.title || src.role || "",
        employment_type: x.employment_type || (src.self_employed ? "Autônomo" : ""),
        company: employerOf(src, "pt"),
        location: [src.city, src.country].filter(Boolean).join(", "),
        start: src.start || "",
        end: /^(atual|present)/i.test(String(src.end || "")) ? "" : src.end || "",
        current: /^(atual|present)/i.test(String(src.end || "")),
        description: x.description || "",
      };
    });
  const usedE = new Set();
  const education = (ai?.education || [])
    .filter((x) => Number.isInteger(x.ref) && p.education?.[x.ref] && !usedE.has(x.ref) && usedE.add(x.ref))
    .map((x) => {
      const src = p.education[x.ref];
      return { school: institutionOf(src), degree: x.degree || "", field: x.field || src.course || "", end: src.year || "" };
    });
  return {
    name: p.full_name || "",
    location: [p.city, p.state, "Brasil"].filter(Boolean).join(", "),
    headline_pt: ai?.headline_pt || "",
    headline_en: ai?.headline_en || "",
    about_pt: ai?.about_pt || "",
    about_en: ai?.about_en || "",
    experiences,
    education,
    skills: (ai?.skills || []).filter(Boolean).slice(0, 10),
    languages: (ai?.languages || []).filter((x) => x && x.language),
    open_to_work_titles: (ai?.open_to_work_titles || []).filter(Boolean).slice(0, 5),
  };
}

async function forcedCall(key, system, tool, maxTokens, content, opts) {
  const data = await callClaude(key, {
    model: MODEL,
    max_tokens: maxTokens,
    system,
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content }],
  }, opts);
  const call = (data.content || []).find((b) => b.type === "tool_use" && b.name === tool.name);
  if (!call) throw Object.assign(new Error("format error"), { status: 0 });
  return { input: call.input || {}, stop: data.stop_reason, out: data.usage?.output_tokens };
}

async function forcedTool(key, system, tool, profile, maxTokens) {
  const content = "Confirmed profile (JSON):\n" + JSON.stringify(forCv(profile));
  return (await forcedCall(key, system, tool, maxTokens, content)).input;
}

export async function cvTurn(key, body) {
  const ai = await forcedTool(key, CV_PROMPT, CV_TOOL, body.profile, MAX_TOKENS.cv);
  if (!ai?.pt || !ai?.en) throw Object.assign(new Error("cv format error"), { status: 0 });
  return { cv: assembleCv(ai, forCv(body.profile)) };
}

export async function linkedinTurn(key, body) {
  const ai = await forcedTool(key, LINKEDIN_PROMPT, LINKEDIN_TOOL, body.profile, MAX_TOKENS.linkedin);
  return { linkedin: assembleLinkedin(ai, forCv(body.profile)) };
}

// ---------- currículo antigo ou comprovante de trabalho ----------
// Junta o que foi lido do documento ao perfil. O que a pessoa já disse vale mais;
// listas são somadas sem repetir. Documentos e objetivo nunca vêm do arquivo.
export function mergeImported(profile, found) {
  const add = cleanProfile(found);
  for (const k of PRIVATE_KEYS) delete add[k];
  return mergeProfile(profile, add, { preferExisting: true });
}

export async function importTurn(key, body) {
  const f = body.file;
  const block = f.type === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: f.type, data: f.data } }
    : { type: "image", source: { type: "base64", media_type: f.type, data: f.data } };
  const content = [block, { type: "text", text: "Read this document and extract the CV facts." }];
  const t0 = Date.now();
  const opts = { timeoutMs: IMPORT_TIMEOUT_MS };
  const [work, studies] = await Promise.all([
    forcedCall(key, IMPORT_PROMPT, IMPORT_WORK_TOOL, MAX_TOKENS.importWork, content, opts).catch((error) => ({ error })),
    forcedCall(key, IMPORT_PROMPT, IMPORT_STUDY_TOOL, MAX_TOKENS.importStudy, content, opts).catch((error) => ({ error })),
  ]);
  if (work.error && studies.error) throw work.error;
  const found = { ...(studies.input || {}), ...(work.input || {}) };
  const partial = [work, studies].some((r) => r.error || r.stop === "max_tokens");
  const profile = mergeImported(body.profile, found);
  const before = JSON.stringify(cleanProfile(body.profile));
  const add = cleanProfile(found);
  const counts = { experience: list(add.experience).length, education: list(add.education).length };
  console.log("import", JSON.stringify({
    ms: Date.now() - t0, type: f.type, kb: Math.round(f.data.length * 0.75 / 1024), partial, ...counts,
    work: work.error ? String(work.error.name || work.error.message) : { stop: work.stop, out: work.out },
    studies: studies.error ? String(studies.error.name || studies.error.message) : { stop: studies.stop, out: studies.out },
  }));
  return { profile, found: JSON.stringify(profile) !== before, counts, partial, progress: progressOf(profile) };
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(500, { error: "server not configured" });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid json" });
  }

  const problem = validate(body);
  if (problem) {
    console.error("Rejected request:", problem);
    return json(400, { error: problem });
  }

  try {
    const run = { interview: interviewTurn, cv: cvTurn, linkedin: linkedinTurn, import: importTurn }[body.mode];
    return json(200, await run(key, body));
  } catch (e) {
    return json(502, { error: e.message || "ai error", status: e.status });
  }
};

export const config = { path: "/api/agent" };
