const { connectStorage } = require('../../lib/storage');
const { handler } = require('../../lib/booking-handler');

exports.handler = async (event) => {
  connectStorage(event);
  return handler(event);
};
