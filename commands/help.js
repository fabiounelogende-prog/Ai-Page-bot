const fs = require('fs');
const path = require('path');

const CREATOR = 'Célestin';
const MAX_MESSAGE_LENGTH = 1900; // marge sous la limite de 2000 caractères de Messenger

// Identifiants Messenger des admins, séparés par des virgules (variable ADMIN_IDS sur Render)
const ADMIN_IDS = (process.env.ADMIN_IDS || '')
  .split(',')
  .map(id => id.trim())
  .filter(Boolean);

// ====== Police petites capitales ======
const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

function toSmallCaps(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[a-zA-Z]/g, ch => SMALL_CAPS[ch.toLowerCase()] || ch);
}

// Lit les commandes du dossier (les fichiers cassés sont ignorés)
function loadCommands() {
  const commandsDir = __dirname;
  const list = [];

  for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
    try {
      const command = require(path.join(commandsDir, file));
      if (command.name) list.push(command);
    } catch (error) {
      console.error(`help : ${file} ignoré :`, error.message);
    }
  }

  return list.sort((a, b) => a.name.localeCompare(b.name));
}

// Regroupe des blocs de texte en messages de taille raisonnable
function groupBlocks(blocks, maxLength) {
  const messages = [];
  let current = '';

  for (const block of blocks) {
    if (current && (current + '\n\n' + block).length > maxLength) {
      messages.push(current);
      current = block;
    } else {
      current = current ? `${current}\n\n${block}` : block;
    }
  }

  if (current) messages.push(current);
  return messages;
}

module.exports = {
  name: 'help',
  description: 'Affiche la liste des commandes 📚',
  author: 'Célestin',
  async execute(senderId, args, pageAccessToken, sendMessage, event) {
    const replyTo = event?.message?.mid ? { mid: event.message.mid } : null;

    // Envoi en « reply » (sans reply si Meta le refuse)
    const send = async (text, withReply = true) => {
      if (withReply && replyTo) {
        const sent = await sendMessage(senderId, { text, reply_to: replyTo }, pageAccessToken);
        if (sent) return sent;
      }
      return sendMessage(senderId, { text }, pageAccessToken);
    };

    // help id : affiche ton identifiant Messenger (à mettre dans ADMIN_IDS sur Render)
    if ((args[0] || '').toLowerCase() === 'id') {
      await send(`🆔 ${toSmallCaps('Ton identifiant')} : ${senderId}`);
      return;
    }

    // Réservé aux admins
    if (!ADMIN_IDS.includes(String(senderId))) {
      await send(`🔒 ${toSmallCaps('Cette commande est réservée à l\'admin.')}`);
      return;
    }

    const commands = loadCommands();
    const wanted = (args[0] || '').toLowerCase();

    // help <commande> : détail d'une seule commande
    if (wanted) {
      const command = commands.find(c => c.name.toLowerCase() === wanted);

      if (!command) {
        await send(`❌ ${toSmallCaps('Commande introuvable.')}\n💡 ${toSmallCaps('Tape help pour voir la liste.')}`);
        return;
      }

      const detail =
        `╭─━━━━━━━━━━━━━━━━⭓\n` +
        `│ 🔹 ${command.name}\n` +
        `│ 📝 ${toSmallCaps(command.description || 'Aucune description')}\n` +
        `│ ✍️ ${toSmallCaps(command.author || 'Bot')}\n` +
        `╰─━━━━━━━━━━━━━━━━⭓`;

      await send(detail);
      return;
    }

    // Liste complète
    const header =
      `╭─━━━━━━━━━━━━━━━━⭓\n` +
      `│ 🤖 ${toSmallCaps('Lumin IA • Menu des commandes')}\n` +
      `│ 👑 ${toSmallCaps('Créateur')} : ${CREATOR}\n` +
      `│ 📦 ${toSmallCaps('Total')} : ${commands.length}\n` +
      `╰─━━━━━━━━━━━━━━━━⭓`;

    const blocks = commands.map((command, index) =>
      `╭─❍ ${index + 1}. ${command.name} ✨\n` +
      `│ 📝 ${toSmallCaps(command.description || 'Aucune description')}\n` +
      `│ ✍️ ${toSmallCaps(command.author || 'Bot')}\n` +
      `╰─━━━━━━━━⭓`
    );

    const footer =
      `💡 ${toSmallCaps('Tape help suivi du nom d\'une commande pour avoir le détail.')}\n` +
      `🚀 ${toSmallCaps('Propulsé par')} ${CREATOR}`;

    const messages = groupBlocks([header, ...blocks, footer], MAX_MESSAGE_LENGTH);

    for (let i = 0; i < messages.length; i++) {
      await send(messages[i], i === 0);
    }
  }
};
