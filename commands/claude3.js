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
  '👁️ envoie une image : je la décris',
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

// 👁️ Vision
async function analyzeImage(imageUrl, question) {
  const q = question || 'Décris cette image clairement, en français.';
  const img = await downloadBuffer(imageUrl, 30000);
  const content = [
    { type: 'text', text: q },
    { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.buffer.toString('base64')}` } }
  ];
  const body = { model: POLLI_MODEL, messages: [{ role: 'user', content }], max_tokens: 700 };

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

const media = {
  generateImage, getMapImage, textToSpeech, transcribeAudio, analyzeImage,
  downloadBuffer, animeSearch, aiSong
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

const getTime = () => new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Kinshasa' });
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
    `Style : pote décontracté, chaleureux, beaucoup d'emojis. Donne des réponses COMPLÈTES et bien développées (8 à 15 lignes) : explique, donne des exemples, des étapes ou des conseils concrets. Ne réponds court (1 à 3 lignes) que pour un simple salut ou une question fermée. Ne coupe jamais ta réponse. Réponds dans la langue de l'utilisateur (français par défaut). Pas de titres markdown. Respecte TOUJOURS ces règles de style et de personnalité.`,
    `Déclencheurs, uniquement si la demande l'exige : écris une courte phrase sympa puis le déclencheur seul sur sa ligne :`,
    `IMAGINE_TRIGGER: [description détaillée en anglais de l'image à générer]`,
    `VISION_TRIGGER: [question sur l'image envoyée par l'utilisateur]`,
    `PIN_TRIGGER: [mot-clé de recherche Pinterest]`,
    `MAP_TRIGGER: [nom du lieu]`,
    `AUDIO_TRIGGER: [les VRAIS mots que tu vas dire à voix haute, 2 à 4 phrases naturelles sans emojis]`,
    `ANIME_TRIGGER: [nom de l'anime à chercher]`,
    `SONG_TRIGGER: [thème de la chanson à créer, en français]`,
    `L'utilisateur parle naturellement, jamais avec des commandes. S'il te demande de parler, de dire quelque chose, d'envoyer un vocal ou ta voix ("parle un peu", "dis-moi bonjour en vocal") : une courte phrase puis AUDIO_TRIGGER avec les vrais mots que tu dis, jamais sa demande recopiée.`,
    `S'il te demande de chanter ou de faire une chanson ("chante un peu", "une chanson pour ma maman") : une courte phrase puis SONG_TRIGGER avec le thème.`,
    `S'il te demande une image/un dessin, une carte/un lieu, des idées Pinterest, un anime ou de regarder sa photo : utilise le déclencheur correspondant.`,
    name
      ? `Nom de l'utilisateur : ${name}. Appelle-le par son prénom naturellement.`
      : `Tu ne connais pas le nom de l'utilisateur ; s'il te le donne, retiens-le.`,
    isAdmin ? `Cet utilisateur est un administrateur de confiance du bot.` : '',
    `Date et heure : ${getTime()} (Kinshasa).`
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
  return r?.text || data?.choices?.[0]?.message?.content || data?.respond || data?.response || data?.text || data?.message || '';
}

// Pollinations en premier : il respecte le vrai rôle "system" (style, longueur, personnalité).
// Les moteurs Xalman (GET, tout dans l'URL) servent de secours.
const ENGINES = [
  {
    name: 'pollinations',
    ask: ({ messages }) =>
      axios.post(`${GEN}/v1/chat/completions`, { model: POLLI_MODEL, messages, max_tokens: 1500, temperature: 0.8 }, { timeout: 40000, headers: polliHeaders() })
  },
  {
    name: 'pollinations-legacy',
    ask: ({ messages }) =>
      axios.post(POLLI_TEXT_LEGACY, { model: 'openai', messages, max_tokens: 1500, temperature: 0.8 }, { timeout: 40000 })
  },
  { name: 'gpt-5-mini', ask: ({ flat, cid }) => axios.get(GPT_URL, { params: { prompt: flat, conversation_id: cid }, timeout: 30000 }) },
  { name: 'nova', ask: ({ flat }) => axios.get(NOVA_URL, { params: { prompt: flat }, timeout: 30000 }) }
];

async function runEngines(input) {
  for (const engine of ENGINES) {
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

function localFallback(question) {
  const low = String(question || '').toLowerCase();
  if (/salut|slt|\bcc\b|\byo\b|hello|bonjour|bonsoir|coucou/.test(low)) {
    return `Salut ! 😎 Moi c'est ${BOT_NAME}, créé par ${CREATOR}. Dis-moi ce que tu veux ! ✨`;
  }
  if (/cr[ée]ateur|qui .*cr[ée]/.test(low)) return `C'est ${CREATOR} qui m'a créé 🇨🇩😎`;
  return `Je t'ai bien reçu 😎 Mon cerveau est un peu chargé, redis-moi ça dans quelques secondes ! 🙏`;
}

async function askAI(senderId, question, user, isAdmin) {
  const system = buildSystem(user, isAdmin);
  const q = String(question).slice(0, 1000);

  const flatHistory = historyLines(user, FLAT_HISTORY_CHARS)
    .map(h => `${h.role === 'user' ? 'Utilisateur' : 'Assistant'} : ${h.text}`).join('\n');
  const flat = `${system}${flatHistory ? `\n\nConversation précédente :\n${flatHistory}` : ''}\n\nNouveau message de l'utilisateur : ${q}\n\nRappel : réponds comme ${BOT_NAME}, en réponse développée et complète, avec ton style de pote et tes emojis. Réponds maintenant :`;

  const messages = [
    { role: 'system', content: system },
    ...historyLines(user, MAX_HISTORY_CHARS).map(h => ({ role: h.role, content: h.text })),
    { role: 'user', content: q }
  ];

  const answer = await runEngines({ flat, messages, cid: `lumin-${senderId}-${user.epoch || 0}` });
  return answer
    ? { text: answer, fallback: false }
    : { text: localFallback(question), fallback: true };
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
  const m = text.match(/(IMAGINE|VISION|PIN|MAP|AUDIO|ANIME|SONG)_TRIGGER:?\s*([\s\S]*)/i);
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
        '❌ Erreur lors de la génération de l\'image. Réessaie dans un moment 🙏'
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

    const doVision = async (imageUrl, question, intro) => {
      await say(intro || '👁️ Analyse de l\'image en cours...');
      try {
        const description = cleanMarkdown(await media.analyzeImage(imageUrl, question));
        store.addHistory(senderId, 'user', `[Image envoyée]${question ? ' ' + question : ''}`);
        store.addHistory(senderId, 'bot', description);
        for (const chunk of splitText(description, MAX_REPLY_CHARS)) await say(chunk);
        if (store.getUser(senderId).voice) await speak(description);
      } catch (error) {
        console.error('Erreur vision :', error.response?.data || error.message);
        await say('❌ Impossible d\'analyser cette image 🙏');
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
    if (['vision', 'voir', 'describe'].includes(word) && recentImage()) {
      return doVision(recentImage(), restText);
    }

    // 🗣️ Demandes naturelles : "parle un peu", "chante un peu"... pas besoin de commande
    const speechIntent = detectSpeechIntent(text);
    if (speechIntent) {
      if (speechIntent.kind === 'sing') return doSing(speechIntent.theme);
      return doTalk(text);
    }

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
        case 'VISION': {
          const img = recentImage();
          if (!img) return say('⚠️ Envoie-moi d\'abord une image, puis redemande-moi 📸');
          return doVision(img, arg, intro);
        }
      }
    };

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

      const finalText = trigger ? trigger.intro || '😊' : answer;
      store.addHistory(senderId, 'user', text);
      store.addHistory(senderId, 'bot', finalText);

      for (const chunk of splitText(finalText, MAX_REPLY_CHARS)) await say(chunk);

      // Il parle : vocal en plus du texte (mode vocal ou question posée en vocal)
      if (user.voice || voiceIn) await speak(finalText);

      if (!displayName(user) && !user.askedName) {
        user.askedName = true;
        user.awaitingName = true;
        store.save();
        await say('🙋 Au fait, comment tu t\'appelles ? Écris-moi ton prénom, je m\'en souviendrai ! 😊');
      }
    } catch (error) {
      console.error('Erreur Lumin :', error.response?.data || error.message);
      await say('😅 Oups, une erreur est survenue. Réessaie dans un instant ! 🙏');
    }
  }
};
