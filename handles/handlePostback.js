const { sendMessage } = require('./sendMessage');
const lumin = require('../commands/claude3');

// Boutons qui doivent simplement afficher le menu
const MENU_PAYLOADS = ['GET_STARTED', 'GET_STARTED_PAYLOAD', 'MENU', 'HELP'];

async function handlePostback(event, pageAccessToken) {
  const senderId = event.sender.id;
  const payload = String(event.postback?.payload || '').trim();

  if (!payload) return;

  // Les autres boutons sont traités comme un message écrit à Lumin
  const text = MENU_PAYLOADS.includes(payload.toUpperCase())
    ? 'menu'
    : String(event.postback.title || payload).trim();

  await lumin.execute(senderId, text.split(/\s+/), pageAccessToken, sendMessage, event);
}

module.exports = { handlePostback };
