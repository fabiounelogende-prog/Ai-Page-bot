const axios = require('axios');

async function sendMessage(senderId, message, pageAccessToken) {
  if (!message || (!message.text && !message.attachment)) {
    console.error('Error: Message must provide valid text or attachment.');
    return null;
  }

  const payload = {
    recipient: { id: senderId },
    messaging_type: 'RESPONSE',
    message: {}
  };

  if (message.text) {
    payload.message.text = message.text;
  }

  if (message.attachment) {
    payload.message.attachment = message.attachment;
  }

  try {
    const { data } = await axios.post(
      'https://graph.facebook.com/v21.0/me/messages',
      payload,
      {
        params: { access_token: pageAccessToken },
        timeout: 20000
      }
    );
    console.log('Message sent successfully:', data);
    return data;
  } catch (error) {
    console.error(
      'Error sending message:',
      error.response?.data?.error || error.message
    );
    return null;
  }
}

module.exports = { sendMessage };
