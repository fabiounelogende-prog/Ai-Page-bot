const fs = require('fs');
const path = require('path');
const axios = require('axios');

// ============================================================
//  LUMIN IA v2 : tout est dans ce fichier
//  (IA, mémoire, noms, vision, image, VOIX, écoute des vocaux,
//   chanson, anime, Pinterest, vraie carte)
//  Variables Render conseillées : POLLI_KEY (clé gratuite sur enter.pollinations.ai),
//  ADMIN_IDS (ids Messenger séparés par des virgules)
// ============================================================

// ===================== CONFIG =====================
const GPT_URL = 'https://xalman-apis.vercel.app/api/gpt-5-mini';
const NOVA_URL = 'https://xalman-apis.vercel.app/api/nova-ai';
const ANIME_URL = 'https://xalman-apis.vercel.app/api/animesearch';
const SONG_URL = 'https://xalman-apis.vercel.app/api/ai-song';
const PINTEREST_API = 'https://zetbot-page.onrender.com/api/pinterest';
const LYRICS_API = 'https://lyric-stream-api.onrender.com/api/lyrics';
const TIKTOK_API = 'https://azadx69x-all-apis-top.vercel.app/api/tiktok';
const EDIT_API = 'https://azadx69x.is-a.dev/api/editor';

// Pollinations : nouvelle API unifiée (gen.pollinations.ai), l'ancienne sert de secours
const GEN = 'https://gen.pollinations.ai';
const POLLI_TEXT_LEGACY = 'https://text.pollinations.ai/openai';
const POLLI_IMAGE_LEGACY = 'https://image.pollinations.ai/prompt';
const POLLI_KEY = process.env.POLLI_KEY || process.env.POLLI_TOKEN || process.env.POLLINATIONS_API_KEY || '';
const POLLI_MODEL = process.env.POLLI_MODEL || 'openai';
const POLLI_STT_MODEL = process.env.POLLI_STT_MODEL || 'whisper-large-v3';
const VOICE = process.env.LUMIN_VOICE || 'nova'; // alloy, echo, fable, onyx, nova, shimmer

const SONG_DEFAULT_SECONDS = 30; // 5 à 120
const BOT_NAME = 'Lumin IA';
const CREATOR = 'Célestin Olua';
const CREATOR_BIO = [
  `${CREATOR} 🇨🇩 est le créateur de ${BOT_NAME}.`
  // Ajoute ici d'autres infos vraies, une par ligne.
].join(' ');

const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map(id => id.trim()).filter(Boolean);

const USE_LOCAL_HISTORY = true;
const MAX_HISTORY_CHARS = 3000;
const FLAT_HISTORY_CHARS = 900; // les moteurs GET ont une URL limitée
const MAX_REPLY_CHARS = 1800;
const PIN_TTL_MS = 15 * 60 * 1000;
const IMAGE_TTL_MS = 10 * 60 * 1000;
const NAME_RETRY_MS = 10 * 60 * 1000;

const WELCOME = [
  '✨ Lumin IA : une nouvelle ère commence ! ✨',
  '',
  '🎨 imagine [idée] : je crée une image',
  '🎵 chanson [idée] : je compose une musique (ex : chanson 45 rumba joyeuse)',
  '🎙️ say [texte] : je te parle en vocal',
  '🔊 voix on / voix off : je réponds toujours en vocal. Envoie-moi aussi un vocal, je l’écoute !',
  '📌 pin [mot] : catalogue Pinterest',
  '🗺️ map [lieu] : vraie carte',
  '🎌 anime [nom] : fiche d’un anime',
  '📜 paroles [titre] : les paroles d’une chanson',
  '🎞️ tiktok [mot] : une vidéo TikTok',
  '🖌️ envoie une image puis écris “modifie…” : je retouche ta photo',
  '🔎 recherche [sujet] : infos en temps réel sur le web',
  '🌟 gemini [question] : IA + recherche Google en direct · gemini image [idée]',
  '🌍 météo [ville] · taux 100 usd en cdf · crypto bitcoin',
  '👁️ envoie une image : je la regarde, puis pose-moi des questions dessus',
  '🧠 pose-moi n’importe quelle question',
  '🧹 reset : j’efface la mémoire',
  '',
  '⚡ Imaginez sans limites. Créez sans frontières. 🚀'
].join('\n');

// ===================== TEXTE =====================
const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

function toSmallCaps(text) {
  return String(text)
    .split(/(https?:\/\/\S+)/g)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.normalize('NFD').replace(/[a-zA-Z]/g, ch => SMALL_CAPS[ch.toLowerCase()] || ch).normalize('NFC')
    )
    .join('');
}

function splitText(text, max = 1800) {
  const src = String(text || '');
  if (src.length <= max) return [src];
  const parts = [];
  let cur = '';
  for (const line of src.split('\n')) {
    if ((cur + '\n' + line).length > max) {
      if (cur.trim()) parts.push(cur.trim());
      cur = line;
      while (cur.length > max) {
        parts.push(cur.slice(0, max));
        cur = cur.slice(max);
      }
    } else {
      cur += (cur ? '\n' : '') + line;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.length ? parts : [src.slice(0, max)];
}

function cleanMarkdown(text) {
  return String(text || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`{1,3}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Texte prêt à être lu à voix haute (sans emojis, liens ni symboles)
function cleanForSpeech(text) {
  return cleanMarkdown(text)
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[*_~#>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

// Coupe proprement une réponse trop longue (à la fin d'une phrase)
function limitReply(text, max = 800) {
  const src = String(text || '').trim();
  if (src.length <= max) return src;
  const cut = src.slice(0, max);
  const idx = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('.\n'), cut.lastIndexOf('\n'));
  if (idx > max * 0.4) return cut.slice(0, idx + 1).trim();
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut).trim() + '…';
}

// ===================== MÉMOIRE =====================
// Sur l'offre gratuite de Render, le disque est effacé à chaque redéploiement.
const DB_FILE = path.join(__dirname, '..', 'data', 'lumin_memory.json');
const MEMORY_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_HISTORY = 200;

function load() {
  try {
    if (!fs.existsSync(DB_FILE)) return {};
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const db = load();
let timer = null;

function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(db));
    } catch (error) {
      console.error('Sauvegarde mémoire impossible :', error.message);
    }
  }, 400);
}

function getUser(id) {
  if (!db[id]) {
    db[id] = {
      name: null, firstName: null, customName: null,
      epoch: 0, messages: 0, history: [], voice: false,
      firstSeen: Date.now(), lastSeen: Date.now()
    };
  }
  if (!Array.isArray(db[id].history)) db[id].history = [];
  return db[id];
}

function addHistory(id, sender, text) {
  const user = getUser(id);
  const now = Date.now();
  user.history.push({ sender, text: String(text).slice(0, 1500), time: now });
  user.history = user.history.filter(h => now - h.time <= MEMORY_MS).slice(-MAX_HISTORY);
  if (sender === 'user') user.messages++;
  user.lastSeen = now;
  save();
}

function clearHistory(id) {
  const user = getUser(id);
  user.history = [];
  user.epoch = (user.epoch || 0) + 1;
  save();
}
const store = { getUser, addHistory, clearHistory, save };

// ===================== MÉDIAS =====================
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// Message d'erreur renvoyé par l'API (ex : "API key not valid"), pour savoir POURQUOI ça échoue
const apiMsg = e => {
  const d = e?.response?.data;
  const m = d?.error?.message || d?.error || d?.message;
  return typeof m === 'string' ? m.replace(/\s+/g, ' ').slice(0, 90) : '';
};
const errReason = e => String(
  e?.response?.status ? `HTTP ${e.response.status}${apiMsg(e) ? ' · ' + apiMsg(e) : ''}` : e?.code || e?.message || 'erreur'
).slice(0, 170);
const polliHeaders = () => (POLLI_KEY ? { Authorization: `Bearer ${POLLI_KEY}` } : {});
const keyParam = () => (POLLI_KEY ? `&key=${encodeURIComponent(POLLI_KEY)}` : '');

// Réessaie sur 429 (trop de requêtes) et sur les erreurs serveur 5xx
async function withRetry(fn, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (error) {
      const status = error.response?.status;
      if (i < tries - 1 && (status === 429 || status >= 500)) {
        await sleep(status === 429 ? 10000 : 2500);
        continue;
      }
      throw error;
    }
  }
}

async function downloadBuffer(url, timeout = 30000) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    timeout
  });
  return {
    buffer: Buffer.from(res.data),
    mime: String(res.headers['content-type'] || 'image/jpeg').split(';')[0]
  };
}

// 🎨 Image : API unifiée, puis variantes, puis ancienne API
async function generateImage(prompt) {
  const gem = await geminiImage(prompt);
  if (gem) return gem;

  const enc = encodeURIComponent(String(prompt).slice(0, 600));
  const seed = Math.floor(Math.random() * 1e6);
  const attempts = [
    { url: `${GEN}/image/${enc}?model=flux&width=1024&height=1024&nologo=true&seed=${seed}${keyParam()}`, auth: true },
    { url: `${GEN}/image/${enc}?width=1024&height=1024&seed=${seed}${keyParam()}`, auth: true },
    { url: `${POLLI_IMAGE_LEGACY}/${enc}?model=flux&width=1024&height=1024&nologo=true&seed=${seed}`, auth: false }
  ];

  let last;
  for (const a of attempts) {
    try {
      const res = await withRetry(
        () => axios.get(a.url, { responseType: 'arraybuffer', timeout: 120000, headers: a.auth ? polliHeaders() : {} }),
        2
      );
      const mime = String(res.headers['content-type'] || '').split(';')[0];
      if (!mime.startsWith('image')) throw new Error('Pas une image');
      return { buffer: Buffer.from(res.data), mime };
    } catch (error) {
      last = error;
      console.error('Image en échec :', error.response?.status || error.message);
    }
  }
  throw last || new Error('Génération impossible');
}

// 🗺️ Vraie carte : géocodage OpenStreetMap + image statique (secours : image IA)
async function getMapImage(location) {
  try {
    const geo = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: { q: location, format: 'json', limit: 1 },
      headers: { 'User-Agent': 'LuminBot/2.0' },
      timeout: 15000
    });
    const p = geo.data?.[0];
    if (!p) throw new Error('Lieu introuvable');

    const lat = Number(p.lat).toFixed(5);
    const lon = Number(p.lon).toFixed(5);
    const link = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
    const name = String(p.display_name || location).slice(0, 200);

    const urls = [
      `https://staticmap.openstreetmap.de/staticmap.php?center=${lat},${lon}&zoom=13&size=800x600&markers=${lat},${lon},red-pushpin`
    ];
    for (const url of urls) {
      try {
        const img = await downloadBuffer(url, 25000);
        if (img.mime.startsWith('image')) return { ...img, link, name };
      } catch (error) {
        console.error('Carte statique :', error.message);
      }
    }
    const ai = await generateImage(`Realistic satellite map view centered on ${location} with a red pin marker`);
    return { ...ai, link, name };
  } catch (error) {
    console.error('Carte :', error.message);
    const ai = await generateImage(`Realistic satellite map view of ${location} with a red pin marker`);
    return { ...ai, link: `https://www.google.com/maps/search/${encodeURIComponent(location)}`, name: location };
  }
}

// 🔊 VOIX : trois moteurs de secours, texte long accepté
function splitSpeech(text, max = 190) {
  const sentences = String(text).match(/[^.!?;:\n]+[.!?;:]*/g) || [text];
  const chunks = [];
  let cur = '';
  for (const s of sentences.map(x => x.trim()).filter(Boolean)) {
    if ((cur + ' ' + s).trim().length <= max) {
      cur = (cur + ' ' + s).trim();
    } else {
      if (cur) chunks.push(cur);
      cur = s;
      while (cur.length > max) {
        const cut = cur.lastIndexOf(' ', max) > 40 ? cur.lastIndexOf(' ', max) : max;
        chunks.push(cur.slice(0, cut).trim());
        cur = cur.slice(cut).trim();
      }
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function ttsPollinations(text) {
  const res = await axios.get(`${GEN}/audio/${encodeURIComponent(text.slice(0, 700))}?voice=${VOICE}${keyParam()}`, {
    responseType: 'arraybuffer', timeout: 60000, headers: polliHeaders()
  });
  const mime = String(res.headers['content-type'] || '').split(';')[0];
  if (!mime.startsWith('audio')) throw new Error('Pas de son renvoyé');
  return { buffer: Buffer.from(res.data), mime: 'audio/mpeg' };
}

async function ttsLegacy(text) {
  const res = await axios.get(
    `https://text.pollinations.ai/${encodeURIComponent(text.slice(0, 700))}?model=openai-audio&voice=${VOICE}`,
    { responseType: 'arraybuffer', timeout: 60000 }
  );
  const mime = String(res.headers['content-type'] || '').split(';')[0];
  if (!mime.startsWith('audio')) throw new Error('Pas de son renvoyé');
  return { buffer: Buffer.from(res.data), mime: 'audio/mpeg' };
}

async function ttsGoogle(text) {
  const chunks = splitSpeech(text).slice(0, 6);
  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=fr&q=${encodeURIComponent(chunk)}`;
    const { buffer } = await downloadBuffer(url, 20000);
    buffers.push(buffer);
  }
  if (!buffers.length) throw new Error('Texte vide');
  return { buffer: Buffer.concat(buffers), mime: 'audio/mpeg' };
}

async function textToSpeech(text) {
  const clean = String(text).trim();
  if (!clean) throw new Error('Texte vide');
  const order = POLLI_KEY ? [ttsPollinations, ttsGoogle, ttsLegacy] : [ttsGoogle, ttsPollinations, ttsLegacy];
  let last;
  for (const fn of order) {
    try {
      return await fn(clean);
    } catch (error) {
      last = error;
      console.error(`Voix ${fn.name} en échec :`, error.response?.status || error.message);
    }
  }
  throw last || new Error('Voix indisponible');
}

// 🎧 Écoute un vocal de l'utilisateur (Whisper)
async function transcribeAudio(url) {
  const file = await downloadBuffer(url, 30000);
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mime || 'audio/mp4' }), 'voice.mp4');
  form.append('model', POLLI_STT_MODEL);
  form.append('language', 'fr');

  const res = await fetch(`${GEN}/v1/audio/transcriptions`, {
    method: 'POST',
    headers: polliHeaders(),
    body: form
  });
  const data = await res.json().catch(() => null);
  const text = data?.text;
  if (!res.ok || !text || !String(text).trim()) {
    throw new Error(data?.error?.message || `transcription ${res.status}`);
  }
  return String(text).trim();
}

// 👁️ Vision Gemini : clés lues dans l'environnement Render (jamais écrites dans le code)
//   GEMINI_API_KEY_GPT4 (principale), GEMINI_API_KEY_FALLBACK (secours), GEMINI_API_KEY (au choix)
//   GEMINI_MODELS (facultatif) : modèles séparés par des virgules
// UN SEUL TOKEN : GEMINI_API_KEY_GPT4 sert pour la vision, le chat, la recherche et les images.
// (si elle est absente, on prend GEMINI_API_KEY ou GEMINI_KEY ou GOOGLE_API_KEY, toujours une seule clé)
const geminiKeys = () => {
  const key = [process.env.GEMINI_API_KEY_GPT4, process.env.GEMINI_API_KEY, process.env.GEMINI_KEY, process.env.GOOGLE_API_KEY]
    .map(k => String(k || '').trim())
    .find(k => k.length > 20 && !/ta[_ ]cl[ée]|cl[ée] api/i.test(k));
  return key ? [key] : [];
};
const geminiModels = () =>
  (process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-3.1-flash-lite-preview')
    .split(',').map(m => m.trim()).filter(Boolean);

// Gemini 3 : "thinkingLevel" (low = le plus bas valable partout). Gemini 2.x : "thinkingBudget" à 0.
function geminiThinking(model) {
  return /^gemini-2\./.test(String(model)) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
}

// Un seul endroit pour appeler Gemini. Si le modèle refuse le réglage de réflexion (400), on réessaie sans.
async function geminiCall(model, key, body, { timeout = 40000, maxBodyLength, thinking = true } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const cfg = { headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, timeout };
  if (maxBodyLength) cfg.maxBodyLength = maxBodyLength;

  const gen = { ...(body.generationConfig || {}) };
  if (thinking) gen.thinkingConfig = geminiThinking(model);
  // La réflexion de Gemini 3 consomme aussi des "tokens de sortie" : on garde de la marge
  if (gen.maxOutputTokens && /^gemini-3/.test(model)) gen.maxOutputTokens += 500;

  try {
    return await axios.post(url, { ...body, generationConfig: gen }, cfg);
  } catch (error) {
    if (error.response?.status === 400 && gen.thinkingConfig) {
      const { thinkingConfig, ...rest } = gen;
      return axios.post(url, { ...body, generationConfig: rest }, cfg);
    }
    throw error;
  }
}

// Recherche Google (grounding) : sur Gemini 3, elle demande un compte avec facturation activée.
// On essaie donc aussi des modèles 2.5. Modifiable avec GEMINI_SEARCH_MODELS.
const geminiSearchModels = () =>
  (process.env.GEMINI_SEARCH_MODELS || 'gemini-3.8-flash,gemini-2.5-flash,gemini-2.5-flash-lite')
    .split(',').map(m => m.trim()).filter(Boolean);

// 👁️ Consigne de vision : Lumin VOIT vraiment l'image, connaît l'utilisateur, l'historique
// et sa description précédente (pour ne jamais se répéter)
function visionSystem(ctx = {}) {
  return [
    `Tu es "${BOT_NAME}", créé par "${CREATOR}". Tu VOIS réellement l'image jointe : base-toi uniquement sur ce qui est visible, n'invente rien. Si un détail est flou ou illisible, dis-le.`,
    ctx.name ? `Prénom de l'utilisateur : ${ctx.name}.` : '',
    ctx.history ? `Conversation récente :\n${ctx.history}` : '',
    `Date et heure actuelles à Kinshasa : ${getTime()}. Tu as accès à la recherche Google en direct : si l'image montre quelque chose dont l'info peut avoir changé (personne publique, produit, prix, lieu, match, actualité, événement), vérifie sur le web et donne l'info la plus récente, avec sa date.`,
    ctx.lastDesc ? `Ta description précédente de CETTE image (NE LA RÉPÈTE PAS, réponds seulement à la nouvelle question ou apporte du nouveau) : ${ctx.lastDesc}` : '',
    `Réponds précisément à la question, sans la recopier. Français naturel, ton pote, 1-2 emojis, 2 à 6 lignes (plus si on demande des détails), sans markdown ni lien.`
  ].filter(Boolean).join('\n');
}

// Question de suivi sur l'image récente ("que dit le texte sur la photo ?", "quelle couleur ?"...)
function detectImageFollowup(text) {
  const t = String(text).toLowerCase().replace(/[’`]/g, "'").trim();
  if (!t || t.length > 120) return false;
  // Une demande de création n'est pas une question sur l'image
  if (/^(?:dessine|g[ée]n[èe]re|cr[ée]e|fabrique|imagine|fais)\b/.test(t)) return false;
  return /\b(image|photo|capture|screenshot|dessus|dedans|cette pic)\b/.test(t) ||
    /\b(que dit|que vois-tu|lis |traduis|combien (?:de|y a)|quelle couleur|qui est (?:sur|dans)|c'est quoi (?:ça|ce|cet))\b/.test(t);
}

async function geminiVision(img, question, ctx = {}) {
  const keys = geminiKeys();
  if (!keys.length) return null;

  const mimeType = ['image/png', 'image/webp', 'image/jpeg', 'image/gif'].includes(img.mime) ? img.mime : 'image/jpeg';
  const b64 = img.buffer.toString('base64');
  const system = visionSystem(ctx);
  const body = grounded => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: question }, { inline_data: { mime_type: mimeType, data: b64 } }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1200 },
    ...(grounded ? { tools: [{ google_search: {} }] } : {})
  });

  // 1) avec recherche Google en direct (temps réel), 2) sans, si le compte ne la permet pas
  const plan = [
    ...geminiSearchModels().slice(0, 2).map(model => ({ model, grounded: true })),
    ...geminiModels().slice(0, 3).map(model => ({ model, grounded: false }))
  ];

  const key = keys[0];
  let attempts = 0;
  for (const step of plan) {
    if (attempts >= 5) break; // chaque tentative renvoie l'image en base64
    attempts++;
    try {
      const { data } = await geminiCall(step.model, key, body(step.grounded), { timeout: 30000, maxBodyLength: 8 * 1024 * 1024 });
      const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      if (text.length > 1) {
        geminiVision.live = step.grounded;
        return text.replace(/\[\d+\]/g, '').trim();
      }
    } catch (error) {
      geminiVision.lastError = errReason(error);
      console.error(`Gemini vision ${step.model}${step.grounded ? ' (web)' : ''} en échec :`, error.response?.status || error.message);
      if ([401, 403].includes(error.response?.status) && !step.grounded) break; // clé refusée
    }
  }
  return null;
}

// 💬 Gemini texte (chat). grounded = true : recherche Google en temps réel
async function geminiChat(messages, maxTokens, grounded = false) {
  const keys = geminiKeys();
  if (!keys.length) throw new Error('pas de clé Gemini');
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const contents = [];
  for (const m of messages.filter(x => x.role !== 'system')) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts[0].text += '\n' + String(m.content);
    else contents.push({ role, parts: [{ text: String(m.content) }] });
  }
  while (contents.length && contents[0].role === 'model') contents.shift();

  let attempts = 0;
  let last;
  for (const key of keys) {
    for (const model of (grounded ? geminiSearchModels() : geminiModels())) {
      if (attempts >= 3) break;
      attempts++;
      try {
        const body = {
          contents,
          generationConfig: { temperature: 0.8, maxOutputTokens: maxTokens || 700 }
        };
        if (system) body.systemInstruction = { parts: [{ text: system }] };
        if (grounded) body.tools = [{ google_search: {} }];
        const { data } = await geminiCall(model, key, body, { timeout: 40000 });
        const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
        if (text) return data;
      } catch (error) {
        last = error;
        console.error(`Gemini chat ${model} en échec :`, error.response?.status || error.message);
        if ([401, 403].includes(error.response?.status)) break; // clé refusée : on passe à la clé suivante
      }
    }
  }
  throw last || new Error('Gemini indisponible');
}

// 🎨 Gemini image : génère (ou modifie si srcImg est fourni). Modèles : GEMINI_IMAGE_MODELS
async function geminiImage(prompt, srcImg) {
  const keys = geminiKeys();
  if (!keys.length) return null;
  const models = (process.env.GEMINI_IMAGE_MODELS || 'gemini-3.1-flash-lite-image,gemini-3.1-flash-image,gemini-nano-banana-2.1')
    .split(',').map(m => m.trim()).filter(Boolean);
  // Sans consigne claire, Gemini répond parfois par du texte : on lui demande explicitement une image
  const parts = [{ text: srcImg ? String(prompt).slice(0, 800) : `Create a beautiful, detailed, high-quality image: ${String(prompt).slice(0, 800)}` }];
  if (srcImg) parts.push({ inline_data: { mime_type: srcImg.mime || 'image/jpeg', data: srcImg.buffer.toString('base64') } });

  let attempts = 0;
  for (const key of keys) {
    for (const model of models) {
      if (attempts >= 3) break;
      attempts++;
      try {
        const { data } = await geminiCall(
          model, key,
          { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } },
          { timeout: 90000, maxBodyLength: 8 * 1024 * 1024, thinking: false }
        );
        const out = (data?.candidates?.[0]?.content?.parts || []).find(x => (x.inlineData || x.inline_data)?.data);
        if (out) {
          const d = out.inlineData || out.inline_data;
          return { buffer: Buffer.from(d.data, 'base64'), mime: d.mimeType || d.mime_type || 'image/png' };
        }
      } catch (error) {
        geminiImage.lastError = errReason(error);
        console.error(`Gemini image ${model} en échec :`, error.response?.status || error.message);
        if ([401, 403].includes(error.response?.status)) break; // clé refusée : on passe à la clé suivante
      }
    }
  }
  return null;
}

// 👁️ Vision (avec contexte : prénom, historique, description précédente)
async function analyzeImage(imageUrl, question, ctx = {}) {
  const q = question || 'Que vois-tu sur cette image ? Décris l\'essentiel.';
  const img = await downloadBuffer(imageUrl, 30000);

  // 1) Gemini (si une clé est définie sur Render), 2) Pollinations en secours
  const gem = await geminiVision(img, q, ctx);
  if (gem) return gem;

  const content = [
    { type: 'text', text: q },
    { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.buffer.toString('base64')}` } }
  ];
  const body = {
    model: POLLI_MODEL,
    messages: [{ role: 'system', content: visionSystem(ctx) }, { role: 'user', content }],
    max_tokens: 700
  };

  const targets = [
    { url: `${GEN}/v1/chat/completions`, headers: polliHeaders() },
    { url: POLLI_TEXT_LEGACY, headers: {} }
  ];
  let last;
  for (const t of targets) {
    try {
      const { data } = await withRetry(() => axios.post(t.url, body, { timeout: 90000, headers: t.headers }), 2);
      const text = data?.choices?.[0]?.message?.content;
      if (text) return text;
      throw new Error('Aucune description reçue.');
    } catch (error) {
      last = error;
      console.error('Vision en échec :', error.response?.status || error.message);
    }
  }
  try {
    const url = `https://text.pollinations.ai/${encodeURIComponent(q)}?model=openai&image=${encodeURIComponent(imageUrl)}`;
    const { data } = await axios.get(url, { timeout: 90000 });
    const text = typeof data === 'string' ? data : data?.choices?.[0]?.message?.content;
    if (text && String(text).trim()) return String(text);
  } catch (error) {
    console.error('Vision (secours) en échec :', error.response?.status || error.message);
    last = last || error;
  }
  throw last;
}

// 🎌 Anime : API Xalman puis Jikan (MyAnimeList) en secours
function pickField(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

function findList(data, depth = 0) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object' || depth > 3) return [];
  for (const k of ['result', 'results', 'data', 'animes', 'anime', 'list', 'items']) {
    const v = data[k];
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      const inner = findList(v, depth + 1);
      if (inner.length) return inner;
    }
  }
  return [];
}

async function animeXalman(query) {
  const { data } = await axios.get(ANIME_URL, { params: { query }, timeout: 20000 });
  if (data?.error) throw new Error(String(data.error));
  let list = findList(data);
  if (!list.length && data?.result && typeof data.result === 'object' && !Array.isArray(data.result)) list = [data.result];

  return list
    .filter(item => item && typeof item === 'object')
    .map(item => {
      const episodes = ['number', 'string'].includes(typeof item.episodes) ? `${item.episodes} ép.` : null;
      const score = pickField(item, ['score', 'rating']);
      const info = [
        pickField(item, ['type']), pickField(item, ['year', 'aired', 'release']),
        episodes, pickField(item, ['status']), score ? `⭐ ${score}` : null
      ].filter(Boolean).join(' · ');
      return {
        title: pickField(item, ['title', 'name', 'judul', 'title_english', 'title_romaji']),
        image: pickField(item, ['image', 'thumbnail', 'poster', 'img', 'cover', 'image_url', 'thumb']),
        url: pickField(item, ['url', 'link', 'href']),
        synopsis: pickField(item, ['synopsis', 'description', 'sinopsis', 'desc', 'overview']),
        info
      };
    })
    .filter(a => a.title);
}

async function animeJikan(query) {
  const { data } = await axios.get('https://api.jikan.moe/v4/anime', {
    params: { q: query, limit: 5, sfw: true }, timeout: 20000
  });
  return (data?.data || []).map(a => ({
    title: a.title_english || a.title,
    image: a.images?.jpg?.large_image_url || a.images?.jpg?.image_url || null,
    url: a.url || null,
    synopsis: a.synopsis || null,
    info: [a.type, a.year, a.episodes ? `${a.episodes} ép.` : null, a.status, a.score ? `⭐ ${a.score}` : null]
      .filter(Boolean).join(' · ')
  })).filter(a => a.title);
}

async function animeSearch(query) {
  try {
    const list = await animeXalman(query);
    if (list.length) return list;
  } catch (error) {
    console.error('Anime Xalman en échec :', error.response?.status || error.message);
  }
  return animeJikan(query);
}

// 🎵 Chanson IA
function findAudioUrl(value, strict = true, depth = 0) {
  if (value == null || depth > 4) return null;
  if (typeof value === 'string') {
    if (!/^https?:\/\/\S+$/.test(value)) return null;
    return !strict || /\.(mp3|wav|m4a|ogg|aac)(\?|$)|audio/i.test(value) ? value : null;
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findAudioUrl(v, strict, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    const keys = strict ? Object.keys(value) : ['audio', 'audio_url', 'song', 'url', 'link', 'result', 'data'];
    for (const k of keys) {
      if (!(k in value)) continue;
      const found = findAudioUrl(value[k], strict, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function aiSong(prompt, seconds) {
  const res = await axios.get(SONG_URL, {
    params: { prompt, duration: seconds },
    timeout: 170000,
    responseType: 'arraybuffer',
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });

  const mime = String(res.headers['content-type'] || '').split(';')[0];
  if (mime.startsWith('audio/')) return { buffer: Buffer.from(res.data), mime };

  let json;
  try {
    json = JSON.parse(Buffer.from(res.data).toString('utf-8'));
  } catch {
    throw new Error('Réponse inattendue de l\'API chanson');
  }
  if (json?.error) throw new Error(String(json.error));

  const url = findAudioUrl(json, true) || findAudioUrl(json, false);
  if (!url) throw new Error('Aucun lien audio dans la réponse');

  const file = await downloadBuffer(url, 120000);
  return { buffer: file.buffer, mime: file.mime.startsWith('audio/') ? file.mime : 'audio/mpeg' };
}

// 📜 Paroles de chanson
async function getLyrics(query) {
  const { data } = await axios.get(LYRICS_API, { params: { song: query }, timeout: 20000 });
  if (!data?.success) return null;
  let image = null;
  if (data.image) {
    try {
      const f = await downloadBuffer(data.image, 15000);
      if (f.mime.startsWith('image')) image = f;
    } catch (error) {
      console.error('Pochette :', error.message);
    }
  }
  return {
    song: data.song || query,
    artist: data.artist || null,
    album: data.album || null,
    lyrics: String(data.lyrics || '').trim(),
    image
  };
}

// 🎞️ TikTok : une vidéo au hasard parmi les 10 premiers résultats
async function tiktokSearch(query) {
  const { data } = await axios.get(TIKTOK_API, { params: { query }, timeout: 25000 });
  const list = (data?.data || []).filter(v => v?.video_url).slice(0, 10);
  if (!list.length) return null;
  const video = list[Math.floor(Math.random() * list.length)];
  const url = String(video.video_url).replace(/^\[|\]$/g, '');
  const file = await downloadBuffer(url, 90000);
  const title = String(video.title || '').trim();
  return {
    buffer: file.buffer,
    mime: file.mime.startsWith('video') ? file.mime : 'video/mp4',
    url,
    title,
    author: video.author ? String(video.author) : null,
    hashtags: (title.match(/#[\w]+/g) || []).join(' '),
    stats: video.stats || {}
  };
}

// 🖌️ Modifier une image avec un texte
async function editImage(imageUrl, prompt) {
  try {
    const src = await downloadBuffer(imageUrl, 30000);
    const gem = await geminiImage(prompt, src);
    if (gem) return gem;
  } catch (error) {
    console.error('Édition Gemini :', error.message);
  }

  const res = await withRetry(
    () => axios.get(EDIT_API, {
      params: { url: imageUrl, prompt },
      responseType: 'arraybuffer',
      timeout: 120000,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    }),
    2
  );
  const mime = String(res.headers['content-type'] || '').split(';')[0];
  if (mime.startsWith('image')) return { buffer: Buffer.from(res.data), mime };

  try {
    const json = JSON.parse(Buffer.from(res.data).toString('utf-8'));
    const u = json?.url || json?.image || json?.result || json?.data;
    if (typeof u === 'string' && /^https?:\/\//.test(u)) return await downloadBuffer(u, 60000);
  } catch {
    // pas du JSON
  }
  throw new Error('Pas d\'image renvoyée');
}

// 🌍 Données en temps réel (sans clé API)
const WEATHER_CODES = {
  0: 'Ciel dégagé ☀️', 1: 'Plutôt dégagé 🌤️', 2: 'Partiellement nuageux ⛅', 3: 'Couvert ☁️',
  45: 'Brouillard 🌫️', 48: 'Brouillard givrant 🌫️', 51: 'Bruine légère 🌦️', 53: 'Bruine 🌦️', 55: 'Bruine forte 🌦️',
  61: 'Pluie légère 🌧️', 63: 'Pluie 🌧️', 65: 'Forte pluie 🌧️', 71: 'Neige légère ❄️', 73: 'Neige ❄️', 75: 'Forte neige ❄️',
  80: 'Averses 🌦️', 81: 'Averses 🌧️', 82: 'Fortes averses ⛈️', 95: 'Orage ⛈️', 96: 'Orage avec grêle ⛈️', 99: 'Orage violent ⛈️'
};

async function getWeatherOpenMeteo(place) {
  const geo = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
    params: { name: place, count: 1, language: 'fr' }, timeout: 15000
  });
  const g = geo.data?.results?.[0];
  if (!g) return null;

  const { data } = await axios.get('https://api.open-meteo.com/v1/forecast', {
    params: {
      latitude: g.latitude, longitude: g.longitude,
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'auto', forecast_days: 3
    },
    timeout: 15000
  });
  const c = data.current;
  const d = data.daily;
  const label = ['Aujourd\'hui', 'Demain', 'Après-demain'];
  const days = d.time.map((_, i) =>
    `${label[i]} : ${Math.round(d.temperature_2m_min[i])}° à ${Math.round(d.temperature_2m_max[i])}°C · ${WEATHER_CODES[d.weather_code[i]] || ''} · 🌧️ ${d.precipitation_probability_max[i] ?? 0}%`
  );
  return [
    `🌍 Météo à ${[g.name, g.admin1, g.country].filter(Boolean).join(', ')}`,
    `Maintenant : ${Math.round(c.temperature_2m)}°C (ressenti ${Math.round(c.apparent_temperature)}°C) · ${WEATHER_CODES[c.weather_code] || ''}`,
    `💧 Humidité ${c.relative_humidity_2m}% · 💨 Vent ${Math.round(c.wind_speed_10m)} km/h`,
    '',
    ...days
  ].join('\n');
}

async function getWeatherWttr(place) {
  const { data } = await axios.get(`https://wttr.in/${encodeURIComponent(place)}`, {
    params: { format: 'j1', lang: 'fr' }, timeout: 20000, headers: { 'User-Agent': 'curl/8.0' }
  });
  const c = data?.current_condition?.[0];
  if (!c) return null;
  const area = data.nearest_area?.[0];
  const where = [area?.areaName?.[0]?.value, area?.country?.[0]?.value].filter(Boolean).join(', ') || place;
  const desc = c.lang_fr?.[0]?.value || c.weatherDesc?.[0]?.value || '';
  const label = ['Aujourd\'hui', 'Demain', 'Après-demain'];
  const days = (data.weather || []).slice(0, 3).map((d, i) => {
    const rain = Math.max(0, ...(d.hourly || []).map(h => Number(h.chanceofrain) || 0));
    return `${label[i]} : ${d.mintempC}° à ${d.maxtempC}°C · 🌧️ ${rain}%`;
  });
  return [
    `🌍 Météo à ${where}`,
    `Maintenant : ${c.temp_C}°C (ressenti ${c.FeelsLikeC}°C)${desc ? ' · ' + desc : ''}`,
    `💧 Humidité ${c.humidity}% · 💨 Vent ${c.windspeedKmph} km/h`,
    '',
    ...days
  ].join('\n');
}

async function getWeather(place) {
  try {
    const r = await getWeatherOpenMeteo(place);
    if (r) return r;
  } catch (error) {
    console.error('Open-Meteo en échec :', error.response?.status || error.message);
  }
  return getWeatherWttr(place);
}

async function getRate(from, to, amount = 1) {
  const { data } = await axios.get(`https://open.er-api.com/v6/latest/${from}`, { timeout: 15000 });
  const rate = data?.rates?.[to];
  if (data?.result !== 'success' || !rate) return null;
  return { from, to, amount, rate, result: amount * rate, updated: String(data.time_last_update_utc || '').slice(0, 22) };
}

async function getCrypto(id) {
  const { data } = await axios.get('https://api.coingecko.com/api/v3/simple/price', {
    params: { ids: id, vs_currencies: 'usd,eur', include_24hr_change: true }, timeout: 15000
  });
  return data?.[id] || null;
}

const media = {
  generateImage, getMapImage, textToSpeech, transcribeAudio, analyzeImage,
  downloadBuffer, animeSearch, aiSong, getLyrics, tiktokSearch, editImage, getWeather, getRate, getCrypto
};

// ===================== PINTEREST =====================
const PER_PAGE = 10;
const pinUrl = pin => (typeof pin === 'string' ? pin : pin?.image || pin?.url || null);

async function searchPins(query) {
  const res = await axios.get(PINTEREST_API, { params: { query }, timeout: 25000 });
  const pins = res.data?.data || res.data?.pins || res.data?.results || res.data || [];
  if (!Array.isArray(pins)) return [];
  return pins.filter(pinUrl);
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

async function createCatalogue(pins, query, page) {
  const { createCanvas, loadImage } = require('canvas');
  const urls = pins.map(pinUrl);
  const width = 1000;
  const height = 1800;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.5, '#1e1b4b');
  bg.addColorStop(1, '#311042');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(230, 0, 35, 0.15)';
  ctx.beginPath();
  ctx.arc(width / 2, 300, 400, 0, Math.PI * 2);
  ctx.fill();

  const phoneX = 80, phoneY = 60, phoneW = 840, phoneH = 1680, phoneRadius = 50;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 20;
  ctx.fillStyle = '#1e293b';
  drawRoundedRect(ctx, phoneX, phoneY, phoneW, phoneH, phoneRadius);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, phoneX, phoneY, phoneW, phoneH, phoneRadius);
  ctx.stroke();

  const margin = 16;
  const screenX = phoneX + margin;
  const screenY = phoneY + margin;
  const screenW = phoneW - margin * 2;
  const screenH = phoneH - margin * 2;

  ctx.save();
  drawRoundedRect(ctx, screenX, screenY, screenW, screenH, phoneRadius - 10);
  ctx.clip();
  ctx.fillStyle = '#090d16';
  ctx.fillRect(screenX, screenY, screenW, screenH);

  ctx.fillStyle = '#000000';
  drawRoundedRect(ctx, width / 2 - 90, screenY + 12, 180, 32, 16);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(String(query).slice(0, 22).toUpperCase(), screenX + 30, screenY + 90);
  ctx.fillStyle = '#e60023';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`PAGE ${page}`, screenX + screenW - 120, screenY + 90);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '18px sans-serif';
  ctx.fillText('Reponds avec un numero (1-10) ou "page N"', screenX + 30, screenY + 120);

  const startX = screenX + 25;
  const startY = screenY + 145;
  const itemW = 360, itemH = 260, gapX = 38, gapY = 28;

  // On télécharge d'abord les images (plus fiable que loadImage(url))
  const loaded = await Promise.all(
    urls.map(async u => {
      try {
        return await loadImage((await downloadBuffer(u, 15000)).buffer);
      } catch {
        return null;
      }
    })
  );

  for (let i = 0; i < PER_PAGE; i++) {
    const x = startX + (i % 2) * (itemW + gapX);
    const y = startY + Math.floor(i / 2) * (itemH + gapY);

    ctx.save();
    drawRoundedRect(ctx, x, y, itemW, itemH, 18);
    ctx.clip();
    if (loaded[i]) {
      const img = loaded[i];
      const scale = Math.max(itemW / img.width, itemH / img.height);
      const sw = itemW / scale;
      const sh = itemH / scale;
      ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, itemW, itemH);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, y, itemW, itemH);
      ctx.fillStyle = '#64748b';
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Indisponible', x + itemW / 2, y + itemH / 2);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    ctx.fillStyle = '#e60023';
    ctx.beginPath();
    ctx.arc(x + 33, y + 33, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x + 33, y + 33);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, width / 2 - 70, screenY + screenH - 18, 140, 6, 3);
  ctx.fill();
  ctx.restore();
  return canvas.toBuffer('image/png');
}
const pinterest = { searchPins, createCatalogue, pinUrl, PER_PAGE };

// ===================== ENVOI DE FICHIERS =====================
async function sendAttachment(senderId, file, pageAccessToken, extra = {}) {
  try {
    const message = { attachment: { type: file.type, payload: { is_reusable: false } } };
    if (extra.reply_to) message.reply_to = extra.reply_to;

    const form = new FormData();
    form.append('recipient', JSON.stringify({ id: senderId }));
    form.append('messaging_type', 'RESPONSE');
    form.append('message', JSON.stringify(message));
    form.append('filedata', new Blob([file.buffer], { type: file.mime || 'application/octet-stream' }), file.filename || 'fichier');

    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
      { method: 'POST', body: form }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.error) {
      console.error('Error sending attachment:', data?.error || res.status);
      return null;
    }
    return data;
  } catch (error) {
    console.error('Error sending attachment:', error.message);
    return null;
  }
}

async function sendTyping(senderId, pageAccessToken) {
  try {
    await axios.post(
      'https://graph.facebook.com/v21.0/me/messages',
      { recipient: { id: senderId }, sender_action: 'typing_on' },
      { params: { access_token: pageAccessToken }, timeout: 8000 }
    );
  } catch {
    // Pas grave
  }
}

// ===================== ÉTATS TEMPORAIRES =====================
const pinSessions = new Map();
const lastImages = new Map();
const nameRetry = new Map();
const NOT_A_NAME = new Set([
  'salut', 'bonjour', 'bonsoir', 'hello', 'hi', 'yo', 'cc', 'slt', 'hey', 'coucou', 'ok', 'oui', 'non',
  'merci', 'lol', 'mdr', 'stop', 'aide', 'help', 'test', 'quoi', 'pourquoi', 'comment', 'imagine',
  'say', 'pin', 'map', 'song', 'chanson', 'anime', 'reset', 'menu', 'voix'
]);

const getTime = () => {
  const opts = { timeZone: 'Africa/Kinshasa' };
  const date = new Date().toLocaleDateString('fr-FR', { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hour = new Date().toLocaleTimeString('fr-FR', { ...opts, hour: '2-digit', minute: '2-digit' });
  return `${date}, ${hour}`;
};

// 📅 Calendrier des événements fixes (RDC + monde) : [mois, jour, nom]
const FIXED_EVENTS = [
  [1, 1, 'Nouvel An'],
  [1, 4, 'Journée des Martyrs de l\'indépendance (RDC)'],
  [1, 16, 'Anniversaire de la mort de Laurent-Désiré Kabila (RDC)'],
  [1, 17, 'Journée des Héros nationaux, mort de Patrice Lumumba (RDC)'],
  [2, 14, 'Saint-Valentin'],
  [3, 8, 'Journée internationale des droits des femmes'],
  [4, 22, 'Journée de la Terre'],
  [5, 1, 'Fête du Travail'],
  [5, 17, 'Journée de la Libération (RDC)'],
  [5, 25, 'Journée de l\'Afrique'],
  [6, 1, 'Journée de l\'enfance'],
  [6, 21, 'Fête de la musique'],
  [6, 30, 'Fête de l\'Indépendance de la RDC 🇨🇩'],
  [8, 1, 'Fête des Parents (RDC)'],
  [10, 31, 'Halloween'],
  [11, 1, 'Toussaint'],
  [11, 20, 'Journée internationale des droits de l\'enfant'],
  [12, 1, 'Journée mondiale de lutte contre le sida'],
  [12, 10, 'Journée des droits de l\'homme'],
  [12, 25, 'Noël 🎄'],
  [12, 31, 'Saint-Sylvestre (réveillon)']
];

function kinshasaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kinshasa', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const g = t => Number(parts.find(x => x.type === t).value);
  return { y: g('year'), m: g('month'), d: g('day') };
}

function upcomingEvents(days = 45) {
  const n = kinshasaToday();
  const today = Date.UTC(n.y, n.m - 1, n.d);
  const list = [];
  for (const [m, d, label] of FIXED_EVENTS) {
    let t = Date.UTC(n.y, m - 1, d);
    if (t < today) t = Date.UTC(n.y + 1, m - 1, d);
    const diff = Math.round((t - today) / 86400000);
    if (diff > days) continue;
    const date = new Date(t).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
    list.push({ diff, text: diff === 0 ? `AUJOURD'HUI : ${label}` : `${label} (${date}, dans ${diff} jour${diff > 1 ? 's' : ''})` });
  }
  return list.sort((a, b) => a.diff - b.diff).map(e => e.text).join(' ; ');
}
const displayName = user => user.customName || user.firstName || user.name || null;

function getAttachmentUrl(event, type) {
  const att = (event?.message?.attachments || []).find(
    a => a.type === type && a.payload?.url && !a.payload?.sticker_id
  );
  return att ? att.payload.url : null;
}

// ===================== NOM DE L'UTILISATEUR =====================
async function fetchProfileName(senderId, token) {
  try {
    const { data } = await axios.get(`https://graph.facebook.com/v21.0/${senderId}`, {
      params: { fields: 'first_name,last_name,name', access_token: token },
      timeout: 8000
    });
    const first = data.first_name || (data.name ? data.name.split(' ')[0] : null);
    const full = [data.first_name, data.last_name].filter(Boolean).join(' ') || data.name || null;
    if (first || full) return { firstName: first, name: full };
  } catch (error) {
    console.error('Profil Messenger indisponible :', error.response?.data?.error?.message || error.message);
  }

  try {
    const { data } = await axios.get('https://graph.facebook.com/v21.0/me/conversations', {
      params: { fields: 'participants', user_id: senderId, access_token: token },
      timeout: 8000
    });
    const participants = data?.data?.[0]?.participants?.data || [];
    const person = participants.find(x => String(x.id) === String(senderId));
    if (person?.name) return { firstName: person.name.split(' ')[0], name: person.name };
  } catch (error) {
    console.error('Conversations Messenger indisponibles :', error.response?.data?.error?.message || error.message);
  }
  return null;
}

async function ensureProfile(senderId, pageAccessToken) {
  const user = store.getUser(senderId);
  if (user.name || user.firstName) return user;
  const lastFail = nameRetry.get(senderId);
  if (lastFail && Date.now() - lastFail < NAME_RETRY_MS) return user;

  const found = await fetchProfileName(senderId, pageAccessToken);
  if (found) {
    user.firstName = found.firstName;
    user.name = found.name;
    store.save();
    nameRetry.delete(senderId);
  } else {
    nameRetry.set(senderId, Date.now());
  }
  return user;
}

// ===================== IA =====================
function buildSystem(user, isAdmin) {
  const name = displayName(user);
  return [
    `Tu es ${BOT_NAME}, une IA Messenger créée par ${CREATOR} 🇨🇩 (ton boss).`,
    `Si on demande qui tu es : "Moi c'est ${BOT_NAME}, créé par ${CREATOR} 😎". Si on demande qui t'a créé : ${CREATOR}.`,
    `Ne parle jamais de la technologie ou de l'entreprise derrière toi. Ne dis jamais "en tant qu'IA".`,
    `Tu sais parler en vocal, chanter, créer des images, des cartes, chercher sur Pinterest et des animes, et voir les images. Ne dis jamais que tu ne peux pas : utilise les déclencheurs.`,
    `Infos sur ton créateur (n'invente rien de plus) : ${CREATOR_BIO}`,
    `Style : pote décontracté, chaleureux, avec des emojis. ADAPTE TOUJOURS la longueur à la demande : salut ou question simple = 1 à 3 lignes ; question normale = 3 à 6 lignes ; seulement si on demande des détails, une explication ou un texte = 8 à 12 lignes maximum. Va droit au but, jamais de pavé, pas de répétitions, pas de conclusion inutile, pas de listes interminables. Ne coupe jamais une phrase en plein milieu. Réponds dans la langue de l'utilisateur (français par défaut). Pas de titres markdown.`,
    `Déclencheurs, uniquement si la demande l'exige : écris une courte phrase sympa puis le déclencheur seul sur sa ligne :`,
    `IMAGINE_TRIGGER: [description détaillée en anglais de l'image à générer]`,
    `VISION_TRIGGER: [question sur l'image envoyée par l'utilisateur]`,
    `PIN_TRIGGER: [mot-clé de recherche Pinterest]`,
    `MAP_TRIGGER: [nom du lieu]`,
    `AUDIO_TRIGGER: [les VRAIS mots que tu vas dire à voix haute, 2 à 4 phrases naturelles sans emojis]`,
    `ANIME_TRIGGER: [nom de l'anime à chercher]`,
    `SONG_TRIGGER: [thème de la chanson à créer, en français]`,
    `LYRICS_TRIGGER: [titre et artiste de la chanson dont l'utilisateur veut les paroles]`,
    `TIKTOK_TRIGGER: [mot-clé de recherche pour une vidéo TikTok]`,
    `EDIT_TRIGGER: [instruction de modification en anglais, pour l'image que l'utilisateur vient d'envoyer]`,
    `WEATHER_TRIGGER: [nom de la ville]`,
    `WEB_TRIGGER: [question à chercher sur le web]`,
    `Pour la météo : WEATHER_TRIGGER. Pour une info récente ou en temps réel qui a pu changer (actualités, résultats sportifs, prix, personnalités en poste, événements en cours) : WEB_TRIGGER avec la question complète. N'invente jamais une info récente.`,
    `L'utilisateur parle naturellement, jamais avec des commandes. S'il te demande de parler, de dire quelque chose, d'envoyer un vocal ou ta voix ("parle un peu", "dis-moi bonjour en vocal") : une courte phrase puis AUDIO_TRIGGER avec les vrais mots que tu dis, jamais sa demande recopiée.`,
    `S'il te demande de chanter ou de faire une chanson ("chante un peu", "une chanson pour ma maman") : une courte phrase puis SONG_TRIGGER avec le thème.`,
    `S'il veut les paroles d'une chanson : LYRICS_TRIGGER. S'il veut une vidéo TikTok : TIKTOK_TRIGGER. S'il veut modifier/retoucher la photo qu'il vient d'envoyer (changer le fond, ajouter un objet, changer un style...) : EDIT_TRIGGER.`,
    `S'il te demande une image/un dessin, une carte/un lieu, des idées Pinterest, un anime ou de regarder sa photo : utilise le déclencheur correspondant.`,
    name
      ? `Nom de l'utilisateur : ${name}. Appelle-le par son prénom naturellement.`
      : `Tu ne connais pas le nom de l'utilisateur ; s'il te le donne, retiens-le.`,
    isAdmin ? `Cet utilisateur est un administrateur de confiance du bot.` : '',
    `Date et heure actuelles à Kinshasa : ${getTime()}. Si on te demande la date, le jour ou l'heure, donne EXACTEMENT cette information, sans rien changer ni inventer.`,
    upcomingEvents() ? `Événements proches (calendrier) : ${upcomingEvents()}. Parles-en naturellement si c'est pertinent (fêtes, vœux, anniversaires, compte à rebours).` : '',
    `Actualité : parfois tu reçois des infos fraîches du web, utilise-les et donne-les clairement. Si tu ne connais pas un événement récent, dis-le honnêtement au lieu d'inventer.`
  ].filter(Boolean).join('\n');
}

function historyLines(user, budget) {
  if (!USE_LOCAL_HISTORY) return [];
  const lines = [];
  let size = 0;
  for (let i = user.history.length - 1; i >= 0; i--) {
    const h = user.history[i];
    const text = String(h.text).slice(0, 800);
    if (size + text.length > budget) break;
    lines.unshift({ role: h.sender === 'user' ? 'user' : 'assistant', text });
    size += text.length;
  }
  return lines;
}

function extractText(data) {
  if (typeof data === 'string') return data;
  const r = data?.result;
  if (typeof r === 'string') return r;
  return r?.text || data?.choices?.[0]?.message?.content || (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('') || data?.respond || data?.response || data?.text || data?.message || '';
}

// Pollinations en premier : il respecte le vrai rôle "system" (style, longueur, personnalité).
// Les moteurs Xalman (GET, tout dans l'URL) servent de secours.
const ENGINES = [
  {
    name: 'pollinations',
    ask: ({ messages, maxTokens }) =>
      axios.post(`${GEN}/v1/chat/completions`, { model: POLLI_MODEL, messages, max_tokens: maxTokens || 700, temperature: 0.8 }, { timeout: 40000, headers: polliHeaders() })
  },
  {
    name: 'pollinations-legacy',
    ask: ({ messages, maxTokens }) =>
      axios.post(POLLI_TEXT_LEGACY, { model: 'openai', messages, max_tokens: maxTokens || 700, temperature: 0.8 }, { timeout: 40000 })
  },
  { name: 'gpt-5-mini', ask: ({ flat, cid }) => axios.get(GPT_URL, { params: { prompt: flat, conversation_id: cid }, timeout: 30000 }) },
  { name: 'nova', ask: ({ flat }) => axios.get(NOVA_URL, { params: { prompt: flat }, timeout: 30000 }) }
];

// Gemini en premier (si une clé est définie sur Render), puis les autres moteurs en secours
const GEMINI_ENGINE = {
  name: 'gemini',
  ask: async ({ messages, maxTokens }) => ({ data: await geminiChat(messages, maxTokens) })
};
const engineList = () => (geminiKeys().length ? [GEMINI_ENGINE, ...ENGINES] : ENGINES);

async function runEngines(input) {
  for (const engine of engineList()) {
    try {
      const { data } = await engine.ask(input);
      const text = extractText(data);
      if (data?.status === false || typeof text !== 'string' || !text.trim()) throw new Error('réponse vide');
      return text.trim();
    } catch (error) {
      console.error(`Moteur ${engine.name} en échec :`, error.response?.status || error.message);
    }
  }
  return null;
}

// 🌍 Actualité : modèles Pollinations avec recherche web
const POLLI_SEARCH_MODEL = process.env.POLLI_SEARCH_MODEL || 'gemini-search';

function needsLiveInfo(text) {
  const t = String(text).toLowerCase();
  return /actu|actualit|nouvelle|news|info(?:s)? du jour|aujourd'?hui|ce soir|cette semaine|ce mois|hier|demain|r[ée]cent|dernier|derni[èe]re|en ce moment|maintenant|d[ée]j[àa] sorti|qu'?est[- ]ce qui (?:se passe|s'est pass)|[ée]v[èe]nement|r[ée]sultat|score|match|classement|champion|[ée]lection|pr[ée]sident|gouvernement|guerre|m[ée]t[ée]o|prix|cours du|taux|sortie|concert|festival|2025|2026|2027|internet|google|sur le web|en ligne|recherche/.test(t);
}

async function searchAnswer(messages, maxTokens) {
  const errors = [];
  searchAnswer.degraded = false;
  searchAnswer.lastError = '';

  if (geminiKeys().length) {
    try {
      const text = extractText(await geminiChat(messages, maxTokens, true));
      if (text && text.trim()) return text.replace(/\[\d+\]/g, '').trim();
      errors.push('Gemini : réponse vide');
    } catch (error) {
      console.error('Recherche Gemini en échec :', error.response?.status || error.message);
      errors.push(`Gemini ${errReason(error)}`);
    }
  } else {
    errors.push('Gemini : clé absente');
  }

  const targets = [
    { label: 'Pollinations', url: `${GEN}/v1/chat/completions`, body: { model: POLLI_SEARCH_MODEL, messages, max_tokens: maxTokens || 700 }, headers: polliHeaders() },
    { label: 'Pollinations (ancien)', url: POLLI_TEXT_LEGACY, body: { model: 'searchgpt', messages, max_tokens: maxTokens || 700 }, headers: {} }
  ];
  for (const t of targets) {
    try {
      const { data } = await axios.post(t.url, t.body, { timeout: 50000, headers: t.headers });
      const text = extractText(data);
      if (typeof text === 'string' && text.trim()) return text.replace(/\[\d+\]/g, '').trim();
      errors.push(`${t.label} : réponse vide`);
    } catch (error) {
      console.error('Recherche web en échec :', error.response?.status || error.message);
      errors.push(`${t.label} ${errReason(error)}`);
    }
  }

  searchAnswer.lastError = errors.join(' · ');

  // Dernier recours : on répond quand même, sans le web, en le disant clairement
  const flat = messages.map(m => `${m.role === 'system' ? '' : (m.role === 'user' ? 'Utilisateur : ' : 'Assistant : ')}${m.content}`).join('\n');
  const plain = await runEngines({ flat, messages, cid: `lumin-live-${Date.now()}`, maxTokens });
  if (plain) {
    searchAnswer.degraded = true;
    return `ℹ️ Je n'ai pas accès au web en direct pour le moment, voici ce que je sais (ça peut être dépassé) :\n${plain}`;
  }
  return null;
}

function liveSystem(user, hint) {
  const name = displayName(user);
  return [
    `Tu es ${BOT_NAME}, assistant créé par ${CREATOR} 🇨🇩, avec accès au web en temps réel.`,
    `Date et heure actuelles à Kinshasa : ${getTime()}.`,
    `Utilise les infos les plus récentes et précise leur date quand c'est utile. Réponds dans la langue de l'utilisateur (français par défaut), ton pote décontracté avec quelques emojis, sans markdown, sans liens, sans références du type [1].`,
    hint || '',
    `Va droit au but, pas de pavé, pas de répétitions.`,
    name ? `Prénom de l'utilisateur : ${name}.` : ''
  ].filter(Boolean).join('\n');
}

function localFallback(question) {
  const low = String(question || '').toLowerCase();
  if (/salut|slt|\bcc\b|\byo\b|hello|bonjour|bonsoir|coucou/.test(low)) {
    return `Salut ! 😎 Moi c'est ${BOT_NAME}, créé par ${CREATOR}. Dis-moi ce que tu veux ! ✨`;
  }
  if (/cr[ée]ateur|qui .*cr[ée]/.test(low)) return `C'est ${CREATOR} qui m'a créé 🇨🇩😎`;
  return `Je t'ai bien reçu 😎 Mon cerveau est un peu chargé, redis-moi ça dans quelques secondes ! 🙏`;
}

// Longueur adaptée à la demande : court par défaut, plus long seulement si on le demande
function lengthHint(q) {
  const t = String(q).toLowerCase();
  const wantsShort = /en un mot|bref|br[èe]vement|r[ée]sume|court|rapidement|vite fait/.test(t);
  const wantsLong = /d[ée]tail|explique|d[ée]veloppe|longuement|raconte|histoire|[ée]tapes?|tutoriel|cours|r[ée]dige|[ée]cris[- ]moi|dissertation|lettre|discours|po[eè]me|conseils|comment faire/.test(t);
  if (wantsShort) return { hint: 'LONGUEUR POUR CE MESSAGE : 1 à 2 lignes maximum.', maxTokens: 300, maxChars: 280 };
  if (wantsLong) return { hint: 'LONGUEUR POUR CE MESSAGE : il demande du détail, tu peux faire 8 à 12 lignes maximum.', maxTokens: 1100, maxChars: 1600 };
  if (t.length < 25) return { hint: 'LONGUEUR POUR CE MESSAGE : 1 à 3 lignes maximum.', maxTokens: 350, maxChars: 350 };
  return { hint: 'LONGUEUR POUR CE MESSAGE : 3 à 6 lignes, va droit au but.', maxTokens: 650, maxChars: 800 };
}

async function askAI(senderId, question, user, isAdmin) {
  const q = String(question).slice(0, 1000);
  const { hint, maxTokens, maxChars } = lengthHint(q);
  const system = `${buildSystem(user, isAdmin)}\n${hint} Pas de pavé, pas de répétitions.`;

  const flatHistory = historyLines(user, FLAT_HISTORY_CHARS)
    .map(h => `${h.role === 'user' ? 'Utilisateur' : 'Assistant'} : ${h.text}`).join('\n');
  const flat = `${system}${flatHistory ? `\n\nConversation précédente :\n${flatHistory}` : ''}\n\nNouveau message de l'utilisateur : ${q}\n\nRappel : réponds comme ${BOT_NAME}, avec une longueur adaptée à la demande (plutôt courte), ton style de pote et tes emojis. Réponds maintenant :`;

  const messages = [
    { role: 'system', content: system },
    ...historyLines(user, MAX_HISTORY_CHARS).map(h => ({ role: h.role, content: h.text })),
    { role: 'user', content: q }
  ];

  let answer = null;
  if (needsLiveInfo(q)) {
    const recent = messages.slice(-5, -1).filter(m => m.role !== 'system');
    answer = await searchAnswer([{ role: 'system', content: liveSystem(user, hint) }, ...recent, { role: 'user', content: q }], maxTokens);
  }
  if (!answer) answer = await runEngines({ flat, messages, cid: `lumin-${senderId}-${user.epoch || 0}`, maxTokens });
  return answer
    ? { text: answer, fallback: false, maxChars }
    : { text: localFallback(question), fallback: true, maxChars };
}

// Paroles courtes quand le studio de chanson est indisponible
async function writeLyrics(description) {
  const prompt = `Écris 8 lignes de paroles de chanson en français sur : ${description}. Uniquement les paroles, sans titre ni commentaire.`;
  const text = await runEngines({
    flat: prompt,
    messages: [{ role: 'user', content: prompt }],
    cid: `lumin-lyrics-${Date.now()}`
  });
  return text ? cleanMarkdown(text) : null;
}

function parseTrigger(text) {
  const m = text.match(/(IMAGINE|VISION|PIN|MAP|AUDIO|ANIME|SONG|LYRICS|TIKTOK|EDIT|WEATHER|WEB)_TRIGGER:?\s*([\s\S]*)/i);
  if (!m) return null;

  const kind = m[1].toUpperCase();
  // La voix peut s'étendre sur plusieurs lignes ; les autres déclencheurs tiennent sur une ligne
  let arg = kind === 'AUDIO' ? m[2] : m[2].split('\n')[0];
  arg = arg.trim().replace(/^\[/, '').replace(/\]\s*$/, '').trim().slice(0, 900);

  return { kind, arg, intro: text.slice(0, m.index).trim() };
}

// ===== Demandes naturelles : "parle un peu", "chante un peu"... (aucune commande à connaître) =====
const POLITE = "(?:(?:s'il te pla[iî]t|s'il vous pla[iî]t|stp|svp|vas-y|vas y|allez|alors|bon|maintenant|et|ok|oui|hey|lumin(?: ia)?)[ ,!.]*)*";

function detectSpeechIntent(text) {
  const t = String(text).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!t || t.length > 160) return null;
  const body = t.replace(new RegExp(`^${POLITE}`), '').trim();

  const sing =
    /^(?:chante|chantes|chantez|chant|fredonne)(?:[- ](?:moi|nous))?(?:\s|$|[!?.,])/.test(body) ||
    /\b(?:peux|veux|pourrais|saurais|sais)[- ]tu (?:me |nous )?(?:chanter|fredonner)\b/.test(t) ||
    /\btu (?:peux|veux|pourrais|saurais|sais) (?:me |nous )?(?:chanter|fredonner)\b/.test(t);
  if (sing) {
    const m = body.match(/(?:chante|chantes|chantez|chant|fredonne|chanter|fredonner)(?:[- ](?:moi|nous))?\s*(.*)$/);
    const theme = (m?.[1] || '')
      .replace(/^(?:un petit peu|un peu|quelque chose|une chanson|un truc|s'il te pla[iî]t|stp|svp)[ ,]*/g, '')
      .replace(/[?!.]+$/, '')
      .trim();
    return { kind: 'sing', theme };
  }

  const talk =
    /^(?:parle|parles|parlez|parlons)(?:[- ](?:moi|nous))?(?:\s|$|[!?.,])/.test(body) ||
    /^dis(?:[- ]moi)? (?:quelque chose|un mot|bonjour|salut|coucou|un truc)\b/.test(body) ||
    /\b(?:peux|veux|pourrais|saurais)[- ]tu (?:me |nous )?(?:parler|dire quelque chose|lire)\b/.test(t) ||
    /\btu (?:peux|veux|pourrais|saurais) (?:me |nous )?(?:parler|dire quelque chose|lire)\b/.test(t) ||
    /\b(?:en vocal|par vocal|message vocal|un vocal|vocalement|[àa] voix haute|entendre (?:ta|votre) voix)\b/.test(t) ||
    /\b(?:envoie|fais|donne|laisse)[- ]moi (?:un )?(?:vocal|audio|message vocal)\b/.test(t);
  return talk ? { kind: 'talk' } : null;
}

const COINS = {
  bitcoin: 'bitcoin', btc: 'bitcoin', ethereum: 'ethereum', eth: 'ethereum', solana: 'solana', sol: 'solana',
  bnb: 'binancecoin', xrp: 'ripple', ripple: 'ripple', dogecoin: 'dogecoin', doge: 'dogecoin',
  usdt: 'tether', tether: 'tether', cardano: 'cardano', ada: 'cardano', tron: 'tron', trx: 'tron',
  litecoin: 'litecoin', ltc: 'litecoin', ton: 'the-open-network', toncoin: 'the-open-network'
};

const CUR = {
  usd: 'USD', dollar: 'USD', dollars: 'USD', eur: 'EUR', euro: 'EUR', euros: 'EUR', cdf: 'CDF', franc: 'CDF',
  francs: 'CDF', 'franc congolais': 'CDF', fc: 'CDF', xaf: 'XAF', xof: 'XOF', fcfa: 'XAF', gbp: 'GBP', livre: 'GBP',
  livres: 'GBP', cad: 'CAD', zar: 'ZAR', ngn: 'NGN', rwf: 'RWF', ugx: 'UGX', kes: 'KES', tzs: 'TZS',
  aed: 'AED', cny: 'CNY', jpy: 'JPY', inr: 'INR', mad: 'MAD', chf: 'CHF'
};

// "100 usd en cdf", "combien font 50 euros en dollars", "taux usd cdf"
function parseRate(low) {
  const m = String(low).trim().match(/^(?:(?:convertis?|combien (?:font|fait|vaut|valent)|taux(?: de change)?(?: de)?)\s+)?(\d+(?:[ .,]\d+)*)?\s*([a-zé]+(?: congolais)?)\s+(?:en|to|vers|->)\s+([a-zé]+)\s*\??$/);
  if (!m) return null;
  const from = CUR[m[2]];
  const to = CUR[m[3]];
  if (!from || !to || from === to) return null;
  const amount = m[1] ? parseFloat(m[1].replace(/\s/g, '').replace(',', '.')) : 1;
  return { amount: amount > 0 ? amount : 1, from, to };
}

// Demande de modification d'une image déjà envoyée
function detectEditIntent(text) {
  const t = String(text).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!t) return false;
  return /^(?:(?:s'il te pla[iî]t|stp|svp|peux-tu|tu peux|lumin(?: ia)?)[ ,]*)*(?:modifie|modifier|[ée]dite|[ée]diter|retouche|retoucher|transforme|transformer|change|changer|ajoute|ajouter|enl[èe]ve|enlever|supprime|supprimer|remplace|remplacer|colorie|rends|mets|edit)\b/.test(t);
}

// Paroles et TikTok compris directement, sans dépendre de l'IA
function detectQuickIntent(text) {
  const t = String(text).replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!t || t.length > 90) return null;
  let m;
  if ((m = t.match(/^(?:(?:donne|envoie|cherche|trouve|affiche|montre)(?:[- ]moi)?\s+|je (?:veux|voudrais)\s+)?(?:les\s+)?(?:paroles?|lyrics)\s+(?:de la chanson\s+|de\s+|d'|du\s+|des\s+)?(.+)$/i)))
    return { kind: 'LYRICS', arg: m[1].replace(/[?!.]+$/, '') };
  if ((m = t.match(/^(?:(?:cherche|trouve|donne|envoie|montre)(?:[- ]moi)?\s+(?:une?\s+)?(?:vid[ée]o\s+)?)?tik ?tok\s+(?:sur\s+|de\s+|d')?(.+)$/i)))
    return { kind: 'TIKTOK', arg: m[1].replace(/[?!.]+$/, '') };

  const low = t.toLowerCase();
  if ((m = low.match(/^(?:(?:quelle?(?: est)?|donne(?:-moi)?|dis(?:-moi)?|c'est quoi)\s+(?:la\s+)?)?m[ée]t[ée]o(?:\s+(?:actuelle\s+)?(?:à |a |de |du |en |au |pour |sur )?(.+))?$/)))
    return { kind: 'WEATHER', arg: (m[1] || 'Kinshasa').replace(/[?!.]+$/, '') };
  if ((m = low.match(/^(?:il fait quel temps|quel temps (?:fait-il )?|quelle temp[ée]rature (?:fait-il )?)(?:à |a |de |en |au |sur )?(.+)$/)))
    return { kind: 'WEATHER', arg: m[1].replace(/[?!.]+$/, '') };

  if ((m = low.match(/^(?:combien (?:vaut|co[uû]te)|prix|cours|valeur)\s+(?:actuel\s+)?(?:du |de la |de l'|d'|de |le |la )?([a-z]+)\s*\??$/)) && COINS[m[1]])
    return { kind: 'CRYPTO', arg: COINS[m[1]] };

  const rate = parseRate(low);
  if (rate) return { kind: 'RATE', arg: `${rate.amount}|${rate.from}|${rate.to}` };

  if ((m = low.match(/^(?:recherche|cherche)\s+(?:sur\s+)?(?:le\s+)?(?:web|internet|google)\s+(.+)$/)))
    return { kind: 'WEB', arg: m[1].replace(/[?!.]+$/, '') };
  return null;
}

// Filet de sécurité si les moteurs IA sont tous en panne : on comprend quand même la demande
function detectMediaIntent(text) {
  const t = String(text).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  let m;
  if ((m = t.match(/(?:dessine|g[ée]n[èe]re|cr[ée]e|fais|fabrique|imagine)(?:[- ]moi)?\s+(?:une?|des|l')?\s*(?:image|photo|dessin|logo|illustration|affiche|wallpaper|portrait)\s*(?:de |d'|du |des |avec |:)?\s*(.+)/)))
    return { kind: 'IMAGINE', arg: m[1] };
  if ((m = t.match(/^dessine(?:[- ]moi)?\s+(.+)/))) return { kind: 'IMAGINE', arg: m[1] };
  if ((m = t.match(/\bcarte\s+(?:de |d'|du |des )?(.+)/)) || (m = t.match(/\blocalise(?:[- ]moi)?\s+(.+)/)))
    return { kind: 'MAP', arg: m[1].replace(/[?!.]+$/, '') };
  if ((m = t.match(/\bpinterest\s+(.+)/))) return { kind: 'PIN', arg: m[1] };
  return null;
}

// Écrit ce que Lumin va dire à voix haute (en fonction de la demande de l'utilisateur)
async function composeSpeech(user, request) {
  const name = displayName(user);
  const prompt =
    `Tu es ${BOT_NAME}, créé par ${CREATOR}. L'utilisateur te demande de parler en vocal : "${String(request).slice(0, 300)}". ` +
    `Écris UNIQUEMENT ce que tu vas dire à voix haute : 3 à 5 phrases naturelles et chaleureuses, dans sa langue (français par défaut), ` +
    `sans emojis, sans markdown, sans guillemets, sans te présenter si ce n'est pas demandé.` +
    (name ? ` Son prénom : ${name}.` : '');
  const text = await runEngines({ flat: prompt, messages: [{ role: 'user', content: prompt }], cid: `lumin-talk-${Date.now()}` });

  const clean = text ? cleanForSpeech((parseTrigger(text) ? parseTrigger(text).intro : text) || text) : '';
  return clean || `Salut${name ? ' ' + name : ''} ! Moi c'est ${BOT_NAME}, créé par ${CREATOR}. Je suis là pour discuter, créer des images, chanter et plus encore. Dis-moi ce que tu veux !`;
}

// ===================== COMMANDE LUMIN =====================
module.exports = {
  name: 'lumin',
  description: 'Lumin IA : discute, images, voix, musique 🤖',
  author: 'Célestin',

  async execute(senderId, args, pageAccessToken, sendMessage, event) {
    let text = args.join(' ').trim();
    const replyTo = event?.message?.mid ? { mid: event.message.mid } : null;
    const isAdmin = ADMIN_IDS.includes(String(senderId));
    const debug = isAdmin || ADMIN_IDS.length === 0; // sans ADMIN_IDS, la raison des erreurs s'affiche pour tous
    const why = e => (debug ? `\n🔧 ${errReason(e)}` : '');
    let firstSent = false;
    let voiceIn = false;

    // Texte en petites capitales ; le premier message répond au message de l'utilisateur.
    // Si sendMessage ne renvoie rien (undefined), on considère que c'est envoyé : pas de doublon.
    const say = async msg => {
      const message = { text: toSmallCaps(msg) };
      if (replyTo && !firstSent) {
        firstSent = true;
        const sent = await sendMessage(senderId, { ...message, reply_to: replyTo }, pageAccessToken);
        if (sent === null || sent === false) return sendMessage(senderId, message, pageAccessToken);
        return sent;
      }
      firstSent = true;
      return sendMessage(senderId, message, pageAccessToken);
    };

    const sendFile = file => sendAttachment(senderId, file, pageAccessToken);
    const imageFile = img => ({ type: 'image', buffer: img.buffer, mime: img.mime, filename: 'lumin.jpg' });
    const audioFile = (a, name = 'lumin.mp3') => ({ type: 'audio', buffer: a.buffer, mime: a.mime || 'audio/mpeg', filename: name });

    const deliver = async (intro, makeFile, errorText) => {
      if (intro) await say(intro);
      try {
        const file = await makeFile();
        const sent = await sendFile(file);
        if (!sent) await say(errorText);
      } catch (error) {
        console.error('Erreur média :', error.response?.data || error.message);
        await say(errorText);
      }
    };

    // 🎙️ Lit un texte à voix haute et envoie le vocal
    const speak = async msg => {
      try {
        const clean = cleanForSpeech(msg);
        if (!clean) return false;
        sendTyping(senderId, pageAccessToken);
        const sent = await sendFile(audioFile(await media.textToSpeech(clean)));
        return Boolean(sent);
      } catch (error) {
        console.error('Voix :', error.message);
        return false;
      }
    };

    // ===== Actions =====
    const doImagine = (prompt, intro) =>
      deliver(
        intro || '🎨 Je génère ton image, patiente un instant... ✨',
        async () => imageFile(await media.generateImage(prompt)),
        '❌ Erreur lors de la génération de l\'image. Réessaie dans un moment 🙏' + (debug && geminiImage.lastError ? `\n🔧 Gemini image : ${geminiImage.lastError}` : '')
      );

    const doMap = async (location, intro) => {
      await say(intro || `📍 Je prépare la carte de ${location}...`);
      try {
        const map = await media.getMapImage(location);
        const sent = await sendFile(imageFile(map));
        if (!sent) return say('❌ Impossible d\'afficher la carte pour le moment 🙏');
        await say(`📍 ${map.name}\n🔗 ${map.link}`);
      } catch (error) {
        console.error('Erreur carte :', error.message);
        await say('❌ Impossible de trouver ce lieu pour le moment 🙏');
      }
    };

    const doSay = async (speech, intro) => {
      await say(intro || '🎙️ Je prépare ton message vocal...');
      const ok = await speak(speech);
      if (!ok) await say('❌ Impossible de générer la voix pour le moment 🙏');
    };

    // 👁️ Vision connectée à l'IA : prénom, historique, description précédente
    const doVision = async (imageUrl, question, intro) => {
      const user = store.getUser(senderId);
      const entry = lastImages.get(senderId);
      const same = entry && entry.url === imageUrl;
      const ctx = {
        name: displayName(user),
        history: historyLines(user, 800).map(h => `${h.role === 'user' ? 'Utilisateur' : 'Lumin'} : ${h.text}`).join('\n'),
        lastDesc: same ? entry.desc || '' : ''
      };
      await say(intro || '👁️ Je regarde ton image...');
      try {
        const description = limitReply(cleanMarkdown(await media.analyzeImage(imageUrl, question, ctx)), 1500);
        if (same) { entry.desc = description.slice(0, 600); entry.at = Date.now(); }
        store.addHistory(senderId, 'user', `[Image envoyée]${question ? ' ' + question : ''}`);
        store.addHistory(senderId, 'bot', description);
        for (const chunk of splitText(description, MAX_REPLY_CHARS)) await say(chunk);
        if (user.voice) await speak(description);
      } catch (error) {
        console.error('Erreur vision :', error.response?.data || error.message);
        await say('❌ Impossible d\'analyser cette image 🙏' + why(error) + (debug && geminiVision.lastError ? `\n🔧 Gemini : ${geminiVision.lastError}` : ''));
      }
    };

    const doAnime = async (query, intro) => {
      await say(intro || `🔎 Je cherche l'anime : ${query}...`);
      try {
        const items = await media.animeSearch(query);
        if (!items.length) return say('❌ Aucun anime trouvé 🙏');

        const lines = items.slice(0, 5).map(
          (a, i) => `${i + 1}. ${a.title}${a.info ? `\n   ${a.info}` : ''}${a.url ? `\n   🔗 ${a.url}` : ''}`
        );
        let msg = `🎌 Résultats pour "${query}" :\n\n${lines.join('\n\n')}`;
        if (items[0].synopsis) msg += `\n\n📝 ${items[0].synopsis.slice(0, 300)}`;
        for (const chunk of splitText(msg, MAX_REPLY_CHARS)) await say(chunk);

        if (items[0].image) {
          try {
            await sendFile(imageFile(await media.downloadBuffer(items[0].image, 20000)));
          } catch (error) {
            console.error('Image anime :', error.message);
          }
        }
      } catch (error) {
        console.error('Erreur anime :', error.response?.data || error.message);
        await say('❌ La recherche d\'anime est indisponible pour le moment 🙏');
      }
    };

    const doSong = async (description, seconds, intro) => {
      await say(intro || `🎵 Je compose ta chanson (${seconds} s), ça peut prendre une minute... ⏳`);
      try {
        const song = await media.aiSong(description, seconds);
        const sent = await sendFile(audioFile(song, 'lumin-chanson.mp3'));
        if (sent) return;
        throw new Error('envoi du fichier refusé');
      } catch (error) {
        console.error('Erreur chanson :', error.response?.data || error.message);
      }
      // Secours : paroles écrites + lues à voix haute
      const lyrics = await writeLyrics(description);
      if (lyrics) {
        await say('🎤 Le studio est saturé, je te donne les paroles et je te les dis en vocal :');
        for (const chunk of splitText(lyrics, MAX_REPLY_CHARS)) await say(chunk);
        await speak(lyrics);
      } else {
        await say('❌ Impossible de créer la chanson pour le moment 🙏');
      }
    };

    // 🗣️ "Parle un peu" : l'IA écrit ce qu'elle dit, puis la voix le lit
    const doTalk = async (request, intro) => {
      const user = store.getUser(senderId);
      await say(intro || '🎙️ Ok, écoute-moi bien...');
      const speech = await composeSpeech(user, request);
      store.addHistory(senderId, 'user', request);
      store.addHistory(senderId, 'bot', speech);
      const ok = await speak(speech);
      if (!ok) {
        await say('🔇 Ma voix fait des siennes, je te l\'écris :');
        for (const chunk of splitText(speech, MAX_REPLY_CHARS)) await say(chunk);
      }
    };

    // 🎤 "Chante un peu" : vraie chanson, ou paroles récitées si le studio est en panne
    const doSing = async (theme, intro) => {
      const topic = theme || 'une chanson joyeuse et motivante';
      store.addHistory(senderId, 'user', `chante : ${topic}`);
      store.addHistory(senderId, 'bot', `(chanson : ${topic})`);
      return doSong(`chanson en français : ${topic}`, SONG_DEFAULT_SECONDS, intro || '🎤 Je me chauffe la voix, je te prépare ça... ⏳');
    };

    const doLyrics = async (query, intro) => {
      await say(intro || `📜 Je cherche les paroles : ${query}...`);
      try {
        const r = await media.getLyrics(query);
        if (!r || !r.lyrics) return say('❌ Paroles introuvables. Essaie avec le titre et l\'artiste 🙏');
        if (r.image) await sendFile(imageFile(r.image));

        let head = `🎵 ${r.song}`;
        if (r.artist) head += `\n👤 ${r.artist}`;
        if (r.album) head += `\n💿 ${r.album}`;
        let body = r.lyrics;
        if (body.length > 7000) body = body.slice(0, 7000) + '\n\n... (suite tronquée)';

        store.addHistory(senderId, 'user', `paroles : ${query}`);
        store.addHistory(senderId, 'bot', `(paroles de ${r.song}${r.artist ? ' - ' + r.artist : ''} envoyées)`);
        for (const chunk of splitText(`${head}\n\n📜 Paroles :\n${body}`, MAX_REPLY_CHARS)) await say(chunk);
      } catch (error) {
        console.error('Erreur paroles :', error.response?.status || error.message);
        await say('❌ Impossible de récupérer les paroles pour le moment 🙏');
      }
    };

    const doTikTok = async (query, intro) => {
      await say(intro || `🎞️ Je cherche une vidéo TikTok : ${query}...`);
      try {
        const v = await media.tiktokSearch(query);
        if (!v) return say('❌ Aucune vidéo trouvée 🙏');

        const stats = v.stats || {};
        let info = `🎞️ ${v.title || query}`.slice(0, 300);
        if (v.author) info += `\n👤 ${v.author}`;
        if (v.hashtags) info += `\n🏷️ ${v.hashtags}`;
        info += `\n❤️ ${stats.likes ?? 0} · 💬 ${stats.comments ?? 0} · 🔁 ${stats.shares ?? 0}`;

        const sent = await sendFile({ type: 'video', buffer: v.buffer, mime: v.mime, filename: 'tiktok.mp4' });
        if (!sent) return say(`❌ Vidéo trop lourde pour Messenger, la voici en lien :\n${v.url}`);
        await say(info);
      } catch (error) {
        console.error('Erreur TikTok :', error.response?.status || error.message);
        await say('❌ Impossible de récupérer la vidéo TikTok pour le moment 🙏');
      }
    };

    const doEdit = async (imageUrl, prompt, intro) => {
      await say(intro || '🖌️ Je modifie ton image, patiente un instant... ✨');
      try {
        const img = await media.editImage(imageUrl, prompt);
        const sent = await sendFile(imageFile(img));
        if (!sent) return say('❌ Impossible d\'envoyer l\'image modifiée 🙏');
        store.addHistory(senderId, 'user', `[Image à modifier] ${prompt}`.slice(0, 300));
        store.addHistory(senderId, 'bot', '(image modifiée envoyée)');
        await say(`✅ Image modifiée !\n📝 ${String(prompt).slice(0, 200)}`);
      } catch (error) {
        console.error('Erreur édition :', error.response?.status || error.message);
        await say('❌ Impossible de modifier cette image pour le moment 🙏' + why(error));
      }
    };

    const doWeather = async (place, intro) => {
      await say(intro || `🌍 Je regarde la météo à ${place}...`);
      try {
        const w = await media.getWeather(place);
        if (!w) return say('❌ Ville introuvable. Essaie avec le nom de la ville et du pays 🙏');
        store.addHistory(senderId, 'user', `météo ${place}`);
        store.addHistory(senderId, 'bot', `(météo de ${place} envoyée)`);
        await say(w);
      } catch (error) {
        console.error('Erreur météo :', error.response?.status || error.message);
        await say('❌ Météo indisponible pour le moment 🙏' + why(error));
      }
    };

    const doRate = async (amount, from, to, intro) => {
      if (intro) await say(intro);
      try {
        const r = await media.getRate(from, to, amount);
        if (!r) return say('❌ Taux de change indisponible pour cette paire 🙏');
        const f = n => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 4 });
        await say(`💱 ${f(r.amount)} ${r.from} = ${f(r.result)} ${r.to}\n📊 1 ${r.from} = ${f(r.rate)} ${r.to}${r.updated ? `\n🕒 Mis à jour : ${r.updated}` : ''}`);
      } catch (error) {
        console.error('Erreur taux :', error.response?.status || error.message);
        await say('❌ Taux de change indisponible pour le moment 🙏');
      }
    };

    const doCrypto = async (id, intro) => {
      if (intro) await say(intro);
      try {
        const r = await media.getCrypto(id);
        if (!r) return say('❌ Cours indisponible pour cette crypto 🙏');
        const f = n => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 6 });
        const ch = typeof r.usd_24h_change === 'number' ? `${r.usd_24h_change >= 0 ? '📈 +' : '📉 '}${r.usd_24h_change.toFixed(2)}% sur 24 h` : '';
        await say(`🪙 ${id.toUpperCase()}\n💵 ${f(r.usd)} USD · 💶 ${f(r.eur)} EUR${ch ? `\n${ch}` : ''}`);
      } catch (error) {
        console.error('Erreur crypto :', error.response?.status || error.message);
        await say('❌ Cours des cryptos indisponible pour le moment (réessaie dans une minute) 🙏');
      }
    };

    const doWeb = async (query, intro) => {
      await say(intro || '🔎 Je cherche ça en direct...');
      try {
        const user = store.getUser(senderId);
        const answer = await searchAnswer([
          { role: 'system', content: liveSystem(user, 'LONGUEUR : 4 à 8 lignes maximum.') },
          { role: 'user', content: String(query).slice(0, 500) }
        ], 800);
        if (!answer) return say('❌ La recherche en direct est indisponible pour le moment 🙏' + (debug && searchAnswer.lastError ? `\n🔧 ${searchAnswer.lastError}` : ''));

        let finalText = limitReply(cleanMarkdown(answer), 1100);
        if (debug && searchAnswer.degraded && searchAnswer.lastError) finalText += `\n🔧 ${searchAnswer.lastError}`;
        store.addHistory(senderId, 'user', query);
        store.addHistory(senderId, 'bot', finalText);
        for (const chunk of splitText(finalText, MAX_REPLY_CHARS)) await say(chunk);
        if (user.voice) await speak(finalText);
      } catch (error) {
        console.error('Erreur recherche :', error.response?.status || error.message);
        await say('❌ La recherche en direct est indisponible pour le moment 🙏' + why(error));
      }
    };

    // 🔧 Diagnostic : teste chaque service et dit lequel est en panne (et pourquoi)
    const doDiag = async () => {
      await say('🔧 Test des services en cours, patiente environ 30 secondes...');
      const ping = [{ role: 'user', content: 'Dis juste ok' }];
      const tests = [
        ['IA Pollinations', () => axios.post(`${GEN}/v1/chat/completions`, { model: POLLI_MODEL, messages: ping, max_tokens: 5 }, { timeout: 25000, headers: polliHeaders() })],
        ['IA Pollinations (ancienne)', () => axios.post(POLLI_TEXT_LEGACY, { model: 'openai', messages: ping, max_tokens: 5 }, { timeout: 25000 })],
        ['IA Xalman', () => axios.get(GPT_URL, { params: { prompt: 'Dis juste ok' }, timeout: 25000 })],
        ['Recherche web', () => axios.post(`${GEN}/v1/chat/completions`, { model: POLLI_SEARCH_MODEL, messages: ping, max_tokens: 5 }, { timeout: 30000, headers: polliHeaders() })],
        ['Météo Open-Meteo', () => axios.get('https://geocoding-api.open-meteo.com/v1/search', { params: { name: 'Kinshasa', count: 1 }, timeout: 20000 })],
        ['Météo wttr.in', () => axios.get('https://wttr.in/Kinshasa', { params: { format: 'j1' }, timeout: 25000, headers: { 'User-Agent': 'curl/8.0' } })],
        ['Taux de change', () => axios.get('https://open.er-api.com/v6/latest/USD', { timeout: 20000 })],
        ...(geminiKeys().length ? [['Gemini (vision)', () => geminiCall(
          geminiModels()[0], geminiKeys()[0],
          { contents: [{ role: 'user', parts: [{ text: 'Dis juste ok' }] }], generationConfig: { maxOutputTokens: 10 } },
          { timeout: 25000 }
        )]] : []),
        ...(geminiKeys().length ? [['Gemini + recherche Google', () => geminiCall(
          geminiSearchModels()[0], geminiKeys()[0],
          { contents: [{ role: 'user', parts: [{ text: 'Quel jour sommes-nous ?' }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 20 } },
          { timeout: 30000 }
        )]] : []),
        ['Paroles', () => axios.get(LYRICS_API, { params: { song: 'hello adele' }, timeout: 25000 })],
        ['Modification d\'image', async () => {
          const r = await axios.get(EDIT_API, { params: { url: 'https://picsum.photos/200', prompt: 'test' }, timeout: 30000, validateStatus: () => true, responseType: 'arraybuffer' });
          if (r.status >= 400) throw Object.assign(new Error('refusé'), { response: { status: r.status } });
        }]
      ];
      const run = async ([name, fn]) => {
        const t0 = Date.now();
        try {
          await fn();
          return `✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`;
        } catch (error) {
          return `❌ ${name} : ${errReason(error)}`;
        }
      };
      const lines = await Promise.all(tests.map(run));
      await say([
        '🔧 Diagnostic Lumin',
        `🔑 POLLI_KEY : ${POLLI_KEY ? 'oui' : 'NON (certains services Pollinations peuvent refuser)'}`,
        `🔑 Token Gemini unique (vision, chat, image) : ${geminiKeys().length ? "OK" : 'NON (GEMINI_API_KEY_GPT4 absente ou invalide sur Render)'}`,
        `👑 ADMIN_IDS : ${ADMIN_IDS.length ? 'oui' : 'non défini'}`,
        '',
        ...lines
      ].join('\n'));
    };

    const doPin = async (query, intro) => {
      await say(intro || `📱 Recherche Pinterest : ${query}...`);
      try {
        const pins = await pinterest.searchPins(query);
        if (!pins.length) return say('❌ Aucun résultat trouvé sur Pinterest.');

        pinSessions.set(senderId, { query, pins, page: 1, at: Date.now() });
        const count = Math.min(pinterest.PER_PAGE, pins.length);

        try {
          const buffer = await pinterest.createCatalogue(pins.slice(0, pinterest.PER_PAGE), query, 1);
          const sent = await sendFile({ type: 'image', buffer, mime: 'image/png', filename: 'pinterest.png' });
          if (!sent) throw new Error('envoi refusé');
          await say(`📲 Catalogue : ${query}\nRéponds avec un numéro (1-${count}) pour l'image en HD, ou "page 2" 👇`);
        } catch (error) {
          // Secours sans module canvas : on envoie directement les 5 premières images
          console.error('Catalogue indisponible :', error.message);
          let n = 0;
          for (const pin of pins.slice(0, 5)) {
            try {
              const sent = await sendFile(imageFile(await media.downloadBuffer(pinterest.pinUrl(pin), 20000)));
              if (sent) n++;
            } catch {
              // image suivante
            }
          }
          await say(n ? `📲 Voici ${n} images pour "${query}" 👆` : '❌ Impossible d\'envoyer les images Pinterest 🙏');
        }
      } catch (error) {
        console.error('Erreur Pinterest :', error.message);
        await say('❌ Pinterest est momentanément indisponible 🙏');
      }
    };

    const handlePinSession = async () => {
      const session = pinSessions.get(senderId);
      if (!session) return false;
      if (Date.now() - session.at > PIN_TTL_MS) {
        pinSessions.delete(senderId);
        return false;
      }

      const pageMatch = text.match(/^page\s*(\d+)$/i);
      const choiceMatch = text.match(/^(\d{1,2})$/);
      if (!pageMatch && !choiceMatch) return false;

      session.at = Date.now();
      const per = pinterest.PER_PAGE;
      const totalPages = Math.ceil(session.pins.length / per);

      if (pageMatch) {
        const page = parseInt(pageMatch[1], 10);
        if (page < 1 || page > totalPages) {
          await say(`❌ Page invalide (1-${totalPages})`);
          return true;
        }
        session.page = page;
        try {
          const start = (page - 1) * per;
          const buffer = await pinterest.createCatalogue(session.pins.slice(start, start + per), session.query, page);
          await sendFile({ type: 'image', buffer, mime: 'image/png', filename: 'pinterest.png' });
          await say(`📲 Page ${page}/${totalPages} : ${session.query}`);
        } catch (error) {
          console.error('Erreur page Pinterest :', error.message);
          await say('❌ Impossible d\'afficher cette page 🙏');
        }
        return true;
      }

      const choice = parseInt(choiceMatch[1], 10);
      const pagePins = session.pins.slice((session.page - 1) * per, session.page * per);
      if (choice < 1 || choice > pagePins.length) {
        await say(`❌ Entre un chiffre entre 1 et ${pagePins.length}`);
        return true;
      }
      const url = pinterest.pinUrl(pagePins[choice - 1]);
      await deliver(
        `✨ Voici l'image n°${choice} en HD !`,
        async () => imageFile(await media.downloadBuffer(url, 20000)),
        '❌ Erreur lors du téléchargement de l\'image 🙏'
      );
      return true;
    };

    // ===== Début du traitement =====
    sendTyping(senderId, pageAccessToken);

    // Image reçue : on la garde 10 min et on l'analyse
    const incomingImage = getAttachmentUrl(event, 'image');
    if (incomingImage) {
      lastImages.set(senderId, { url: incomingImage, at: Date.now() });
      if (text && detectEditIntent(text)) return doEdit(incomingImage, text);
      return doVision(incomingImage, text);
    }
    const recentImage = () => {
      const entry = lastImages.get(senderId);
      return entry && Date.now() - entry.at < IMAGE_TTL_MS ? entry.url : null;
    };

    // 🎧 Vocal reçu : on le transcrit, puis Lumin répond aussi en vocal
    const incomingAudio = getAttachmentUrl(event, 'audio');
    if (incomingAudio && !text) {
      await say('🎧 J\'écoute ton vocal...');
      try {
        text = await media.transcribeAudio(incomingAudio);
        voiceIn = true;
        await say(`🗣️ J'ai entendu : ${text}`);
      } catch (error) {
        console.error('Erreur transcription :', error.message);
        await say('❌ Je n\'ai pas réussi à écouter ton vocal. Écris-moi ton message 🙏');
        return;
      }
    }

    if (!text) {
      await say(WELCOME);
      return;
    }

    if (await handlePinSession()) return;

    const low = text.toLowerCase();

    if (['reset', 'clear', 'effacer'].includes(low)) {
      store.clearHistory(senderId);
      pinSessions.delete(senderId);
      lastImages.delete(senderId);
      await say('🧹 Mémoire effacée ! On repart de zéro ✨');
      return;
    }

    if (['aide', 'help', 'menu', 'nouveautés', 'nouveautes', 'start'].includes(low)) {
      await say(WELCOME);
      return;
    }

    // 🔊 Mode vocal permanent
    const voiceCmd = low.match(/^(?:voix|voice|vocal)\s+(on|off|oui|non|active|desactive|désactive)$/);
    if (voiceCmd) {
      const user = store.getUser(senderId);
      user.voice = ['on', 'oui', 'active'].includes(voiceCmd[1]);
      store.save();
      await say(user.voice ? '🔊 Mode vocal activé ! Je te réponds maintenant aussi à voix haute 🎙️' : '🔇 Mode vocal désactivé.');
      if (user.voice) await speak('Mode vocal activé. Maintenant, je te parle !');
      return;
    }

    // Commandes directes
    const [first, ...rest] = text.split(/\s+/);
    const word = first.toLowerCase();
    const restText = rest.join(' ').trim();

    if (word === 'imagine' && restText && !/^qu/i.test(restText)) return doImagine(restText);
    if (word === 'say' && restText) return doSay(restText);
    if (word === 'pin' && restText) return doPin(restText);
    if (word === 'map' && restText) return doMap(restText);
    if (['anime', 'animé', 'animesearch'].includes(word) && restText) return doAnime(restText);
    if (['song', 'chanson'].includes(word) && restText) {
      const m = restText.match(/^(\d{1,3})\s*s?\s+(.+)$/i);
      const seconds = m ? Math.min(120, Math.max(5, parseInt(m[1], 10))) : SONG_DEFAULT_SECONDS;
      return doSong(m ? m[2] : restText, seconds);
    }
    if (['diag', 'diagnostic'].includes(word) && debug) return doDiag();
    if (['meteo', 'météo'].includes(word)) return doWeather(restText || 'Kinshasa');
    if (['taux', 'change', 'convertis', 'convertir'].includes(word)) {
      const r = parseRate(restText.toLowerCase());
      if (r) return doRate(r.amount, r.from, r.to);
      return say('💱 Exemple : taux 100 usd en cdf');
    }
    if (word === 'crypto') {
      const id = COINS[restText.toLowerCase()];
      return id ? doCrypto(id) : say('🪙 Exemple : crypto bitcoin (dispo : bitcoin, ethereum, solana, bnb, xrp, doge, usdt, cardano, tron, litecoin, ton)');
    }
    if (['gemini', 'gem'].includes(word)) {
      if (!geminiKeys().length) {
        return say('❌ Clé Gemini manquante : ajoute GEMINI_API_KEY dans les variables Render (clé gratuite sur aistudio.google.com/apikey) 🔑');
      }
      if (!restText) {
        return say([
          '🌟 LUMIN GEMINI AI',
          '',
          '🧠 gemini Bonjour Lumin : discute et cherche sur le web en direct',
          '🎨 gemini image Un paysage futuriste : crée une image',
          '',
          '⚡ Tu peux aussi me parler normalement, j’utilise Gemini automatiquement.'
        ].join('\n'));
      }
      const g = restText.match(/^(?:image|img|imagine|dessine)\s+(.+)$/i);
      if (g) return doImagine(g[1], '🎨 | LUMIN GEMINI crée ton image...');
      return doWeb(restText, '🧠 | LUMIN GEMINI réfléchit...');
    }
    if (['recherche', 'search'].includes(word) && restText) return doWeb(restText);
    if (['actu', 'actus', 'actualite', 'actualité', 'actualites', 'actualités', 'news'].includes(word)) {
      return doWeb(restText ? `dernières actualités : ${restText}` : 'les dernières actualités du jour en RDC et dans le monde');
    }
    if (['lyrics', 'paroles', 'parole'].includes(word) && restText) return doLyrics(restText);
    if (['tiktok', 'tt'].includes(word) && restText) return doTikTok(restText);
    if (['edit', 'modifie', 'modifier', 'édite', 'edite'].includes(word) && restText) {
      const img = recentImage();
      if (img) return doEdit(img, restText);
      if (word === 'edit') return say('⚠️ Envoie-moi d\'abord l\'image à modifier, puis écris : edit [ce que tu veux] 📸');
    }
    if (['vision', 'voir', 'describe'].includes(word) && recentImage()) {
      return doVision(recentImage(), restText);
    }

    // 🗣️ Demandes naturelles : "parle un peu", "chante un peu"... pas besoin de commande
    const speechIntent = detectSpeechIntent(text);
    if (speechIntent) {
      if (speechIntent.kind === 'sing') return doSing(speechIntent.theme);
      return doTalk(text);
    }

    // 🖌️ Il vient d'envoyer une image et demande de la modifier
    if (recentImage() && detectEditIntent(text)) return doEdit(recentImage(), text);

    // 👁️ Question de suivi sur l'image récente : on repart vers la vraie image
    if (recentImage() && detectImageFollowup(text)) return doVision(recentImage(), text);

    const runAction = async (kind, arg, intro) => {
      switch (kind) {
        case 'IMAGINE': return doImagine(arg, intro);
        case 'MAP': return doMap(arg, intro);
        case 'AUDIO': {
          // Si l'IA a recopié la demande au lieu de parler, on fait écrire le vrai texte
          if (detectSpeechIntent(arg) || arg.length < 12) return doTalk(text, intro);
          return doSay(arg, intro);
        }
        case 'PIN': return doPin(arg, intro);
        case 'ANIME': return doAnime(arg, intro);
        case 'SONG': return doSing(arg, intro);
        case 'LYRICS': return doLyrics(arg, intro);
        case 'WEATHER': return doWeather(arg, intro);
        case 'WEB': return doWeb(arg, intro);
        case 'CRYPTO': return doCrypto(arg, intro);
        case 'RATE': {
          const [amount, from, to] = arg.split('|');
          return doRate(parseFloat(amount) || 1, from, to, intro);
        }
        case 'TIKTOK': return doTikTok(arg, intro);
        case 'EDIT': {
          const img = recentImage();
          if (!img) return say('⚠️ Envoie-moi d\'abord l\'image à modifier, puis redemande-moi 📸');
          return doEdit(img, arg, intro);
        }
        case 'VISION': {
          const img = recentImage();
          if (!img) return say('⚠️ Envoie-moi d\'abord une image, puis redemande-moi 📸');
          return doVision(img, arg, intro);
        }
      }
    };

    // 📜🎞️ Paroles et TikTok en langage naturel
    const quick = detectQuickIntent(text);
    if (quick) return runAction(quick.kind, quick.arg);

    // ===== Conversation avec l'IA =====
    try {
      const user = await ensureProfile(senderId, pageAccessToken);

      const nameMatch = text.match(/^(?:je m['’]appelle|je me nomme|mon nom est|appelle[- ]moi)\s+(.{1,40})$/i);
      if (nameMatch) {
        user.customName = nameMatch[1].replace(/[.!?]+$/, '').trim();
        store.save();
      }

      if (!displayName(user) && user.awaitingName && !nameMatch) {
        const candidate = text.replace(/[.!?,]+$/, '').trim();
        if (
          !NOT_A_NAME.has(candidate.toLowerCase()) &&
          /^\p{L}[\p{L}'’ -]{1,29}$/u.test(candidate) &&
          candidate.split(/\s+/).length <= 3
        ) {
          user.customName = candidate;
        }
        user.awaitingName = false;
        store.save();
      }

      const ai = await askAI(senderId, text, user, isAdmin);
      const answer = cleanMarkdown(ai.text);
      const trigger = parseTrigger(answer);

      if (trigger && trigger.arg) {
        const intro = cleanMarkdown(trigger.intro);
        store.addHistory(senderId, 'user', text);
        store.addHistory(senderId, 'bot', intro || `(${trigger.kind.toLowerCase()} : ${trigger.arg.slice(0, 200)})`);
        return runAction(trigger.kind, trigger.arg, intro);
      }

      // Moteurs IA en panne : on comprend quand même une demande d'image, de carte ou de Pinterest
      if (ai.fallback) {
        const found = detectMediaIntent(text);
        if (found) return runAction(found.kind, found.arg);
      }

      const finalText = trigger ? trigger.intro || '😊' : limitReply(answer, ai.maxChars || 800);
      store.addHistory(senderId, 'user', text);
      store.addHistory(senderId, 'bot', finalText);

      for (const chunk of splitText(finalText, MAX_REPLY_CHARS)) await say(chunk);

      // Il parle : vocal en plus du texte (mode vocal ou question posée en vocal)
      if (user.voice || voiceIn) await speak(finalText);

      if (!displayName(user) && !user.askedName) {
        user.askedName = true;
        user.awaitingName = true;
        store.save();
        await say('🙋 Au fait, comment tu t\'appelles ? Écris-
