const express = require('express');
const bodyParser = require('body-parser');

const {
  handleMessage,
  setupCommands
} = require('./handles/handleMessage');

const {
  handlePostback
} = require('./handles/handlePostback');

const app = express();

app.use(bodyParser.json());

// Variables d'environnement Render
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'pagebot';
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;

// Vérification du token
if (!PAGE_ACCESS_TOKEN) {
  throw new Error('PAGE_ACCESS_TOKEN manquant dans les variables Render');
}

// Vérification du webhook Meta
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('WEBHOOK_VERIFIED');
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

// Réception des événements Messenger
app.post('/webhook', async (req, res) => {
  const body = req.body;

  if (body.object !== 'page') {
    return res.sendStatus(404);
  }

  try {
    for (const entry of body.entry || []) {
      for (const event of entry.messaging || []) {

        if (event.message) {
          await handleMessage(event, PAGE_ACCESS_TOKEN);

        } else if (event.postback) {
          await handlePostback(event, PAGE_ACCESS_TOKEN);
        }
      }
    }

    console.log('Webhook reçu :', body.entry?.length || 0, 'entrée(s)');

    return res.status(200).send('EVENT_RECEIVED');

  } catch (error) {
    console.error('Erreur webhook :', error);
    return res.sendStatus(500);
  }
});

// Configuration des commandes au démarrage
setupCommands(PAGE_ACCESS_TOKEN)
  .then(() => {
    console.log('Commandes Messenger configurées.');
  })
  .catch(error => {
    console.error('Erreur configuration commandes :', error);
  });

// Démarrage du serveur
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
