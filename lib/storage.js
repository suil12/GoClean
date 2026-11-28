const fs = require('fs');
const path = require('path');

function getLocalDataDirectory() {
  return process.env.LOCAL_DATA_DIR || path.join(__dirname, '..', '.netlify-local-data');
}

// Last-resort fallback only (read-only file systems). Never used as a cache in front
// of Netlify Blobs, otherwise warm function instances would serve stale bookings.
const memoryStore = {};
let lambdaEvent = null;

/**
 * Netlify functions written with `exports.handler` run in Lambda compatibility
 * mode: @netlify/blobs needs the incoming event to find its credentials.
 * Call this at the start of every handler.
 */
function connectStorage(event) {
  lambdaEvent = event && event.blobs ? event : null;
}

function canUseBlobs() {
  return Boolean(lambdaEvent || process.env.NETLIFY_BLOBS_CONTEXT || process.env.NETLIFY_BLOBS_TOKEN);
}

async function getBlobStore() {
  if (!canUseBlobs()) {
    return null;
  }

  try {
    const module = await import('@netlify/blobs');
    if (lambdaEvent && typeof module.connectLambda === 'function') {
      module.connectLambda(lambdaEvent);
    }
    return module.getStore('goclean-lux');
  } catch (error) {
    console.error('Could not initialize Netlify Blobs store:', error);
    return null;
  }
}

function localPath(key) {
  return path.join(getLocalDataDirectory(), `${key}.json`);
}

async function readJson(key, fallback) {
  const store = await getBlobStore();
  if (store) {
    try {
      // Prefer a strongly consistent read so a slot booked a second ago is seen as taken.
      let value;
      try {
        value = await store.get(key, { type: 'json', consistency: 'strong' });
      } catch (consistencyError) {
        if (consistencyError?.name !== 'BlobsConsistencyError') throw consistencyError;
        value = await store.get(key, { type: 'json' });
      }
      return value === null || value === undefined ? fallback : value;
    } catch (error) {
      console.error(`Could not read ${key} from Netlify Blobs:`, error);
      return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : fallback;
    }
  }

  try {
    const filePath = localPath(key);
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8') || 'null') ?? fallback;
    }
  } catch (error) {
    console.error(`Could not read local ${key}:`, error);
  }
  return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : fallback;
}

async function writeJson(key, value) {
  memoryStore[key] = value;

  const store = await getBlobStore();
  if (store) {
    await store.setJSON(key, value);
    return;
  }

  try {
    fs.mkdirSync(getLocalDataDirectory(), { recursive: true });
    fs.writeFileSync(localPath(key), JSON.stringify(value, null, 2), 'utf8');
  } catch (error) {
    if (/EROFS|EACCES|EPERM|read-only/i.test(String(error?.message || error))) {
      console.warn(`Using in-memory fallback for ${key} because the local filesystem is read-only.`);
      return;
    }
    throw error;
  }
}

module.exports = {
  connectStorage,
  readJson,
  writeJson,
};
