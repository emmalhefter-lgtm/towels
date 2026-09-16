'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createZip } = require('./lib/zip');

const PORT = Number(process.env.PORT) || 4870;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const DB_FILE = path.join(DATA_DIR, 'claims.json');
const CERT_FILE = path.join(DATA_DIR, 'cert.pem');
const KEY_FILE = path.join(DATA_DIR, 'key.pem');
const MAX_UPLOAD = 25 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

/* ---------------------------------------------------------------- storage */

let db = { claims: [] };
let writeQueue = Promise.resolve();

function loadDb() {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
    return;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (parsed && Array.isArray(parsed.claims)) db = parsed;
  } catch (err) {
    const backup = `${DB_FILE}.corrupt-${Date.now()}`;
    fs.copyFileSync(DB_FILE, backup);
    console.error(`claims.json was unreadable, backed up to ${backup}`);
  }
}

// Serialized atomic writes: a phone upload and a desktop edit can land together.
function saveDb() {
  writeQueue = writeQueue.then(async () => {
    const tmp = `${DB_FILE}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(db, null, 2));
    await fsp.rename(tmp, DB_FILE);
  }).catch((err) => console.error('failed to persist claims:', err));
  return writeQueue;
}

const newId = () => crypto.randomBytes(9).toString('base64url');

/* ------------------------------------------------------------------ utils */

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, JSON.stringify(payload), { 'Content-Type': MIME['.json'] });
}

function readBody(req, limit = MAX_UPLOAD) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req, 2 * 1024 * 1024);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid JSON body'), { status: 400 });
  }
}

const slug = (value, fallback = 'claim') =>
  String(value || '').trim().replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

/* ------------------------------------------------------------ claim model */

const CLAIM_FIELDS = [
  'orderId', 'rmaId', 'asin', 'itemTitle', 'quantity', 'orderDate',
  'buyerReason', 'buyerComment', 'inspection', 'inspectionNotes',
  'safetReason', 'narrative', 'status', 'labelCost', 'orderValue',
  'trackingId', 'filedAt', 'outcome', 'outcomeNotes', 'notes'
];

function blankClaim() {
  const now = new Date().toISOString();
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    orderId: '',
    rmaId: '',
    asin: '',
    itemTitle: '',
    quantity: 1,
    orderDate: '',
    buyerReason: '',
    buyerComment: '',
    inspection: 'as_sold',
    inspectionNotes: '',
    safetReason: '',
    narrative: '',
    status: 'draft',
    labelCost: '',
    orderValue: '',
    trackingId: '',
    filedAt: '',
    outcome: '',
    outcomeNotes: '',
    notes: '',
    photos: []
  };
}

function applyFields(claim, patch) {
  for (const key of CLAIM_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) claim[key] = patch[key];
  }
  claim.updatedAt = new Date().toISOString();
  return claim;
}

const findClaim = (id) => db.claims.find((c) => c.id === id);

async function deletePhotoFile(photo) {
  if (!photo || !photo.file) return;
  await fsp.unlink(path.join(PHOTO_DIR, photo.file)).catch(() => {});
}

/* -------------------------------------------------------------- api routes */

async function handleApi(req, res, url) {
  const segments = url.pathname.split('/').filter(Boolean); // ['api', 'claims', ...]
  const [, resource, claimId, sub, subId] = segments;

  if (resource !== 'claims') return sendJson(res, 404, { error: 'unknown endpoint' });

  // /api/claims
  if (!claimId) {
    if (req.method === 'GET') {
      return sendJson(res, 200, { claims: db.claims });
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      const claim = applyFields(blankClaim(), body);
      db.claims.unshift(claim);
      await saveDb();
      return sendJson(res, 201, { claim });
    }
    return sendJson(res, 405, { error: 'method not allowed' });
  }

  const claim = findClaim(claimId);
  if (!claim) return sendJson(res, 404, { error: 'claim not found' });

  // /api/claims/:id
  if (!sub) {
    if (req.method === 'GET') return sendJson(res, 200, { claim });
    if (req.method === 'PATCH' || req.method === 'PUT') {
      applyFields(claim, await readJson(req));
      await saveDb();
      return sendJson(res, 200, { claim });
    }
    if (req.method === 'DELETE') {
      await Promise.all(claim.photos.map(deletePhotoFile));
      db.claims = db.claims.filter((c) => c.id !== claimId);
      await saveDb();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 405, { error: 'method not allowed' });
  }

  // /api/claims/:id/photos
  if (sub === 'photos') {
    if (req.method === 'POST' && !subId) {
      const kind = String(url.searchParams.get('kind') || 'extra');
      const type = req.headers['content-type'] || 'image/jpeg';
      if (!type.startsWith('image/')) return sendJson(res, 415, { error: 'images only' });

      const data = await readBody(req);
      if (!data.length) return sendJson(res, 400, { error: 'empty upload' });

      const ext = type.includes('png') ? '.png' : '.jpg';
      const photo = {
        id: newId(),
        kind,
        file: `${claimId}-${newId()}${ext}`,
        contentType: type.includes('png') ? 'image/png' : 'image/jpeg',
        bytes: data.length,
        capturedAt: new Date().toISOString()
      };
      await fsp.writeFile(path.join(PHOTO_DIR, photo.file), data);
      claim.photos.push(photo);
      claim.updatedAt = photo.capturedAt;
      await saveDb();
      return sendJson(res, 201, { photo, claim });
    }

    if (!subId) return sendJson(res, 405, { error: 'method not allowed' });

    const photo = claim.photos.find((p) => p.id === subId);
    if (!photo) return sendJson(res, 404, { error: 'photo not found' });

    if (req.method === 'GET') {
      const filePath = path.join(PHOTO_DIR, photo.file);
      if (!fs.existsSync(filePath)) return sendJson(res, 410, { error: 'file missing on disk' });
      const download = url.searchParams.get('download') === '1';
      const name = `${slug(claim.orderId, 'order')}_${photo.kind}${path.extname(photo.file)}`;
      res.writeHead(200, {
        'Content-Type': photo.contentType,
        'Content-Length': fs.statSync(filePath).size,
        'Cache-Control': 'private, max-age=86400',
        ...(download ? { 'Content-Disposition': `attachment; filename="${name}"` } : {})
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    if (req.method === 'DELETE') {
      await deletePhotoFile(photo);
      claim.photos = claim.photos.filter((p) => p.id !== subId);
      claim.updatedAt = new Date().toISOString();
      await saveDb();
      return sendJson(res, 200, { claim });
    }
    return sendJson(res, 405, { error: 'method not allowed' });
  }

  // /api/claims/:id/zip  -> every photo in one download, named for Amazon upload
  if (sub === 'zip' && req.method === 'GET') {
    const entries = [];
    const counts = {};
    for (const photo of claim.photos) {
      const filePath = path.join(PHOTO_DIR, photo.file);
      if (!fs.existsSync(filePath)) continue;
      counts[photo.kind] = (counts[photo.kind] || 0) + 1;
      const suffix = counts[photo.kind] > 1 ? `-${counts[photo.kind]}` : '';
      entries.push({
        name: `${slug(claim.orderId, 'order')}_${photo.kind}${suffix}${path.extname(photo.file)}`,
        data: await fsp.readFile(filePath),
        date: new Date(photo.capturedAt)
      });
    }
    if (claim.narrative) {
      entries.push({ name: 'safet-statement.txt', data: Buffer.from(claim.narrative, 'utf8') });
    }
    if (!entries.length) return sendJson(res, 400, { error: 'no photos on this claim yet' });

    const zip = createZip(entries);
    return send(res, 200, zip, {
      'Content-Type': 'application/zip',
      'Content-Length': zip.length,
      'Content-Disposition': `attachment; filename="${slug(claim.orderId, 'claim')}-safet.zip"`
    });
  }

  return sendJson(res, 404, { error: 'unknown endpoint' });
}

/* ------------------------------------------------------------ static files */

async function handleStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, 'forbidden');

  try {
    const data = await fsp.readFile(filePath);
    return send(res, 200, data, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  } catch {
    return send(res, 404, 'not found');
  }
}

/* ------------------------------------------------------------------ server */

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET') return send(res, 405, 'method not allowed');
    return await handleStatic(res, url.pathname);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    if (!res.headersSent) sendJson(res, status, { error: err.message || 'server error' });
  }
}

function tlsOptions() {
  if (!fs.existsSync(CERT_FILE) || !fs.existsSync(KEY_FILE)) return null;
  try {
    return { cert: fs.readFileSync(CERT_FILE), key: fs.readFileSync(KEY_FILE) };
  } catch (err) {
    console.error('could not read the local certificate:', err.message);
    return null;
  }
}

loadDb();

const tls = tlsOptions();
const ips = lanAddresses();

http.createServer(handle).listen(PORT, '0.0.0.0', () => {
  console.log('\n  TowelsOutlet returns desk is up\n');
  console.log(`  On this computer : http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  On your phone    : http://${ip}:${PORT}`);

  if (tls) {
    const securePort = PORT + 1;
    https.createServer(tls, handle).listen(securePort, '0.0.0.0', () => {
      console.log('\n  Live barcode scanning (camera) needs these https addresses:');
      console.log(`  On this computer : https://localhost:${securePort}`);
      for (const ip of ips) console.log(`  On your phone    : https://${ip}:${securePort}`);
      console.log('  The browser will warn about the certificate the first time. Tap Advanced,');
      console.log('  then continue — it is your own certificate, made on this machine.');
    });
  } else {
    console.log('\n  Tip: run "npm run cert" once to switch on live camera scanning.');
    console.log('  Without it, scanning still works by snapping a photo of the barcode.');
  }

  console.log(`\n  Claims + photos are stored in ${DATA_DIR}\n  Ctrl+C to stop.\n`);
});
