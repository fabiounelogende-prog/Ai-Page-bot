const fs = require('fs');
const path = require('path');
const request = require('request');
const { sendMessage } = require('./sendMessage');

const commands = new Map();

const commandFiles = fs.readdirSync(
path.join(__dirname, '../commands')
).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
const command = require("../commands/${file}");
if (command.name) {
commands.set(command.name.toLowerCase(), command);
}
}

// Configuration des commandes Messenger
async function setupCommands(pageAccessToken) {
const commandsData = {
commands: [
{
locale: 'default',
commands: Array.from(commands.values()).map(command => ({
name: command.name,
description: "${command.description || ''} (by ${command.author || 'Bot'})"
}))
}
]
};

return new Promise((resolve, reject) => {
request({
uri: 'https://graph.facebook.com/v21.0/me/messenger_profile',
qs: {
access_token: pageAccessToken
},
method: 'POST',
json: commandsData
}, (error, response, body) => {

  if (error) {
    console.error('Erreur réseau :', error.message);
    return reject(error);
  }

  if (response.statusCode === 200 && !body?.error) {
    console.log('Commandes configurées avec succès !');
    return resolve(body);
  }

  console.error('Erreur Meta complète :', JSON.stringify({
    statusCode: response?.statusCode,
    error: body?.error || null,
    response: body
  }, null, 2));

  reject(body?.error || new Error('Échec de configuration des commandes'));
});

});
}

// Gestion des messages reçus
async function handleMessage(event, pageAccessToken) {
const senderId = event.sender.id;

const messageText = (
event.message?.text || ''
).trim().toLowerCase();

if (!messageText) return;

const args = messageText.split(/\s+/);
const commandName = args.shift();

if (commands.has(commandName)) {
const command = commands.get(commandName);

try {
  await command.execute(
    senderId,
    args,
    pageAccessToken,
    sendMessage
  );
} catch (error) {
  console.error(`Erreur commande ${commandName} :`, error);

  await sendMessage(
    senderId,
    { text: 'Une erreur est survenue lors de cette commande.' },
    pageAccessToken
  );
}

}
}

module.exports = {
handleMessage,
setupCommands
};
