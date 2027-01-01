const { handleMessage } = require('./handleMessage');

// Boutons qui doivent simplement afficher le menu
const MENU_PAYLOADS = ['GET_STARTED', 'GET_STARTED_PAYLOAD', 'MENU', 'HELP'];

async function handlePostback(event, pageAccessToken) {
  const payload = String(event.postback?.payload || '').trim();
  if (!payload) return;

  // Le bouton est traité comme un message écrit par la personne
  const text = MENU_PAYLOADS.includes(payload.toUpperCase())
    ? 'menu'
    : String(event.postback.title || payload).trim();

  await handleMessage({ sender: event.sender, message: { text } }, pageAccessToken);
}

module.exports = { handlePostback };
