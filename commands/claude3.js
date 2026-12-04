const fs = require('fs');
const path = require('path');
const axios = require('axios');

// ============================================================
//  LUMIN IA : tout est dans ce fichier
//  (IA, mémoire, noms, vision, image, voix, Pinterest, carte)
// ============================================================

// ===================== TEXTE =====================
// ====== Police petites capitales ======
const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

// Les liens ne sont pas convertis (sinon ils ne fonctionneraient plus)
function toSmallCaps(text) {
  return String(text)
    .split(/(https?:\/\/\S+)/g)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.normalize('NFD').replace(/[a-zA-Z]/g, ch => SMALL_CAPS[ch.toLowerCase()] || ch)
    )
    .join('');
}

// Découpe un long texte en messages (limite Messenger : 2000 caractères)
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

// Messenger n'affiche pas le markdown : on le retire
function cleanMarkdown(text) {
  return String(text || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`{1,3}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ===================== MÉMOIRE =====================
// Fichier de mémoire. Attention : sur l'offre gratuite de Render, le disque est
// effacé à chaque redéploiement / redémarrage.
const DB_FILE = path.join(__dirname, '..', 'data', 'lumin_memory.json');
const MEMORY_DAYS = 30;
const MEMORY_MS = MEMORY_DAYS * 24 * 60 * 60 * 1000;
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

// Sauvegarde différée pour ne pas écrire le fichier à chaque message
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(db));
    } catch (error) {
      console.error('Sauvegarde mémoire impossible :', error.message);
    }
  }, 500);
}

function getUser(id) {
  if (!db[id]) {
    db[id] = {
      name: null,        // nom complet du profil Messenger
      firstName: null,   // prénom du profil Messenger
      customName: null,  // nom donné par l'utilisateur ("je m'appelle ...")
      epoch: 0,          // change à chaque reset (nouvelle conversation côté API)
      messages: 0,
      history: [],
      firstSeen: Date.now(),
      lastSeen: Date.now()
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

// ===================== MÉDIAS (image, voix, vision) =====================
// ====== API Pollinations (image + vision), comme dans NEO ======
const POLLI_TEXT = 'https://text.pollinations.ai/openai';
const POLLI_IMAGE = 'https://image.pollinations.ai/prompt';

// Token optionnel (gratuit sur auth.pollinations.ai) : limite de requêtes plus souple
const POLLI_TOKEN = process.env.POLLI_TOKEN || '';
const polliHeaders = () => (POLLI_TOKEN ? { Authorization: `Bearer ${POLLI_TOKEN}` } : {});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Réessaie si Pollinations répond 429 (trop de requêtes)
async function withRetry(fn, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (error.response?.status === 429 && i < tries - 1) {
        await sleep(16000);
        continue;
      }
      throw error;
    }
  }
}

// Télécharge un fichier en mémoire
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

// 🎨 Génération d'image
async function generateImage(prompt) {
  const clean = String(prompt).slice(0, 600);
  const url =
    `${POLLI_IMAGE}/${encodeURIComponent(clean)}` +
    `?model=flux&width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;

  const res = await withRetry(() =>
    axios.get(url, { responseType: 'arraybuffer', timeout: 120000, headers: polliHeaders() })
  );

  const mime = String(res.headers['content-type'] || '');
  if (!mime.startsWith('image')) {
    throw new Error('L\'API n\'a pas renvoyé d\'image.');
  }

  return { buffer: Buffer.from(res.data), mime: mime.split(';')[0] };
}

// 🗺️ Carte (image générée)
function getMapImage(location) {
  return generateImage(
    `A detailed realistic geographic map showing the location of ${location}, satellite view with pin marker`
  );
}

// 🔊 Voix (Google TTS, 200 caractères maximum)
async function textToSpeech(text) {
  let googleTTS;
  try {
    googleTTS = require('google-tts-api');
  } catch {
    throw new Error('Le module google-tts-api n\'est pas installé.');
  }

  const speech = String(text).slice(0, 200);
  const url = googleTTS.getAudioUrl(speech, {
    lang: 'fr',
    slow: false,
    host: 'https://translate.google.com',
    timeout: 10000
  });

  const { buffer } = await downloadBuffer(url, 20000);
  return { buffer, mime: 'audio/mpeg' };
}

// 👁️ Vision : décrit une image et renvoie le texte
async function analyzeImage(imageUrl, question) {
  const q = question || 'Décris cette image clairement, en français.';

  // On télécharge l'image puis on l'envoie en base64 (plus fiable que l'URL Messenger)
  const img = await downloadBuffer(imageUrl, 30000);
  const b64 = img.buffer.toString('base64');

  const { data } = await withRetry(() =>
    axios.post(
      POLLI_TEXT,
      {
        model: 'openai',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: q },
              { type: 'image_url', image_url: { url: `data:${img.mime};base64,${b64}` } }
            ]
          }
        ],
        max_tokens: 700
      },
      { timeout: 90000, headers: polliHeaders() }
    )
  );

  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('Aucune description reçue.');
  return text;
}
// 🎌 Recherche d'anime : le format exact de l'API n'étant pas connu, la lecture est souple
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

async function animeSearch(query) {
  const { data } = await axios.get(ANIME_URL, { params: { query }, timeout: 25000 });
  if (data?.error) throw new Error(String(data.error));

  let list = findList(data);
  if (!list.length && data?.result && typeof data.result === 'object' && !Array.isArray(data.result)) {
    list = [data.result];
  }

  return list
    .filter(item => item && typeof item === 'object')
    .map(item => {
      const episodes = typeof item.episodes === 'number' || typeof item.episodes === 'string' ? `${item.episodes} ép.` : null;
      const score = pickField(item, ['score', 'rating']);
      const info = [
        pickField(item, ['type']),
        pickField(item, ['year', 'aired', 'release']),
        episodes,
        pickField(item, ['status']),
        score ? `⭐ ${score}` : null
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

// 🎵 Chanson IA : renvoie un fichier audio (lecture souple de la réponse)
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
    timeout: 150000,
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

const media = { generateImage, getMapImage, textToSpeech, analyzeImage, downloadBuffer, animeSearch, aiSong };

// ===================== PINTEREST =====================
const PINTEREST_API = 'https://zetbot-page.onrender.com/api/pinterest';
const PER_PAGE = 10;

// URL d'une image à partir des formats possibles de l'API
function pinUrl(pin) {
  return typeof pin === 'string' ? pin : pin?.image || pin?.url || null;
}

// 📌 Recherche Pinterest
async function searchPins(query) {
  const res = await axios.get(PINTEREST_API, {
    params: { query },
    timeout: 25000
  });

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

// 📱 Catalogue en forme de téléphone (10 images numérotées) → Buffer PNG
async function createCatalogue(pins, query, page) {
  let canvasLib;
  try {
    canvasLib = require('canvas');
  } catch {
    throw new Error('Le module canvas n\'est pas installé.');
  }
  const { createCanvas, loadImage } = canvasLib;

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

  // Pas d'emoji dans le canvas : ils s'affichent en carrés sur le serveur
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

  const loaded = await Promise.all(urls.map(url => loadImage(url).catch(() => null)));

  for (let i = 0; i < PER_PAGE; i++) {
    const row = Math.floor(i / 2);
    const col = i % 2;
    const x = startX + col * (itemW + gapX);
    const y = startY + row * (itemH + gapY);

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

    // Pastille avec le numéro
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
// Envoie un fichier (image, audio...) depuis la mémoire, en l'uploadant chez Meta
// file = { type: 'image' | 'audio' | 'video' | 'file', buffer, mime, filename }
async function sendAttachment(senderId, file, pageAccessToken, extra = {}) {
  try {
    const message = {
      attachment: { type: file.type, payload: { is_reusable: false } }
    };
    if (extra.reply_to) message.reply_to = extra.reply_to;

    const form = new FormData();
    form.append('recipient', JSON.stringify({ id: senderId }));
    form.append('messaging_type', 'RESPONSE');
    form.append('message', JSON.stringify(message));
    form.append(
      'filedata',
      new Blob([file.buffer], { type: file.mime || 'application/octet-stream' }),
      file.filename || 'fichier'
    );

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

// Affiche « en train d'écrire... » chez l'utilisateur
async function sendTyping(senderId, pageAccessToken) {
  try {
    await axios.post(
      'https://graph.facebook.com/v21.0/me/messages',
      { recipient: { id: senderId }, sender_action: 'typing_on' },
      { params: { access_token: pageAccessToken }, timeout: 8000 }
    );
  } catch {
    // Pas grave si l'indicateur échoue
  }
}

// ===================== COMMANDE LUMIN =====================
// ====== Configuration ======
// Moteurs IA : GPT en premier, Nova prend le relais s'il échoue, puis Pollinations
const GPT_URL = 'https://xalman-apis.vercel.app/api/gpt-5-mini';
const NOVA_URL = 'https://xalman-apis.vercel.app/api/nova-ai';
const ANIME_URL = 'https://xalman-apis.vercel.app/api/animesearch';
const SONG_URL = 'https://xalman-apis.vercel.app/api/ai-song';
const SONG_DEFAULT_SECONDS = 30; // durée de la chanson par défaut (5 à 120)
const BOT_NAME = 'Lumin IA';
const CREATOR = 'Célestin Olua';

// ✍️ Ce que l'IA sait sur son créateur. Ajoute ici ses vraies infos (une ligne = une info).
// L'IA n'inventera rien d'autre : si elle ne sait pas, elle le dit.
const CREATOR_BIO = [
  `${CREATOR} 🇨🇩 est le créateur de ${BOT_NAME}.`
  // Exemple : 'Il est né à ..., il aime ...',
].join(' ');

// Admins (identifiants Messenger séparés par des virgules, variable ADMIN_IDS sur Render)
const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map(id => id.trim()).filter(Boolean);

// Historique collé dans le prompt (l'API ne reçoit qu'un seul texte).
// Mets false si l'API retient déjà bien la conversation grâce à conversation_id.
const USE_LOCAL_HISTORY = true;
const MAX_HISTORY_CHARS = 1500;
const MAX_REPLY_CHARS = 1800;

const PIN_TTL_MS = 15 * 60 * 1000;   // le catalogue Pinterest reste actif 15 min
const IMAGE_TTL_MS = 10 * 60 * 1000; // la dernière image envoyée reste utilisable 10 min
const NAME_RETRY_MS = 10 * 60 * 1000;

// ====== États temporaires (en RAM) ======
const pinSessions = new Map(); // senderId -> { query, pins, page, at }
const lastImages = new Map();  // senderId -> { url, at }
const NOT_A_NAME = new Set([
  'salut', 'bonjour', 'bonsoir', 'hello', 'hi', 'yo', 'cc', 'slt', 'hey', 'coucou', 'ok', 'oui', 'non',
  'merci', 'lol', 'mdr', 'stop', 'aide', 'help', 'test', 'quoi', 'pourquoi', 'comment', 'imagine',
  'say', 'pin', 'map', 'song', 'chanson', 'anime', 'reset'
]);
const nameRetry = new Map();   // senderId -> date du dernier échec

const getTime = () => new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Kinshasa' });

function getImageUrl(event) {
  const att = (event?.message?.attachments || []).find(
    a => a.type === 'image' && a.payload?.url && !a.payload?.sticker_id
  );
  return att ? att.payload.url : null;
}

const displayName = user => user.customName || user.firstName || user.name || null;

// ====== Nom de l'utilisateur (profil Messenger) ======
// Cherche le nom de l'utilisateur chez Meta (deux méthodes, la 2e sert de secours)
async function fetchProfileName(senderId, token) {
  // Méthode 1 : profil direct de l'utilisateur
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

  // Méthode 2 : participants de la conversation avec la page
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

// ====== Prompt ======
function buildSystem(user, isAdmin) {
  const name = displayName(user);

  return [
    `Tu es ${BOT_NAME}, une IA Messenger créée par ${CREATOR} 🇨🇩 (ton boss).`,
    `Si on demande qui tu es : "Moi c'est ${BOT_NAME}, créé par ${CREATOR} 😎". Si on demande qui t'a créé : ${CREATOR}.`,
    `Ne parle jamais de la technologie ou de l'entreprise derrière toi. Ne dis jamais "en tant qu'IA".`,
    `Infos sur ton créateur (n'invente rien de plus, dis que tu ne sais pas sinon) : ${CREATOR_BIO}`,
    `Style : pote décontracté, direct, beaucoup d'emojis. Réponses courtes (3 à 6 lignes) sauf si on demande des détails. Réponds dans la langue de l'utilisateur (français par défaut). Pas de titres markdown.`,
    `Déclencheurs, uniquement si la demande l'exige : écris une courte phrase sympa puis le déclencheur seul sur sa ligne :`,
    `IMAGINE_TRIGGER: [description détaillée en anglais de l'image à générer]`,
    `VISION_TRIGGER: [question sur l'image envoyée par l'utilisateur]`,
    `PIN_TRIGGER: [mot-clé de recherche Pinterest]`,
    `MAP_TRIGGER: [nom du lieu]`,
    `AUDIO_TRIGGER: [texte court à dire en message vocal]`,
    `ANIME_TRIGGER: [nom de l'anime à chercher]`,
    `SONG_TRIGGER: [description de la chanson à créer]`,
    name
      ? `Nom de l'utilisateur : ${name}. Appelle-le par son prénom naturellement, et réponds avec ce nom si on te le demande.`
      : `Tu ne connais pas le nom de l'utilisateur ; s'il te le donne, retiens-le.`,
    isAdmin ? `Cet utilisateur est un administrateur de confiance du bot.` : '',
    `Date et heure : ${getTime()} (Kinshasa).`
  ]
    .filter(Boolean)
    .join('\n');
}

function buildHistory(user) {
  if (!USE_LOCAL_HISTORY) return '';

  const lines = [];
  let size = 0;
  for (let i = user.history.length - 1; i >= 0; i--) {
    const h = user.history[i];
    const line = `${h.sender === 'user' ? 'Utilisateur' : 'Assistant'} : ${String(h.text).slice(0, 400)}`;
    if (size + line.length > MAX_HISTORY_CHARS) break;
    lines.unshift(line);
    size += line.length;
  }

  return lines.length ? `\n\nConversation précédente :\n${lines.join('\n')}` : '';
}

// ====== Moteurs IA : si l'un échoue, le suivant prend le relais ======
function extractText(data) {
  if (typeof data === 'string') return data;
  const r = data?.result;
  if (typeof r === 'string') return r;
  return (
    r?.text ||
    data?.choices?.[0]?.message?.content ||
    data?.respond ||
    data?.response ||
    data?.text ||
    data?.message ||
    ''
  );
}

// Pour ajouter un autre moteur (ex. Gemini), ajoute une ligne ici : { name, ask(prompt, conversationId) }
const ENGINES = [
  {
    name: 'gpt-5-mini',
    ask: (prompt, cid) => axios.get(GPT_URL, { params: { prompt, conversation_id: cid }, timeout: 20000 })
  },
  {
    name: 'nova',
    ask: prompt => axios.get(NOVA_URL, { params: { prompt }, timeout: 20000 })
  },
  {
    name: 'pollinations',
    ask: prompt =>
      axios.post(
        POLLI_TEXT,
        { model: 'openai', messages: [{ role: 'user', content: prompt }], max_tokens: 600 },
        { timeout: 25000, headers: polliHeaders() }
      )
  }
];

// Dernier recours : réponse locale, pour que l'utilisateur ne voie jamais d'erreur
function localFallback(question) {
  const low = String(question || '').toLowerCase();
  if (/salut|slt|\bcc\b|\byo\b|hello|bonjour|bonsoir|coucou/.test(low)) {
    return `Salut ! 😎 Moi c'est ${BOT_NAME}, créé par ${CREATOR}. Dis-moi ce que tu veux ! ✨`;
  }
  if (/cr[ée]ateur|qui .*cr[ée]/.test(low)) return `C'est ${CREATOR} qui m'a créé 🇨🇩😎`;
  return `Je t'ai bien reçu 😎 Mon cerveau est un peu chargé, redis-moi ça dans quelques secondes ! 🙏`;
}

async function askAI(senderId, question, user, isAdmin) {
  const prompt =
    `${buildSystem(user, isAdmin)}${buildHistory(user)}\n\n` +
    `Nouveau message de l'utilisateur : ${question}\nRéponds maintenant :`;
  const conversationId = `lumin-${senderId}-${user.epoch || 0}`;

  for (const engine of ENGINES) {
    try {
      const { data } = await engine.ask(prompt, conversationId);
      const text = extractText(data);
      if (data?.status === false || typeof text !== 'string' || !text.trim()) {
        throw new Error('réponse vide');
      }
      return text.trim();
    } catch (error) {
      console.error(`Moteur ${engine.name} en échec :`, error.response?.status || error.message);
    }
  }

  return localFallback(question);
}

// Détecte un déclencheur écrit par l'IA (image, vision, Pinterest, carte, voix)
function parseTrigger(text) {
  const m = text.match(/(IMAGINE|VISION|PIN|MAP|AUDIO|ANIME|SONG)_TRIGGER:\s*(.*)/i);
  if (!m) return null;

  return {
    kind: m[1].toUpperCase(),
    arg: m[2].replace(/^\[|\]$/g, '').trim(),
    intro: text.slice(0, m.index).trim()
  };
}

module.exports = {
  name: 'lumin',
  description: 'Lumin IA : discute, images, voix 🤖',
  author: 'Célestin',

  async execute(senderId, args, pageAccessToken, sendMessage, event) {
    const text = args.join(' ').trim();
    const replyTo = event?.message?.mid ? { mid: event.message.mid } : null;
    const isAdmin = ADMIN_IDS.includes(String(senderId));
    let firstSent = false;

    // Envoie un texte en petites capitales (le premier est un « reply » au message de l'utilisateur)
    const say = async msg => {
      const message = { text: toSmallCaps(msg) };
      if (replyTo && !firstSent) {
        firstSent = true;
        const sent = await sendMessage(senderId, { ...message, reply_to: replyTo }, pageAccessToken);
        if (sent) return sent;
      }
      firstSent = true;
      return sendMessage(senderId, message, pageAccessToken);
    };

    const sendFile = file => sendAttachment(senderId, file, pageAccessToken);

    // Envoie d'abord un message, puis génère et envoie le fichier
    const deliver = async (intro, makeFile, errorText) => {
      if (intro) await say(intro);
      try {
        const file = await makeFile();
        const sent = await sendFile(file);
        if (!sent) await say(errorText);
      } catch (error) {
        console.error('Erreur média :', error.message);
        await say(errorText);
      }
    };

    const imageFile = img => ({ type: 'image', buffer: img.buffer, mime: img.mime, filename: 'lumin.jpg' });

    // ===== Actions =====
    const doImagine = (prompt, intro) =>
      deliver(
        intro || '🎨 Je génère ton image, patiente un instant... ✨',
        async () => imageFile(await media.generateImage(prompt)),
        '❌ Erreur lors de la génération de l\'image. Réessaie dans un moment 🙏'
      );

    const doMap = (location, intro) =>
      deliver(
        intro || `📍 Je prépare la carte de ${location}...`,
        async () => imageFile(await media.getMapImage(location)),
        '❌ Impossible d\'afficher la carte pour le moment 🙏'
      );

    const doSay = (speech, intro) =>
      deliver(
        intro || '🎙️ Je prépare ton message vocal...',
        async () => {
          const audio = await media.textToSpeech(speech);
          return { type: 'audio', buffer: audio.buffer, mime: audio.mime, filename: 'lumin.mp3' };
        },
        '❌ Impossible de générer la voix pour le moment 🙏'
      );

    const doVision = async (imageUrl, question, intro) => {
      await say(intro || '👁️ Analyse de l\'image en cours...');
      try {
        const description = cleanMarkdown(await media.analyzeImage(imageUrl, question));
        store.addHistory(senderId, 'user', `[Image envoyée]${question ? ' ' + question : ''}`);
        store.addHistory(senderId, 'bot', description);
        for (const chunk of splitText(description, MAX_REPLY_CHARS)) await say(chunk);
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

        // Puis l'image du premier résultat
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

    const doSong = (description, seconds, intro) =>
      deliver(
        intro || `🎵 Je compose ta chanson (${seconds} s), ça peut prendre une minute... ⏳`,
        async () => {
          const song = await media.aiSong(description, seconds);
          return { type: 'audio', buffer: song.buffer, mime: song.mime, filename: 'lumin-chanson.mp3' };
        },
        '❌ Impossible de créer la chanson pour le moment 🙏'
      );

    const doPin = async (query, intro) => {
      await say(intro || `📱 Recherche Pinterest : ${query}...`);
      try {
        const pins = await pinterest.searchPins(query);
        if (!pins.length) return say('❌ Aucun résultat trouvé sur Pinterest.');

        pinSessions.set(senderId, { query, pins, page: 1, at: Date.now() });
        const buffer = await pinterest.createCatalogue(pins.slice(0, pinterest.PER_PAGE), query, 1);
        const sent = await sendFile({ type: 'image', buffer, mime: 'image/png', filename: 'pinterest.png' });
        if (!sent) return say('❌ Impossible d\'envoyer le catalogue 🙏');

        const count = Math.min(pinterest.PER_PAGE, pins.length);
        await say(`📲 Catalogue : ${query}\nRéponds avec un numéro (1-${count}) pour l'image en HD, ou "page 2" 👇`);
      } catch (error) {
        console.error('Erreur Pinterest :', error.message);
        await say('❌ Pinterest est momentanément indisponible 🙏');
      }
    };

    // Choix d'un numéro ou changement de page dans un catalogue Pinterest actif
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
    const incomingImage = getImageUrl(event);
    if (incomingImage) {
      lastImages.set(senderId, { url: incomingImage, at: Date.now() });
      return doVision(incomingImage, text);
    }
    const recentImage = () => {
      const entry = lastImages.get(senderId);
      return entry && Date.now() - entry.at < IMAGE_TTL_MS ? entry.url : null;
    };

    if (!text) {
      await say('👋 Salut ! Écris-moi ce que tu veux, ou demande-moi une image, une carte, un vocal ou une recherche Pinterest 😊');
      return;
    }

    if (await handlePinSession()) return;

    // Réinitialiser la mémoire
    if (['reset', 'clear', 'effacer'].includes(text.toLowerCase())) {
      store.clearHistory(senderId);
      pinSessions.delete(senderId);
      lastImages.delete(senderId);
      await say('🧹 Mémoire effacée ! On repart de zéro ✨');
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
      // "song 45 une chanson triste" : le nombre est la durée en secondes
      const m = restText.match(/^(\d{1,3})\s*s?\s+(.+)$/i);
      const seconds = m ? Math.min(120, Math.max(5, parseInt(m[1], 10))) : SONG_DEFAULT_SECONDS;
      return doSong(m ? m[2] : restText, seconds);
    }
    if (['vision', 'voir', 'describe'].includes(word) && recentImage()) {
      return doVision(recentImage(), restText);
    }

    // ===== Conversation avec l'IA =====
    try {
      const user = await ensureProfile(senderId, pageAccessToken);

      // "Je m'appelle ..." : l'utilisateur donne lui-même son nom
      const nameMatch = text.match(/^(?:je m['’]appelle|je me nomme|mon nom est|appelle[- ]moi)\s+(.{1,40})$/i);
      if (nameMatch) {
        user.customName = nameMatch[1].replace(/[.!?]+$/, '').trim();
        store.save();
      }

      // Le bot vient de demander le nom : une réponse courte est prise comme le prénom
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

      const answer = cleanMarkdown(await askAI(senderId, text, user, isAdmin));
      const trigger = parseTrigger(answer);

      if (trigger && trigger.arg) {
        const intro = cleanMarkdown(trigger.intro);
        store.addHistory(senderId, 'user', text);
        store.addHistory(senderId, 'bot', intro || `(${trigger.kind.toLowerCase()} : ${trigger.arg})`);

        switch (trigger.kind) {
          case 'IMAGINE': return doImagine(trigger.arg, intro);
          case 'MAP': return doMap(trigger.arg, intro);
          case 'AUDIO': return doSay(trigger.arg, intro);
          case 'PIN': return doPin(trigger.arg, intro);
          case 'ANIME': return doAnime(trigger.arg, intro);
          case 'SONG': return doSong(trigger.arg, SONG_DEFAULT_SECONDS, intro);
          case 'VISION': {
            const img = recentImage();
            if (!img) return say('⚠️ Envoie-moi d\'abord une image, puis redemande-moi 📸');
            return doVision(img, trigger.arg, intro);
          }
        }
      }

      // Réponse normale (si un déclencheur vide traîne, on garde seulement le texte avant)
      const finalText = trigger ? trigger.intro || '😊' : answer;
      store.addHistory(senderId, 'user', text);
      store.addHistory(senderId, 'bot', finalText);

      for (const chunk of splitText(finalText, MAX_REPLY_CHARS)) await say(chunk);

      // Nom toujours inconnu (Meta ne l'a pas donné) : on le demande une seule fois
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
