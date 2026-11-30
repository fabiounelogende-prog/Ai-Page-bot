const axios = require('axios');

// ====== Configuration ======
const API_URL = 'https://xalman-apis.vercel.app/api/nova-ai';
const CREATOR = 'Célestin Olua';
const BOT_NAME = 'Lumin IA';
const MAX_MESSAGE_LENGTH = 2000;   // limite d'un message Messenger
const MAX_HISTORY_TURNS = 10;      // nombre d'échanges gardés en mémoire par utilisateur
const MAX_HISTORY_CHARS = 2500;    // taille max de l'historique envoyé (l'URL doit rester courte)
const MEMORY_TTL_MS = 24 * 60 * 60 * 1000; // la mémoire est oubliée après 24 h d'inactivité
const MAX_USERS_IN_MEMORY = 500;

function buildSystemPrompt(user) {
  const who = user?.fullName
    ? `L'utilisateur qui te parle s'appelle ${user.fullName}. Appelle-le par son prénom (${user.firstName}) de façon naturelle, et si on te demande son nom, réponds avec ce nom. `
    : '';

  return (
    `Tu t'appelles ${BOT_NAME}. Si on te demande ton nom ou qui tu es, réponds que tu es ${BOT_NAME}. ` +
    `Ton créateur est ${CREATOR} : si on te demande qui t'a créé, réponds toujours que c'est ${CREATOR}. ` +
    who +
    `Réponds dans la langue de l'utilisateur, de façon claire et sympa, avec beaucoup d'emojis dans tes phrases. ` +
    `Tiens compte de la conversation précédente.`
  );
}

// ====== Noms des utilisateurs (profil Messenger, mis en cache) ======
const nameCache = new Map(); // senderId -> { firstName, fullName, at }
const NAME_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NAME_RETRY_MS = 10 * 60 * 1000; // en cas d'échec, on réessaie après 10 min

async function getUserName(senderId, pageAccessToken) {
  const cached = nameCache.get(senderId);
  if (cached) {
    const ttl = cached.fullName ? NAME_TTL_MS : NAME_RETRY_MS;
    if (Date.now() - cached.at < ttl) return cached;
  }

  if (nameCache.size > 1000) nameCache.clear();

  try {
    const { data } = await axios.get(`https://graph.facebook.com/v21.0/${senderId}`, {
      params: { fields: 'first_name,last_name', access_token: pageAccessToken },
      timeout: 8000
    });
    const firstName = data.first_name || '';
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ');
    const entry = { firstName, fullName, at: Date.now() };
    nameCache.set(senderId, entry);
    return entry;
  } catch (error) {
    console.error(
      'Nom utilisateur indisponible :',
      error.response?.data?.error?.message || error.message
    );
    const entry = { firstName: '', fullName: '', at: Date.now() };
    nameCache.set(senderId, entry);
    return entry;
  }
}

// ====== Mémoire (en RAM : perdue si Render redémarre) ======
const memory = new Map(); // senderId -> { turns: [{ user, bot }], updatedAt }

function getMemory(senderId) {
  const entry = memory.get(senderId);
  if (!entry) return [];
  if (Date.now() - entry.updatedAt > MEMORY_TTL_MS) {
    memory.delete(senderId);
    return [];
  }
  return entry.turns;
}

function saveTurn(senderId, user, bot) {
  const turns = getMemory(senderId);
  turns.push({ user, bot });
  while (turns.length > MAX_HISTORY_TURNS) turns.shift();

  memory.set(senderId, { turns, updatedAt: Date.now() });

  // Évite que la mémoire grossisse sans fin
  if (memory.size > MAX_USERS_IN_MEMORY) {
    const oldest = [...memory.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
    if (oldest) memory.delete(oldest[0]);
  }
}

function buildPrompt(senderId, question, user) {
  const turns = getMemory(senderId);

  // On garde les échanges les plus récents qui rentrent dans la limite
  const lines = [];
  let size = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const block = `Utilisateur : ${turns[i].user}\nAssistant : ${turns[i].bot}`;
    if (size + block.length > MAX_HISTORY_CHARS) break;
    lines.unshift(block);
    size += block.length;
  }

  const history = lines.length ? `\n\nConversation précédente :\n${lines.join('\n')}` : '';
  return `${buildSystemPrompt(user)}${history}\n\nNouveau message de l'utilisateur : ${question}\nAssistant :`;
}

// ====== Police petites capitales ======
const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

function toSmallCaps(text) {
  // NFD sépare les accents (é = e + accent) pour les garder après la conversion
  return text
    .normalize('NFD')
    .replace(/[a-zA-Z]/g, ch => SMALL_CAPS[ch.toLowerCase()] || ch);
}

function splitMessageIntoChunks(message, chunkSize) {
  const chunks = [];
  for (let i = 0; i < message.length; i += chunkSize) {
    chunks.push(message.slice(i, i + chunkSize));
  }
  return chunks;
}

module.exports = {
  name: 'claude3',
  description: 'Pose une question à l\'IA 🤖',
  author: 'Célestin',
  async execute(senderId, args, pageAccessToken, sendMessage, event) {
    const question = args.join(' ').trim();
    const replyTo = event?.message?.mid ? { mid: event.message.mid } : null;

    // Envoie un texte en « reply » au message de l'utilisateur (sans reply si Meta refuse)
    const reply = async (text, withReply = true) => {
      const message = { text: toSmallCaps(text) };
      if (withReply && replyTo) {
        const sent = await sendMessage(senderId, { ...message, reply_to: replyTo }, pageAccessToken);
        if (sent) return sent;
      }
      return sendMessage(senderId, message, pageAccessToken);
    };

    if (!question) {
      await reply('👋 Pose ta question après la commande. Exemple : claude3 salut ! 😊');
      return;
    }

    // Réinitialiser la mémoire
    if (['reset', 'clear', 'effacer'].includes(question.toLowerCase())) {
      memory.delete(senderId);
      await reply('🧹 Mémoire effacée ! On repart de zéro ✨');
      return;
    }

    try {
      const user = await getUserName(senderId, pageAccessToken);
      const prompt = buildPrompt(senderId, question, user);
      const response = await axios.get(API_URL, {
        params: { prompt },
        timeout: 30000
      });

      const text = response.data?.result?.text;

      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('Réponse inattendue de l\'API');
      }

      const answer = text.trim();
      saveTurn(senderId, question, answer);

      // Le premier morceau est envoyé en reply, les suivants à la suite et dans l'ordre
      const chunks = splitMessageIntoChunks(answer, MAX_MESSAGE_LENGTH);
      for (let i = 0; i < chunks.length; i++) {
        await reply(chunks[i], i === 0);
      }
    } catch (error) {
      console.error('Erreur API Nova AI :', error.message);
      await reply('😅 Oups, une erreur est survenue. Réessaie dans un instant ! 🙏');
    }
  }
};
