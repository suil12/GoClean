const { RESULTS } = require('../../public/js/catalog');

exports.handler = async (event) => {
  if (event && event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: '',
    };
  }

  if (event && event.httpMethod && event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ message: 'Method not allowed.' }),
    };
  }

  const pairs = RESULTS.map((entry, index) => ({
    order: entry.order ?? index + 1,
    before: entry.before,
    after: entry.after,
    packageId: entry.packageId ?? null,
  }));

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
    body: JSON.stringify({ pairs }),
  };
};
