const { connectStorage } = require('../../lib/storage');
const { handler: subscriptionHandler } = require('../../lib/subscription-handler');

exports.handler = async (event) => {
  connectStorage(event);
  return subscriptionHandler(event);
};
