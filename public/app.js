// Fikra Guide — lógica da página.
// Nenhum dado é salvo em servidor: tudo fica na memória desta aba.

(() => {
  const $ = (id) => document.getElementById(id);
  const API = "/api/agent";
  const MAX_MESSAGES = 80;            // igual ao limite do servidor
  const WARN_AT = MAX_MESSAGES - 6;   // mostra as opções antes de chegar ao limite
  const SILENCE_MS = 2500;            // pausa que encerra a fala na chamada

  const state = { lang: null, messages: [], profile: {}, busy: false, cv: null, li: null, call: false };
  let t = window.I18N.en;

  // ---------- telas ----------
  function show(screen) {
    for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== "screen-" + screen;
    window.scrollTo(0, 0);
  }

  function applyLanguage(lang) {
    state.lang = lang;
    t = window.I18N[lang];
    document.documentElement.lang = t.speech;
    document.documentElement.dir = t.dir;
    const set = (id, text) => ($(id).textContent = text);
    set("consentTitle", t.consentTitle);
    $("consentList").replaceChildren(...t.consent.map((p) => el("li", {}, p)));
    set("agreeText", t.agree);
    set("consentNext", t.next);
    set("consentListen", "🔊 " + t.listen);
    set("tipsTitle", t.tipsTitle);
    $("tipsList").replaceChildren(...t.tips.map((p) => el("li", {}, p)));
    set("tipsListen", "🔊 " + t.listen);
    set("startBtn", t.tipsStart);
    set("contactTitle", t.contactTitle);
    set("nameLabel", t.nameLabel);
    set("phoneLabel", t.phoneLabel);
    set("emailLabel", t.emailLabel);
    set("presence", t.online);
    $("input").placeholder = t.placeholder;
    $("sendBtn").setAttribute("aria-label", t.send);
    $("micBtn").setAttribute("aria-label", t.mic);
    $("attachBtn").setAttribute("aria-label", t.attach);
    $("attachBtn").title = t.attach;
    $("callBtn").setAttribute("aria-label", t.call);
    $("callBtn").title = t.call;
    $("deleteAll").setAttribute("aria-label", t.deleteAll);
    $("deleteAll").title = t.deleteAll;
    set("recCancel", "✖ " + t.cancel);
    set("recSend", "➤ " + t.sendAudio);
    set("finishBtn", "✅ " + t.finish);
    set("confirmTitle", t.confirmTitle);
    set("listenBtn", "🔊 " + t.listen);
    set("yesBtn", t.confirmYes);
    set("fixBtn", t.confirmFix);
    set("limitText", t.limitTitle);
    set("limitFinish", "✅ " + t.finish);
    set("limitRestart", t.restart);
    set("talkBtn", "🎤 " + t.talkNow);
    set("sendNowBtn", "➤ " + t.sendNow);
    set("hangUpBtn", "📵 " + t.hangUp);
    set("cvTitle", t.cvTitle);
    set("printBtn", "🖨 " + t.print);
    set("liBtn", "in  " + t.toLinkedin);
    set("deleteAll2", t.deleteAll);
    set("tab-pt", window.CV_LABELS.pt.tab);
    set("tab-en", window.CV_LABELS.en.tab);
    set("liTitle", t.liTitle);
    set("liIntro", t.liIntro);
    set("liBack", t.back);
  }

  // ---------- utilidades ----------
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    for (const c of children) if (c !== null && c !== undefined && c !== "") node.append(c);
    return node;
  }
  const setStatus = (msg) => ($("status").textContent = msg || "");
  const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  function setBusy(b) {
    state.busy = b;
    for (const id of ["sendBtn", "yesBtn", "finishBtn", "limitFinish", "micBtn", "attachBtn"]) $(id).disabled = b;
    $("presence").textContent = b ? t.typing : t.online;
    $("typing")?.remove();
    if (b && !state.call) {
      $("messages").append(el("div", { class: "msg assistant typing", id: "typing" }, t.typing));
      scrollDown();
    }
  }

  async function callAgent(payload) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "error");
    return data;
  }

  // Letras soletradas viram uma palavra: "U N I F A T E C" → "UNIFATEC".
  // Junta 3+ maiúsculas seguidas, ou 4+ minúsculas (para não mexer em "e a o").
  // Letras de caixa diferente não se juntam: "U N I F A T E C e no" → "UNIFATEC e no".
  function joinSpelled(text) {
    const L = "A-Za-zÀ-ÿ";
    const re = new RegExp(
      `(^|[^${L}])((?:[A-ZÀ-Þ][\\s.\\-]+){2,}[A-ZÀ-Þ]|(?:[a-zß-ÿ][\\s.\\-]+){3,}[a-zß-ÿ])(?=$|[^${L}])`, "g");
    return (text || "").replace(re, (all, pre, seq) => pre + seq.replace(/[\s.\-]+/g, "").toUpperCase());
  }

  // ---------- fala (texto para voz) ----------
  const canSpeak = "speechSynthesis" in window;

  function pickVoice() {
    if (!canSpeak) return null;
    const voices = speechSynthesis.getVoices();
    const wanted = [t.speech.toLowerCase(), t.speech.slice(0, 2).toLowerCase(), ...(t.voiceFallback ? [t.voiceFallback] : [])];
    for (const w of wanted) {
      const v = voices.find((x) => x.lang.toLowerCase().replace("_", "-").startsWith(w));
      if (v) return v;
    }
    return null;
  }

  // Ajusta o texto para a voz ler melhor.
  function forSpeech(text) {
    let s = (text || "").replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, "").replace(/[*_#«»"]/g, "");
    s = s.replace(/\b(\d{4})\s*[-–]\s*(\d{4})\b/g, `$1 ${t.to} $2`);   // anos: 2019 a 2021
    if (state.lang === "ar") {
      s = s.replace(/\+/g, " زائد ")
        .replace(/\.(?=\s|$)/g, "،")                                   // a voz lia o ponto final
        .replace(/،\s*$/, "");
    }
    return s.trim();
  }

  // Fala o texto e chama onDone uma única vez quando termina (com reserva de tempo,
  // porque alguns navegadores não avisam o fim da fala).
  // Mesma forma da versão que funcionava (fala direto, sem atraso).
  function speak(text, onDone) {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); onDone && onDone(); } };
    const said = forSpeech(text);
    const timer = setTimeout(finish, 4000 + said.length * 90);
    if (!canSpeak || !said) { finish(); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(said);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = t.speech; }
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
  }
  const stopSpeaking = () => canSpeak && speechSynthesis.cancel();

  // ---------- escuta (voz para texto) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // Junta os trechos reconhecidos sem repetir: no Android o navegador às vezes
  // devolve o mesmo trecho mais de uma vez, ou o texto acumulado de novo.
  function collect(results) {
    let text = "";
    for (const r of results) {
      const s = (r[0]?.transcript || "").trim();
      if (!s) continue;
      const a = text.toLowerCase(), b = s.toLowerCase();
      if (!text || b.startsWith(a)) text = s;
      else if (a.endsWith(b) || a.includes(b)) continue;
      else text = text + " " + s;
    }
    return joinSpelled(text.trim());
  }

  const MIC_ERRORS = () => ({
    "language-not-supported": t.micUnsupported,
    "no-speech": t.micNoSpeech,
    "audio-capture": t.micNoDevice,
    "not-allowed": t.micBlocked,
    "service-not-allowed": t.micBlocked,
    "network": t.micNetwork,
    "hung": t.micHung,
  });

  // Abre o microfone. onEnd(texto, erro) é chamado UMA vez, quando termina.
  // Depois disso, qualquer resultado atrasado é ignorado (evita texto voltando).
  function listen({ continuous, onPreview, onEnd }) {
    const rec = new SR();
    let results = [], error = null, closed = false, cancelled = false, heardSound = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(watch);
      onEnd(cancelled ? "" : collect(results), cancelled ? null : error);
    };
    // Se o serviço de voz do navegador travar (não ouve nada e não termina),
    // a página desiste sozinha em vez de ficar "gravando" para sempre.
    let watch = null;
    const arm = () => {
      clearTimeout(watch);
      watch = setTimeout(() => {
        if (!heardSound && !results.length) error = "hung";
        try { rec.abort(); } catch { /* já parado */ }
        setTimeout(close, 400);
      }, heardSound ? 20000 : 10000);
    };
    rec.lang = t.speech;
    rec.interimResults = true;
    rec.continuous = continuous;
    rec.onsoundstart = () => { heardSound = true; arm(); };
    rec.onresult = (e) => {
      if (closed) return;
      results = Array.from(e.results);
      heardSound = true;
      arm();
      onPreview && onPreview(collect(results));
    };
    rec.onerror = (e) => { error = e.error; };
    rec.onend = close;
    try { rec.start(); arm(); } catch { closed = true; onEnd("", "start-failed"); }
    return {
      // parar e cancelar não dependem do navegador responder
      stop() { try { rec.stop(); } catch { /* já parado */ } setTimeout(close, 1500); },
      cancel() { cancelled = true; try { rec.abort(); } catch { /* já parado */ } close(); },
    };
  }

  // ---------- áudio estilo WhatsApp: toca, fala, toca de novo e envia ----------
  let note = null;

  function renderComposer() {
    const recording = !!note;
    const hasText = $("input").value.trim().length > 0;
    $("micBtn").textContent = recording ? "⏹" : "🎤";
    $("micBtn").classList.toggle("on", recording);
    $("micBtn").hidden = hasText && !recording;
    $("sendBtn").hidden = !hasText || recording;
    $("recBar").hidden = !recording;
    $("input").hidden = recording;
    $("attachBtn").hidden = recording;
  }

  function startNote() {
    if (!SR) { setStatus(t.micUnsupported); return; }
    if (state.busy) return;
    stopSpeaking();
    setStatus("");
    $("recPreview").textContent = t.recording;
    note = listen({
      continuous: true,
      onPreview: (text) => ($("recPreview").textContent = text || t.recording),
      onEnd: (text, error) => {
        const wasSending = note && note.sending;
        note = null;
        renderComposer();
        if (!wasSending) { if (error && error !== "aborted") setStatus(MIC_ERRORS()[error] || ""); return; }
        if (text) sendUser(text, { audio: true });
        else setStatus(MIC_ERRORS()[error] || t.micNoSpeech);
      },
    });
    renderComposer();
  }

  function sendNote() { if (note) { note.sending = true; note.stop(); } }
  function cancelNote() { if (note) { note.cancel(); } }

  // ---------- chamada: escuta contínua; uma pausa de 2,5 s envia ----------
  let callRec = null;
  let silenceTimer = null;
  let silentTries = 0;
  let heard = "";

  const callState = (s) => ($("callState").textContent = s);
  const caption = () => {}; // a chamada é só áudio: sem texto na tela

  function startCall() {
    if (!SR) { setStatus(t.micUnsupported); return; }
    if (state.busy) return;
    cancelNote();
    state.call = true;
    silentTries = 0;
    $("callScreen").hidden = false;
    const last = [...state.messages].reverse().find((m) => m.role === "assistant");
    if (!$("confirmCard").hidden) callSay([t.confirmTitle, $("confirmSummary").textContent, t.sayYes].join(" "));
    else if (last) callSay(last.content);
    else callListen();
  }

  function stopListening(send) {
    clearTimeout(silenceTimer);
    if (!callRec) return;
    if (send) callRec.stop(); else callRec.cancel();
  }

  function endCall() {
    state.call = false;
    stopListening(false);
    callRec = null;
    stopSpeaking();
    caption("");
    $("callScreen").hidden = true;
    setStatus("");
  }

  function isYes(text) {
    const s = text.toLowerCase().replace(/[.,!?¡¿،]/g, " ").trim();
    return (t.yesWords || []).some((w) => s === w || s.startsWith(w + " "));
  }

  function callListen() {
    if (!state.call || state.busy || callRec) return;
    stopSpeaking();
    heard = "";
    callState("🎤 " + t.callListening);
    caption("");
    $("sendNowBtn").disabled = false;
    callRec = listen({
      continuous: false, // como na versão que funcionava: termina sozinho na pausa
      onPreview: (text) => { heard = text; callState("🎤 " + t.callHearing); },
      onEnd: (text, error) => {
        clearTimeout(silenceTimer);
        callRec = null;
        if (!state.call) return;
        if (text) {
          silentTries = 0;
          callState(t.thinking);
          if (!$("confirmCard").hidden && isYes(text)) { addBubble("user", "🎤 " + text); generateCv(); }
          else sendUser(text, { audio: true });
          return;
        }
        if (error && !["no-speech", "aborted"].includes(error)) { callState(MIC_ERRORS()[error] || t.micNoSpeech); return; }
        silentTries += 1;
        if (silentTries < 3) callListen();
        else callState(t.tapToTalk);
      },
    });
  }

  // Depois de cada resposta do agente durante a chamada: fala e volta a ouvir.
  function callSay(text) {
    if (!state.call) return;
    callState("🔊 " + t.speaking);
    $("sendNowBtn").disabled = true;
    // No iPhone o microfone só abre com um toque: depois de falar, espera o "Falar".
    speak(text, callListen);
  }

  // ---------- conversa ----------
  const scrollDown = () => { const m = $("messages"); m.scrollTop = m.scrollHeight; };

  function addBubble(role, text) {
    const meta = el("span", { class: "meta" }, now());
    if (role === "assistant" && canSpeak) {
      const again = el("button", { type: "button", class: "replay", "aria-label": t.listen }, "🔊");
      again.addEventListener("click", () => speak(text));
      meta.prepend(again);
    }
    if (role === "user") meta.append(" ✓✓");
    const b = el("div", { class: "msg " + role, dir: "auto" }, text, meta);
    $("typing")?.remove();
    $("messages").append(b);
    scrollDown();
  }

  function updateControls() {
    $("finishBtn").hidden = !state.profile.full_name || !$("confirmCard").hidden;
    $("limitCard").hidden = true; // sem limite: a conversa usa só as últimas mensagens
  }

  // Manda só as últimas mensagens: tudo o que importa já está salvo no perfil,
  // então a conversa pode ser longa sem estourar o limite do servidor.
  function recent() {
    const keep = 40;
    let start = Math.max(0, state.messages.length - keep);
    while (start < state.messages.length && state.messages[start].role !== "user") start++;
    return state.messages.slice(start);
  }

  async function sendUser(text, { hidden = false, audio = false } = {}) {
    text = joinSpelled((text || "").trim());
    if (state.busy || !text) return;
    state.messages.push({ role: "user", content: text });
    if (!hidden) addBubble("user", (audio ? "🎤 " : "") + text);
    setBusy(true);
    setStatus("");
    let spoken = "";
    try {
      const data = await callAgent({ mode: "interview", lang: state.lang, messages: recent(), profile: state.profile });
      if (data.profile) state.profile = data.profile;
      if (data.reply) {
        state.messages.push({ role: "assistant", content: data.reply });
        setBusy(false);
        addBubble("assistant", data.reply);
        spoken = data.reply;
      }
      if (data.confirm) {
        showConfirm(data.confirm.summary_user_language);
        spoken = [spoken, t.confirmTitle, data.confirm.summary_user_language, t.sayYes].filter(Boolean).join(" ");
      }
    } catch {
      state.messages.pop();
      if (!hidden && !audio) { $("input").value = text; renderComposer(); }  // texto digitado volta para reenviar
      setStatus(t.error);
      spoken = t.error;
    } finally {
      setBusy(false);
      updateControls();
    }
    if (state.call) callSay(spoken);
  }

  // ---------- currículo antigo ou comprovante (foto ou PDF) ----------
  const MAX_FILE = 4 * 1024 * 1024;

  const readAsDataUrl = (file) => new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = fail;
    r.readAsDataURL(file);
  });

  // Fotos são reduzidas no próprio aparelho (até 1600 px, JPEG): enviam rápido e
  // continuam legíveis. PDF vai como está, até 4 MB.
  async function prepareFile(file) {
    if (file.type === "application/pdf") {
      if (file.size > MAX_FILE) throw new Error("too large");
      return { type: file.type, data: (await readAsDataUrl(file)).split(",")[1] };
    }
    if (!/^image\//.test(file.type)) throw new Error("type");
    const url = await readAsDataUrl(file);
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.85).split(",")[1];
    if (data.length * 3 / 4 > MAX_FILE) throw new Error("too large");
    return { type: "image/jpeg", data };
  }

  async function sendFile(file) {
    if (!file || state.busy) return;
    let prepared;
    try { prepared = await prepareFile(file); }
    catch { setStatus(t.docTooBig); return; }
    setBusy(true);
    setStatus(t.docReading);
    let ok = false;
    try {
      const data = await callAgent({ mode: "import", lang: state.lang, profile: state.profile, file: prepared });
      if (data.profile) state.profile = data.profile;
      ok = !!data.found;
      setStatus(ok ? "" : t.docError);
    } catch (e) {
      setStatus(/large|type/.test(String(e.message)) ? t.docTooBig : t.docError);
    } finally {
      setBusy(false);
    }
    if (ok) {
      addBubble("user", t.docBubble + " · " + file.name);
      sendUser(t.docSent, { hidden: true });
    }
  }

  function showConfirm(summary) {
    $("confirmSummary").textContent = summary || "";
    $("confirmCard").hidden = false;
    updateControls();
  }

  // ---------- currículo ----------
  async function generateCv() {
    if (!state.profile.full_name || state.busy) return;
    setBusy(true);
    setStatus(t.generating);
    if (state.call) { callState(t.generating); caption(""); }
    try {
      const { cv } = await callAgent({ mode: "cv", lang: state.lang, profile: state.profile });
      state.cv = cv;
      renderCv("pt", cv.pt);
      renderCv("en", cv.en);
      selectTab("pt");
      setStatus("");
      const wasCall = state.call;
      endCall();
      setBusy(false);
      show("cv");
      if (wasCall) speak(t.cvReady);
    } catch {
      setBusy(false);
      setStatus(t.error);
      if (state.call) callSay(t.error);
    }
  }

  function renderCv(lang, d) {
    const L = window.CV_LABELS[lang];
    const parts = [];
    const contact = [d.location, d.phone, d.email].filter(Boolean).join("  •  ");
    parts.push(el("header", {},
      el("h1", {}, d.name || ""),
      d.headline ? el("p", { class: "headline" }, d.headline) : null,
      contact ? el("p", { class: "contact" }, contact) : null));

    const section = (title, ...nodes) => {
      nodes = nodes.flat().filter(Boolean);
      if (nodes.length) parts.push(el("h2", {}, title), ...nodes);
    };
    const list = (items) => (items && items.length ? el("ul", {}, ...items.map((s) => el("li", {}, s))) : null);

    if (d.objective) section(L.objective, el("p", {}, d.objective));
    if (d.presentation) section(L.presentation, el("p", {}, d.presentation));

    section(L.experience, (d.experience || []).map((x) =>
      el("div", { class: "item" },
        el("div", { class: "item-head" }, el("strong", {}, x.title), x.period ? el("span", { class: "when" }, x.period) : null),
        (x.company || x.location) ? el("span", { class: "sub" }, [x.company, x.location].filter(Boolean).join(" — ")) : null,
        list(x.bullets))));

    section(L.education, (d.education || []).map((x) =>
      el("div", { class: "item" },
        el("div", { class: "item-head" },
          el("strong", {}, [x.degree, x.course].filter(Boolean).join(" — ")),
          (x.status || x.year) ? el("span", { class: "when" }, [x.status, x.year].filter(Boolean).join(", ")) : null),
        x.institution ? el("span", { class: "sub" }, x.institution) : null)));

    section(L.courses, list((d.courses || []).map((x) =>
      [x.name, x.institution, x.hours ? x.hours + "h" : "", x.year].filter(Boolean).join(" — "))));

    section(L.languages, list((d.languages || []).map((x) => (x.level ? `${x.language}: ${x.level}` : x.language))));

    const tech = list(d.technical_skills), soft = list(d.behavioral_skills);
    if (tech || soft) {
      parts.push(el("div", { class: "cols" },
        tech ? el("div", {}, el("h2", {}, L.technical), tech) : null,
        soft ? el("div", {}, el("h2", {}, L.behavioral), soft) : null));
    }
    if (d.licence) section(L.licence, el("p", {}, d.licence));
    if (d.availability) section(L.availability, el("p", {}, d.availability));

    parts.push(el("p", { class: "note" }, L.note));
    $("cv-" + lang).replaceChildren(...parts);
  }

  function selectTab(lang) {
    for (const l of ["pt", "en"]) {
      $("cv-" + l).hidden = l !== lang;
      $("tab-" + l).classList.toggle("active", l === lang);
      $("tab-" + l).setAttribute("aria-selected", String(l === lang));
    }
  }

  // ---------- LinkedIn passo a passo ----------
  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = el("textarea", {}, text);
      document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    btn.textContent = t.copied;
    setTimeout(() => (btn.textContent = t.copy), 1500);
  }

  function field(label, value) {
    if (value === undefined || value === null || value === "" || value === false) return null;
    const text = value === true ? "✓" : String(value);
    const btn = el("button", { type: "button", class: "secondary" }, t.copy);
    btn.addEventListener("click", () => copyText(text, btn));
    return el("div", { class: "field" },
      el("div", { class: "label" }, el("span", {}, label), value === true ? null : btn),
      el("div", { class: "value" }, text));
  }

  function liFields(key, li) {
    const F = window.LI_FIELDS;
    switch (key) {
      case "experiences":
        return (li.experiences || []).map((x) => el("div", { class: "group" },
          field(F.title, x.title), field(F.employment_type, x.employment_type), field(F.company, x.company),
          field(F.place, x.location), field(F.start, x.start),
          x.current ? field(F.current, true) : field(F.end, x.end), field(F.description, x.description)));
      case "education":
        return (li.education || []).map((x) => el("div", { class: "group" },
          field(F.school, x.school), field(F.degree, x.degree), field(F.field, x.field), field(F.end, x.end)));
      case "skills":
      case "open_to_work_titles":
        return (li[key] || []).map((s) => field(F[key], s));
      case "languages":
        return (li.languages || []).map((x) => el("div", { class: "group" },
          field(F.languages, x.language), field("Proficiência", x.proficiency || x.level)));
      default:
        return [field(F[key] || key, li[key])];
    }
  }

  function renderLinkedin(li) {
    const steps = (window.LI_STEPS[state.lang] || window.LI_STEPS.en).map(([title, text, keys]) =>
      el("li", {}, el("h3", {}, title), el("p", {}, text), ...keys.flatMap((k) => liFields(k, li)).filter(Boolean)));
    $("liSteps").replaceChildren(...steps);
  }

  async function openLinkedin() {
    show("li");
    if (state.li) return;
    $("liStatus").textContent = t.liLoading;
    $("liSteps").replaceChildren();
    $("liBtn").disabled = true;
    try {
      const { linkedin } = await callAgent({ mode: "linkedin", lang: state.lang, profile: state.profile });
      state.li = linkedin;
      renderLinkedin(linkedin);
      $("liStatus").textContent = "";
    } catch {
      $("liStatus").textContent = t.error;
    } finally {
      $("liBtn").disabled = false;
    }
  }

  // ---------- apagar tudo ----------
  function deleteAll() {
    if (!confirm(t.deleteConfirm)) return;
    endCall();
    cancelNote();
    location.reload(); // a memória da aba é descartada; nada foi salvo em servidor
  }

  // ---------- eventos ----------
  $("langButtons").replaceChildren(...Object.entries(window.I18N).map(([code, s]) => {
    const b = el("button", { type: "button", lang: s.speech, dir: s.dir }, s.name);
    b.addEventListener("click", () => { applyLanguage(code); show("consent"); });
    return b;
  }));
  if (canSpeak) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }

  $("consentListen").addEventListener("click", () => speak([t.consentTitle + ".", ...t.consent, t.agree].join(" ")));
  $("agreeBox").addEventListener("change", (e) => ($("consentNext").disabled = !e.target.checked));
  $("consentNext").addEventListener("click", () => { stopSpeaking(); show("tips"); });
  $("tipsListen").addEventListener("click", () => speak([t.tipsTitle + ".", ...t.tips].join(" ")));
  // Nome, telefone e e-mail vêm de um formulário antes da conversa:
  // o agente não precisa perguntar e o currículo sai com os dados digitados pela pessoa.
  function readContact() {
    const name = $("fullName").value.replace(/\s+/g, " ").trim();
    const phone = $("phone").value.trim();
    const email = $("email").value.trim();
    const digits = phone.replace(/\D/g, "");
    if (name.split(" ").filter((w) => w.length > 1).length < 2) return { error: t.nameError, field: "fullName" };
    if (digits.length < 8 || digits.length > 15 || /[^\d\s()+.-]/.test(phone)) return { error: t.phoneError, field: "phone" };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: t.emailError, field: "email" };
    return { profile: { full_name: name, phone, email } };
  }

  $("contactForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = readContact();
    $("contactError").hidden = !c.error;
    if (c.error) {
      $("contactError").textContent = c.error;
      $(c.field).focus();
      return;
    }
    state.profile = { ...state.profile, ...c.profile };
    stopSpeaking();
    show("chat");
    $("callBtn").hidden = !SR;
    renderComposer();
    sendUser(t.starter, { hidden: true });
  });
  $("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("input").value;
    $("input").value = "";
    $("input").style.height = "";
    renderComposer();
    sendUser(text);
  });
  $("input").addEventListener("input", () => {
    const i = $("input");
    i.style.height = "";
    i.style.height = Math.min(i.scrollHeight, 128) + "px";
    renderComposer();
  });
  $("input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("composer").requestSubmit(); }
  });
  $("micBtn").addEventListener("click", () => (note ? sendNote() : startNote()));
  $("attachBtn").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    sendFile(file);
  });
  $("recSend").addEventListener("click", sendNote);
  $("recCancel").addEventListener("click", cancelNote);
  $("callBtn").addEventListener("click", startCall);
  $("hangUpBtn").addEventListener("click", endCall);
  $("sendNowBtn").addEventListener("click", () => stopListening(true));
  $("talkBtn").addEventListener("click", () => {     // interrompe a fala e escuta
    if (!state.call || state.busy) return;
    silentTries = 0;
    if (callRec) return;
    stopSpeaking();
    callListen();
  });
  $("finishBtn").addEventListener("click", () => sendUser(t.finishNow, { hidden: true }));
  $("limitFinish").addEventListener("click", () => sendUser(t.finishNow, { hidden: true }));
  $("limitRestart").addEventListener("click", deleteAll);
  $("listenBtn").addEventListener("click", () => speak($("confirmSummary").textContent));
  $("fixBtn").addEventListener("click", () => { $("confirmCard").hidden = true; updateControls(); setStatus(t.fixHint); $("input").focus(); });
  $("yesBtn").addEventListener("click", generateCv);
  $("tab-pt").addEventListener("click", () => selectTab("pt"));
  $("tab-en").addEventListener("click", () => selectTab("en"));
  $("printBtn").addEventListener("click", () => window.print());
  $("liBtn").addEventListener("click", openLinkedin);
  $("liBack").addEventListener("click", () => show("cv"));
  $("deleteAll").addEventListener("click", deleteAll);
  $("deleteAll2").addEventListener("click", deleteAll);

  window.__fikra = { joinSpelled, forSpeech, state }; // usado nos testes
  show("lang");
})();
