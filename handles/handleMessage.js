const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { sendMessage } = require('./sendMessage');

const commands = new Map();

// Commandes autorisées. Mets [] pour autoriser toutes les commandes.
const ALLOWED_COMMANDS = ['lumin', 'help'];

// Mets 'claude3' pour que TOUS les messages (même sans écrire claude3) soient envoyés à l'IA.
// Laisse null pour garder le fonctionnement normal (il faut écrire claude3 avant la question).
const AUTO_REPLY_COMMAND = 'lumin';

const commandsDir = path.join(__dirname, '..', 'commands');

if (!fs.existsSync(commandsDir)) {
  throw new Error('Le dossier commands est introuvable !');
}

const commandFiles = fs
  .readdirSync(commandsDir)
  .filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
  try {
    const command = require(path.join(commandsDir, file));

    if (command.name && typeof command.execute === 'function') {
      const name = command.name.toLowerCase();
      if (ALLOWED_COMMANDS.length === 0 || ALLOWED_COMMANDS.includes(name)) {
        commands.set(name, command);
      }
    } else {
      console.warn(`Commande ${file} ignorée : "name" ou "execute" manquant.`);
    }
  } catch (error) {
    console.error(`Commande ${file} ignorée :`, error.message);
  }
}

console.log(`${commands.size} commande(s) chargée(s).`);

// Configuration des commandes Messenger
async function setupCommands(pageAccessToken) {
  const commandsData = {
    commands: [
      {
        locale: 'default',
        commands: Array.from(commands.values()).map(command => ({
          name: command.name,
          // Meta limite la longueur des descriptions (environ 32 caractères)
          description: String(command.description || command.name).slice(0, 32)
        }))
      }
    ]
  };

  try {
    const { data } = await axios.post(
      'https://graph.facebook.com/v21.0/me/messenger_profile',
      commandsData,
      {
        params: { access_token: pageAccessToken },
        timeout: 20000
      }
    );
    console.log('Commandes configurées avec succès !');
    return data;
  } catch (error) {
    console.error(
      'Erreur Meta complète :',
      JSON.stringify(
        {
          statusCode: error.response?.status,
          error: error.response?.data?.error || null,
          message: error.message
        },
        null,
        2
      )
    );
    throw error;
  }
}

// Gestion des messages reçus
async function handleMessage(event, pageAccessToken) {
  // Ignorer les échos (messages envoyés par la page elle-même)
  if (event.message?.is_echo) return;

  const senderId = event.sender.id;
  const rawText = (event.message?.text || '').trim();

  // Une vraie image (pas un autocollant) sans texte est aussi acceptée
  const hasImage = (event.message?.attachments || []).some(
    a => a.type === 'image' && !a.payload?.sticker_id
  );

  if (!rawText && !hasImage) return;

  // Seul le nom de la commande est mis en minuscules, pas les arguments
  const parts = rawText.split(/\s+/);
  const commandName = parts.shift().toLowerCase();
  let args = parts;

  let command = commands.get(commandName);

  // Mode réponse automatique : tout message va à la commande par défaut
  if (!command && AUTO_REPLY_COMMAND) {
    command = commands.get(AUTO_REPLY_COMMAND);
    args = rawText.split(/\s+/);
  }

  if (!command) return;

  try {
    await command.execute(senderId, args, pageAccessToken, sendMessage, event);
  } catch (error) {
    console.error(`Erreur commande ${commandName} :`, error);

    await sendMessage(
      senderId,
      { text: 'Une erreur est survenue lors de cette commande.' },
      pageAccessToken
    );
  }
}

module.exports = {
  handleMessage,
  setupCommands
};
