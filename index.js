const express = require('express');

const { handleMessage, setupCommands } = require('./handles/handleMessage');
const { handlePostback } = require('./handles/handlePostback');

const app = express();
app.use(express.json());

// Variables d'environnement Render
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'pagebot';

if (!PAGE_ACCESS_TOKEN) {
  throw new Error('PAGE_ACCESS_TOKEN manquant dans les variables Render');
}
if (!process.env.VERIFY_TOKEN) {
  console.warn('VERIFY_TOKEN absent : valeur par défaut utilisée. Définis-le dans Render.');
}

// Route de santé (utile pour Render / pings)
app.get('/', (req, res) => res.status(200).send('Bot en ligne'));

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
app.post('/webhook', (req, res) => {
  const body = req.body;

  if (body.object !== 'page') {
    return res.sendStatus(404);
  }

  // On répond tout de suite à Meta pour éviter les renvois d'événements
  res.status(200).send('EVENT_RECEIVED');

  for (const entry of body.entry || []) {
    for (const event of entry.messaging || []) {
      let job = null;

      if (event.message) {
        job = handleMessage(event, PAGE_ACCESS_TOKEN);
      } else if (event.postback) {
        job = handlePostback(event, PAGE_ACCESS_TOKEN);
      }

      if (job) {
        job.catch(error => console.error('Erreur événement :', error));
      }
    }
  }
});

// Configuration des commandes au démarrage
setupCommands(PAGE_ACCESS_TOKEN)
  .then(() => console.log('Commandes Messenger configurées.'))
  .catch(error => console.error('Erreur configuration commandes :', error));

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
