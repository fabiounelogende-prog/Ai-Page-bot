const { sendMessage } = require('./sendMessage');

async function handlePostback(event, pageAccessToken) {
  const senderId = event.sender.id;
  const payload = event.postback?.payload;

  if (!payload) return;

  await sendMessage(
    senderId,
    { text: `You sent a postback with payload: ${payload}` },
    pageAccessToken
  );
}

module.exports = { handlePostback };
