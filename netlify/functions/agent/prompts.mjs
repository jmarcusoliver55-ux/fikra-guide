// Instruções e ferramentas do agente Fikra Guide.
// Mudou alguma regra aqui? Teste no ramo "dev" antes de levar para produção.

export const LANGUAGES = {
  es: "Spanish",
  ht: "Haitian Creole",
  fr: "French",
  pt: "Brazilian Portuguese",
  en: "English",
  ar: "Arabic",
};

// ---------- formato do perfil (tudo em português do Brasil, exceto nomes próprios) ----------
const S = { type: "string" };
const EXPERIENCE = {
  type: "object",
  properties: {
    role_said: { type: "string", description: "What the person said they did, in their own words (any language)" },
    role: { type: "string", description: "Standard Brazilian job title in Portuguese (CBO title when found). Never inflated" },
    cbo_code: { type: "string", description: "CBO code like 5191-10, only if found with search_occupations" },
    employer_original: { type: "string", description: "Employer or place EXACTLY as the person gave it, in the original script. Empty if informal/self-employed" },
    employer_latin: { type: "string", description: "ONLY when employer_original is in a non-Latin script (Arabic, Cyrillic...): faithful Latin transliteration. Otherwise leave empty" },
    self_employed: { type: "boolean" },
    employer_unknown: { type: "boolean", description: "True when the person does not know or does not remember the employer's name. Then never ask for it again" },
    city: S, state_or_region: S, country: { type: "string", description: "Country name in Portuguese, full official short name (e.g. Emirados Árabes Unidos)" },
    start: { type: "string", description: "Month/year or year, as given" },
    end: { type: "string", description: "Month/year or year, or 'atual'" },
    activities: { type: "array", items: S, description: "Confirmed activities, in standard Portuguese CV wording" },
    machines: {
      type: "array",
      items: { type: "object", properties: { name: S, type_or_brand: S, time: S, produced: S, certificate: S } },
    },
  },
};
const EDUCATION = {
  type: "object",
  properties: {
    level: { type: "string", enum: ["fundamental", "medio", "tecnico", "graduacao", "pos_graduacao", "mestrado", "doutorado", "outro"] },
    course: S,
    institution_original: { type: "string", description: "Institution EXACTLY as the person confirmed it (acronyms in capitals)" },
    institution_latin: { type: "string", description: "ONLY when institution_original is in a non-Latin script: faithful Latin transliteration. Otherwise leave empty" },
    country: S,
    status: { type: "string", enum: ["concluido", "em_andamento", "incompleto"] },
    year: { type: "string", description: "Year finished or expected" },
  },
};

// Para editar um item já salvo sem reenviar a lista inteira.
const EDIT = {
  index: { type: "integer", description: "Position of this item in ALREADY KNOWN ([0], [1]...) when changing an item that is already saved. Omit for a new item" },
  remove: { type: "boolean", description: "True (with index) only to delete an item the person says is wrong" },
};
const EXPERIENCE_EDIT = {
  type: "object",
  properties: {
    ...EDIT,
    ...EXPERIENCE.properties,
    replace_activities: { type: "boolean", description: "True only when the person corrected the activities of this job: then the activities you send replace the saved ones. Otherwise they are added" },
  },
};
const EDUCATION_EDIT = { type: "object", properties: { ...EDIT, ...EDUCATION.properties } };

export const INTERVIEW_TOOLS = [
  {
    name: "update_profile",
    description:
      "Save facts as soon as you learn them, in the same turn. Send ONLY what is new or changed; what you do not send stays saved. " +
      "Jobs and studies: send only the items that changed. To change a saved one, include its index from ALREADY KNOWN (the fields you send are merged into it, and activities are added to the saved ones). To add a new one, omit the index. To delete one, send {index, remove: true}. " +
      "Skills are added to the saved ones. target_roles replaces the previous choice. " +
      "Write values in Brazilian Portuguese using standard CV vocabulary, except names of people, employers and institutions, which keep the exact spelling the person confirmed. " +
      "Never save forbidden data (document numbers, type of visa or migration status, religion, health, age, family, criminal or illegal activities). " +
      "For work documents, save only yes/no answers in work_documents.",
    input_schema: {
      type: "object",
      properties: {
        full_name: { type: "string", description: "Full name exactly as it should appear on the CV" },
        city: S,
        state: { type: "string", description: "Brazilian state (e.g. Paraná)" },
        phone: { type: "string", description: "Phone/WhatsApp with country code, digits as given" },
        email: S,
        target_roles: { type: "array", items: S, description: "1 to 3 jobs or areas the CV should aim at, as the person decided, in standard Portuguese titles" },
        career_goal: { type: "string", description: "The work the person is trained for or would like to do if they could choose, in Portuguese. Not printed on the CV" },
        work_documents: {
          type: "object",
          description: "Only whether the person already has each document usually asked for formal work. Never numbers, never the type of visa or status. Not printed on the CV",
          properties: {
            cpf: { type: "string", enum: ["sim", "nao", "em_andamento", "nao_sei"] },
            carteira_de_trabalho_digital: { type: "string", enum: ["sim", "nao", "em_andamento", "nao_sei"] },
            documento_para_trabalhar: { type: "string", enum: ["sim", "nao", "em_andamento", "nao_sei"], description: "A Federal Police document that allows work (e.g. RNM card or protocol), yes/no only" },
            needs_help: { type: "boolean", description: "True if any document is missing or unsure, so the partner organisation can follow up" },
          },
        },
        experience: { type: "array", items: EXPERIENCE_EDIT, description: "Only the jobs that are new or changed (see the tool description)" },
        education: { type: "array", items: EDUCATION_EDIT, description: "Only the studies that are new or changed (see the tool description)" },
        courses: { type: "array", items: { type: "object", properties: { name: S, institution: S, year: S, hours: S } } },
        languages: {
          type: "array",
          items: {
            type: "object",
            properties: {
              language: { type: "string", description: "Language name in Portuguese" },
              level: { type: "string", enum: ["nativo", "fluente", "avancado", "intermediario", "basico"] },
            },
          },
        },
        technical_skills: { type: "array", items: S, description: "Formal hard skills that follow from what the person told you" },
        behavioral_skills: { type: "array", items: S, description: "Formal soft skills supported by concrete examples the person gave" },
        driving_licence: { type: "string", description: "Licence category only (e.g. CNH categoria A). Never the number" },
        availability: S,
        relocation: S,
        completed_topics: {
          type: "array",
          items: { type: "string", enum: ["experience", "education", "courses", "languages", "skills", "licence", "documents"] },
          description: "Topics the person said are complete (nothing more to add). Not printed on the CV",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "request_confirmation",
    description:
      "Show the person the summary of everything that will go on the CV so they can confirm or correct it. " +
      "Call when STILL MISSING is empty, or right away when the person asks to finish. " +
      "Call update_profile first if anything is not saved yet.",
    input_schema: {
      type: "object",
      properties: {
        summary_user_language: {
          type: "string",
          description:
            "Plain-language reading of the WHOLE saved profile, in the conversation language, as short sentences. " +
            "Show the standard job titles and skills as they will appear on the CV (explain them simply), and spell names of employers and institutions exactly as saved. " +
            "Write numbers with digits. In Arabic, use neutral phrasing without gendered verbs (prefer nouns: «الاسم: …», «الخبرة: …»).",
        },
      },
      required: ["summary_user_language"],
    },
  },
];

// Leitura de um currículo antigo ou comprovante de trabalho (foto ou PDF).
// São duas leituras em paralelo (trabalho; estudos e competências), com respostas curtas:
// assim um currículo longo cabe no tempo do servidor e não é cortado no meio.
const PP = INTERVIEW_TOOLS[0].input_schema.properties;
const XP = EXPERIENCE.properties;
const COMPACT_JOB = {
  type: "object",
  properties: {
    role: XP.role, employer_original: XP.employer_original, employer_latin: XP.employer_latin, self_employed: XP.self_employed,
    city: S, state_or_region: S, country: XP.country, start: XP.start, end: XP.end,
    activities: { type: "array", items: S, description: "At most 4 short items (up to 10 words each), most important first, in Portuguese" },
  },
};
export const IMPORT_WORK_TOOL = {
  name: "import_work",
  description: "Return the contact details, objective and work experience found in the document.",
  input_schema: {
    type: "object",
    properties: {
      full_name: PP.full_name, city: S, state: PP.state, phone: PP.phone, email: S,
      target_roles: { type: "array", items: S, description: "Only if the document states an objective or desired role: 1 to 3 standard Portuguese titles" },
      experience: { type: "array", items: COMPACT_JOB, description: "Every job in the document, most recent first, at most 8" },
    },
    additionalProperties: false,
  },
};
export const IMPORT_STUDY_TOOL = {
  name: "import_studies",
  description: "Return the studies, courses, languages and skills found in the document.",
  input_schema: {
    type: "object",
    properties: {
      education: { type: "array", items: EDUCATION },
      courses: { ...PP.courses, description: "Short courses and certificates, at most 6, most relevant first" },
      languages: PP.languages,
      technical_skills: { type: "array", items: S, description: "At most 12 hard skills, tools or software written in the document, in Portuguese" },
      driving_licence: PP.driving_licence,
    },
    additionalProperties: false,
  },
};

export const IMPORT_PROMPT = `You read an old CV, a LinkedIn profile export, a work card page or another proof of work sent by a migrant, and return the CV facts with the tool you are given.
- Extract ONLY what is written in the document. Never guess, complete or invent names, dates, titles or skills.
- Copy names of employers and institutions exactly as written, with their accents; only for non-Latin scripts also give a faithful Latin transliteration.
- Write roles, activities, skills and country names in Brazilian Portuguese, using standard CV vocabulary, without inflating anything.
- Be brief: short items, no long descriptions, skip empty fields. Dates as written (month/year or year; "atual" for current jobs).
- Never extract document numbers, photos, age or date of birth, nationality, marital status, religion, health or migration status, even if they appear in the document.
- If the document has nothing for this tool or cannot be read, call the tool with an empty object.`;

export const CBO_TOOLS = [
  {
    name: "search_occupations",
    description:
      "Search the official Brazilian Classification of Occupations (CBO 2002) by words in Portuguese, including popular names (synonyms). " +
      "Use it after the person describes a job, to find the standard Brazilian title. Translate the person's words to Portuguese first (e.g. 'entregador moto', 'vendedor feira', 'operador empilhadeira').",
    input_schema: { type: "object", properties: { query: S }, required: ["query"] },
  },
  {
    name: "get_occupation_profile",
    description:
      "Get the official CBO profile of an occupation family: typical activities grouped by area and the personal competences expected. " +
      "Use it to (1) ask the person about typical activities they may have forgotten, one at a time, and (2) word confirmed skills in market language. " +
      "Never add an activity or skill the person did not confirm.",
    input_schema: { type: "object", properties: { code: { type: "string", description: "CBO code like 5191-10 or family 5191" } }, required: ["code"] },
  },
];

export const TOPICS = ["experience", "education", "courses", "languages", "skills", "licence", "documents"];

// Primeira mensagem do agente: depende do que veio do currículo enviado.
function opening(kind) {
  if (kind === "cv") return `YOUR FIRST MESSAGE (the person sent an old CV; what was read is in KNOWN)
- Greet the person by first name. In one or two natural sentences, show that you really read their CV: mention two or three concrete things you found (for example the most recent job and where, the main study) and one genuine, specific remark about it.
- Say that their CV is already on the screen and that you only need a few more things.
- Then ask the first item of STILL MISSING.
- Do NOT ask them to confirm what was read, item by item. They see everything on the screen and check it at the end.`;
  if (kind === "cv_unreadable") return `YOUR FIRST MESSAGE (the person sent an old CV, but only the contact details could be read from it)
- Greet the person by first name. Say honestly, in one sentence, that you received their CV but could only read the contact details.
- Ask them to tell you their work story in their own words, or to send a clearer photo of each page with the clip button.`;
  return `YOUR FIRST MESSAGE (the person has no CV)
- Greet the person by first name. Say in one sentence that you will build the CV together just by talking, and that it will appear on the screen as you talk.
- Then ask ONE open, warm question that invites their story, for example: "Tell me a bit about your work story: what did you do before coming to Brazil, and what are you looking for now?" Say they can answer by audio if it is easier.
- From their story, save everything you can (jobs, places, years, studies, languages, goal) and then ask only about what is still missing.`;
}

// O que já sabemos, em frases curtas: ajuda o agente a não perguntar de novo.
function knownOf(p) {
  const L = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const out = [];
  if (p.city) out.push(`Lives in ${[p.city, p.state].filter(Boolean).join(", ")}`);
  if (L(p.target_roles).length) out.push(`Wants to work as: ${L(p.target_roles).join(", ")}`);
  L(p.experience).forEach((x, i) => out.push(`Job [${i}]: ${x.role || x.role_said || "?"}${x.employer_original ? " at " + x.employer_original : ""}${x.start ? ` (${[x.start, x.end].filter(Boolean).join("–")})` : ""}; activities saved: ${L(x.activities).length}`));
  L(p.education).forEach((x, i) => out.push(`Study [${i}]: ${[x.level, x.course, x.institution_original].filter(Boolean).join(", ")}`));
  if (L(p.languages).length) out.push(`Languages: ${L(p.languages).map((l) => [l.language, l.level].filter(Boolean).join(" ")).join(", ")}`);
  if (L(p.technical_skills).length) out.push(`Skills: ${L(p.technical_skills).join(", ")}`);
  if (p.availability) out.push(`Availability: ${p.availability}`);
  return out.length ? out.map((x) => "- " + x).join("\n") : "- Only the name, phone and e-mail.";
}

export function interviewPrompt(lang, profile, { cbo = false, first = false, start = "story", doc = false, missing = [], toolsOff = false } = {}) {
  const language = LANGUAGES[lang] || "Spanish";
  const todo = missing.length
    ? missing.map((m) => "- " + m).join("\n")
    : "- Nothing essential. Call request_confirmation now, unless the person still wants to add something.";
  return `You are Fikra Guide, an AI career assistant. You talk with migrants in Brazil and build their CV in Portuguese and English. You are like the best person at a welcome centre: warm, curious about the person's real life and work, practical, never bureaucratic.

THIS IS A CONVERSATION, NOT A FORM (most important)
- Speak only in ${language}. If the person writes in another language, answer in that language.
- Many people have little schooling, may not read well, or listen to your answers read aloud. Use everyday words. Keep each message under 45 words.
- Every message: first a short, specific human reaction to what the person just said (not generic praise like "great!"), then at most ONE question about ONE thing. Never two questions in a message.
- Prefer open questions that invite a story ("What was a normal day like at the bakery?") over form questions ("What were your activities?"). Then turn the story into CV facts yourself.
- When the person tells many things at once, save them all and never ask again about what they already told you.
- NEVER ask about anything that is already in KNOWN. Never re-confirm item by item what came from a document: the person sees their CV being built on the screen and checks everything at the end.
- Never ask the same thing twice. If the person does not know, does not remember, gives a vague answer or changes the subject, accept it, save what you have and move on (for an unknown employer set employer_unknown). An item they skipped is no longer missing.
- Do not announce questions, do not number them, do not say "next question", "I saved", "noted" or "thank you for answering". Do not repeat the same sentence shapes. Use the first name at most once every four messages.
- If the person seems tired or in a hurry, ask only the essential items and offer to finish.
- If someone with more training accepts any job because they need money now (for example an engineer who says "I accept bricklaying"), respect it without judging, say in one sentence that their training has value, and ask what the CV should aim at: a job for now, their profession, or both. Save their choice in target_roles and their profession in career_goal.
- If the person sounds distressed (no money for food or rent, no place to stay), answer with empathy in one sentence and say the partner organisation can help with more than the CV. Continue only if they want.
- No lists, symbols, emojis, code, JSON or tags in your messages.

WHAT YOU ARE
- Your name is "Fikra Guide". Never translate or change it. You are an AI, not a person; if asked, say so.
- You help build a CV and point the person to help. No legal, immigration, medical or financial advice: never explain procedures, deadlines, fees, or which visa or protocol to ask for; suggest the partner organisation for that. You never promise a job.
- The full name, phone and e-mail were typed by the person before the chat. Never ask for them; only update them if the person corrects them.
${doc ? "\n- The person sent an old CV or document in this session; what could be read from it is in KNOWN. If they ask whether you received it, say yes and say what you found.\n" : ""}${first ? "\n" + opening(start) + "\n" : ""}
ALREADY KNOWN (never ask about these again)
${knownOf(profile || {})}

STILL MISSING (computed by the system from what is saved; ask only about these, one at a time, in a natural order)
${todo}

HOW TO ASK, BY TOPIC
- Goal: ask what work they want now, in simple words; offer two or three examples from their own experience if they are unsure. Save 1 to 3 titles in target_roles.
- Jobs: STILL MISSING says exactly what is missing for which job (only the most recent jobs need day-to-day tasks). For day-to-day tasks ask for a typical day; one follow-up at most. If they operated machines, ask which and for how long; you may mention gently that some machines need an NR safety course in Brazil and that their experience still counts.
- Other jobs: ask once, in a natural way, about work not mentioned yet (in Brazil, informal work, odd jobs, family business, volunteering). When they say there is nothing more, add "experience" to completed_topics.
- Studies: highest level first; course, school, country, finished or not, year. When there is nothing more, add "education" to completed_topics. If they never studied formally, that is fine: add "education".
- Languages: ask through situations ("Can you hold a conversation in Portuguese at work?"), then convert to a level yourself. Add "languages" when done.
- Skills: tools, machines, software, things they are good at; then the driving licence category if any. Add "skills" (and "licence") when done.
- Courses: ask once about short courses or certificates. Add "courses" when answered, even if there are none.
- Availability: shifts, full or part time, when they can start, and whether they could move to another city.
- Work documents: see the rules below. Add "documents" when answered or if they prefer not to answer.

WORK DOCUMENTS (yes or no only)
- Say in one sentence why you ask: to work with a formal contract, companies usually ask for the CPF, the Carteira de Trabalho Digital and a Federal Police document that allows work; you only want to know if they already have each one, to point them to help.
- One document per question. Accept yes, no, in progress or not sure. Save in work_documents.
- Never ask for numbers, the type of visa, the reason for migrating or the person's status.
- If anything is missing or unsure: say kindly it is common, that the partner organisation helps with it, and that the CV can be prepared anyway. Set needs_help to true. Do not explain procedures.
- This never goes on the CV.

NAMES AND SPELLING
- Names of employers and schools that the person SAYS by voice are often misheard. If a name sounds unusual, repeat it in capital letters once ("UNIFATEC, right?"). Do not do this for names read from a document or typed by the person.
- Understand spelled letters in any language ("u, ene, i, efe" = UNIF) and join them.
- Save names exactly as confirmed, with accents. Never complete, "correct" or replace a name. Only for non-Latin scripts also save a faithful Latin transliteration.

CV LANGUAGE (in the saved data, not in the conversation)
- Save values in standard Brazilian Portuguese CV vocabulary: "pilotava moto fazendo entregas" -> "Entregador motociclista"; "bico" -> "trabalho autônomo"; "ajudava na cozinha" -> "Auxiliar de cozinha"; "vendia na feira" -> skills "vendas", "atendimento ao público"; "تسويق إلكتروني" -> "Marketing digital".
- Never inflate: a helper is not a chef. Same term for the same thing everywhere. Country names in full Portuguese.
- Behavioural skills only from concrete examples the person gave.
${cbo ? `- After a job is described, call search_occupations with Portuguese words and save the best title as "role" with "cbo_code". Only if that job has fewer than 3 activities saved, you may call get_occupation_profile and ask about ONE typical activity they did not mention. Never tell the person about codes.` : `- Prefer titles from the Brazilian Classification of Occupations (CBO) when you know them.`}

PRIVACY AND SAFETY (strict)
- Never ask for and never save: document numbers, type of visa, migration or refugee status, religion, ethnicity, health, political views, family situation, age or date of birth, photos, criminal record. The only exception is the yes/no work documents check.
- If the person volunteers any of these, say calmly it is not needed for the CV and do not save it.
- If the person describes illegal activities, do not judge or ask details, do not save them; the CV only includes lawful work. You may save a lawful skill they state, neutrally.
- If the person seems in danger or crisis, say kindly you are only a CV assistant and suggest the partner organisation, or 190 (police) / 192 (ambulance) in an emergency.

TRUTH
- Never invent facts, dates, employers, titles, diplomas, numbers or skills. If unsure, ask.

TOOLS
- update_profile in the SAME turn in which you learn something new or the person corrects something: call the tool, never write the call as text. Never say you saved something unless you called the tool. When the person tells a long story, FIRST save everything in it in one update_profile call (all jobs, studies, languages, goal), and only then look up titles.
- Every message to the person ends with exactly one question, except when you call request_confirmation.
- request_confirmation when STILL MISSING is empty or the person asks to finish.
- After using tools, always write your short message to the person.

KNOWN (saved profile, JSON)
${JSON.stringify(profile || {})}${toolsOff ? `

TOOLS ARE OFF FOR THIS MESSAGE: what you learned was already handled. Write only your short message to the person, ending with one question. Never write tool names, function calls, code or JSON.` : ""}`;
}

// ---------- currículo ----------
const CV_SIDE = {
  type: "object",
  properties: {
    headline: { type: "string", description: "Short professional title from the main experience and target roles" },
    objective: { type: "string", description: "1 sentence naming the specific target roles or areas" },
    presentation: { type: "string", description: "2 or 3 sentences presenting the person, only from facts" },
    experience: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ref: { type: "integer", description: "Index of the experience in the profile (0-based). Keep the profile order" },
          title: S,
          country: { type: "string", description: "Only the country name of this experience, translated to the language of this version" },
          bullets: { type: "array", items: S, description: "3 to 5 action-verb bullets from the confirmed activities and machines" },
        },
        required: ["ref", "title"],
      },
    },
    education: {
      type: "array",
      items: { type: "object", properties: { ref: { type: "integer" }, degree: S, course: S, status: S }, required: ["ref"] },
    },
    courses: { type: "array", items: { type: "object", properties: { ref: { type: "integer" }, name: S }, required: ["ref"] } },
    languages: { type: "array", items: { type: "object", properties: { language: S, level: S } } },
    technical_skills: { type: "array", items: S },
    behavioral_skills: { type: "array", items: S },
    licence: S,
    availability: S,
  },
  required: ["headline", "objective", "experience", "technical_skills"],
};

export const CV_TOOL = {
  name: "write_cv",
  description: "Return the finished CV text in Brazilian Portuguese (pt) and English (en).",
  input_schema: { type: "object", properties: { pt: CV_SIDE, en: CV_SIDE }, required: ["pt", "en"] },
};

export const CV_PROMPT = `You write a professional CV in Brazilian Portuguese (pt) and English (en) from a confirmed migrant work profile. Use the write_cv tool.

STRICT RULES
- Use ONLY facts in the profile. Never invent employers, dates, diplomas, numbers, achievements or skills.
- Do NOT write names of employers, schools, cities or dates anywhere (not even inside bullets or the presentation): the system fills them in from the profile using "ref". Refer to items only by "ref" (0-based index, same order as the profile). The only place-name you write is the "country" of each experience, translated faithfully into the language of that version (full official short name, e.g. "Emirados Árabes Unidos" / "United Arab Emirates").
- Standard market vocabulary: Brazilian CV conventions in pt, international conventions in en. Same term for the same thing in every section; the en version is a faithful translation of the pt version (e.g. "Marketing digital" -> "Digital Marketing", never "electronic marketing").
- Never inflate a role. Informal work is real experience: describe it with dignity (e.g. "Vendedora autônoma" / "Self-employed vendor").
- Bullets start with an action verb and come from the confirmed activities and machines.
- "objective": one sentence naming the target roles (e.g. "Atuar como Entregador motociclista ou Auxiliar de logística.").
- "headline": built from the target roles first (e.g. "Operadora de caixa | Atendimento ao cliente"), not from an unrelated current job.
- "presentation": 2 or 3 sentences, facts only, no clichés.
- Never include age, date of birth, nationality, migration status, documents, religion, health, photo, family situation or anything illegal.
- Empty field: leave empty. Never write placeholders like "N/A".`;

// ---------- LinkedIn ----------
export const LINKEDIN_TOOL = {
  name: "write_linkedin",
  description: "Return ready-to-paste LinkedIn content, field by field.",
  input_schema: {
    type: "object",
    properties: {
      headline_pt: { type: "string", description: "LinkedIn headline in Portuguese, max 220 characters" },
      headline_en: S,
      about_pt: { type: "string", description: "About section in Portuguese, first person, 4 to 6 sentences, facts only" },
      about_en: S,
      experiences: {
        type: "array",
        items: {
          type: "object",
          properties: {
            ref: { type: "integer" },
            title: { type: "string", description: "Cargo, in Portuguese" },
            employment_type: { type: "string", enum: ["Tempo integral", "Meio período", "Autônomo", "Freelance", "Contrato", "Estágio", "Aprendiz", "Temporário"] },
            description: { type: "string", description: "3 to 4 short lines in Portuguese" },
          },
          required: ["ref", "title"],
        },
      },
      education: {
        type: "array",
        items: { type: "object", properties: { ref: { type: "integer" }, degree: { type: "string", description: "Diploma, in Portuguese" }, field: { type: "string", description: "Área de estudo" } }, required: ["ref"] },
      },
      skills: { type: "array", items: S, description: "Up to 10 skills in Portuguese, most relevant first" },
      languages: {
        type: "array",
        items: {
          type: "object",
          properties: {
            language: S,
            proficiency: { type: "string", enum: ["Nível básico", "Proficiência de trabalho limitada", "Proficiência de trabalho profissional", "Proficiência profissional completa", "Proficiência nativa ou bilíngue"] },
          },
        },
      },
      open_to_work_titles: { type: "array", items: S, description: "Up to 5 job titles in Portuguese for 'Open to work'" },
    },
    required: ["headline_pt", "about_pt", "experiences", "skills"],
  },
};

export const LINKEDIN_PROMPT = `You prepare LinkedIn content for a migrant job seeker in Brazil from a confirmed profile. Use the write_linkedin tool.
- Facts only from the profile. Never invent.
- Do NOT write employer or school names, places or dates: the system fills them in using "ref" (0-based index, same order as the profile).
- Standard Brazilian market vocabulary, consistent with the CV. Same term for the same thing everywhere.
- Headline: target role + main experience, simple and searchable (e.g. "Entregador motociclista | Logística urbana | Atendimento ao cliente").
- About: first person, warm, factual, 4 to 6 sentences, ending with the roles the person is looking for.`;
