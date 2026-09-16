'use strict';

/* Self-signed certificate generator, pure Node — no OpenSSL binary required,
   because the office machine is Windows and won't have one.

   Browsers only allow the camera on a "secure context". http://192.168.x.x is
   not one, so live barcode scanning on the phone needs https, and on a LAN
   that means a certificate we make ourselves. */

const crypto = require('crypto');
const os = require('os');

/* --------------------------------------------------------- DER primitives */

function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 0xff); n >>>= 8; }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

const tlv = (tag, content) => Buffer.concat([Buffer.from([tag]), len(content.length), content]);
const seq = (...parts) => tlv(0x30, Buffer.concat(parts));
const set = (...parts) => tlv(0x31, Buffer.concat(parts));
const bool = (value) => tlv(0x01, Buffer.from([value ? 0xff : 0x00]));
const nul = () => tlv(0x05, Buffer.alloc(0));
const utf8 = (text) => tlv(0x0c, Buffer.from(text, 'utf8'));
const octets = (buf) => tlv(0x04, buf);
const bits = (buf) => tlv(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
const ctx = (n, content) => tlv(0xa0 | n, content);

function int(value) {
  let buf = Buffer.isBuffer(value) ? value : Buffer.from([value]);
  while (buf.length > 1 && buf[0] === 0x00 && !(buf[1] & 0x80)) buf = buf.subarray(1);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return tlv(0x02, buf);
}

function oid(dotted) {
  const parts = dotted.split('.').map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let value = parts[i];
    const chunk = [value & 0x7f];
    value >>>= 7;
    while (value > 0) { chunk.unshift((value & 0x7f) | 0x80); value >>>= 7; }
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

function utcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const text = pad(date.getUTCFullYear() % 100) + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate()) +
    pad(date.getUTCHours()) + pad(date.getUTCMinutes()) + pad(date.getUTCSeconds()) + 'Z';
  return tlv(0x17, Buffer.from(text, 'ascii'));
}

const OID = {
  sha256RSA: '1.2.840.113549.1.1.11',
  commonName: '2.5.4.3',
  organization: '2.5.4.10',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
  extKeyUsage: '2.5.29.37',
  subjectAltName: '2.5.29.17',
  serverAuth: '1.3.6.1.5.5.7.3.1'
};

const algorithm = () => seq(oid(OID.sha256RSA), nul());
const rdn = (type, value) => set(seq(oid(type), utf8(value)));
const name = (cn, org) => seq(rdn(OID.commonName, cn), rdn(OID.organization, org));

function extension(id, critical, value) {
  const parts = [oid(id)];
  if (critical) parts.push(bool(true));
  parts.push(octets(value));
  return seq(...parts);
}

/** GeneralNames: dNSName is context tag 2, iPAddress is context tag 7. */
function subjectAltNames(hosts) {
  const entries = hosts.map((host) => {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      return tlv(0x87, Buffer.from(host.split('.').map(Number)));
    }
    return tlv(0x82, Buffer.from(host, 'ascii'));
  });
  return seq(...entries);
}

/* -------------------------------------------------------------- generator */

function localHosts() {
  const hosts = new Set(['localhost', '127.0.0.1']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) hosts.add(net.address);
    }
  }
  return [...hosts];
}

/**
 * @param {{hosts?: string[], days?: number}} [options]
 * @returns {{cert: string, key: string, hosts: string[], notAfter: Date}}
 */
function generate(options = {}) {
  const hosts = options.hosts && options.hosts.length ? options.hosts : localHosts();
  const days = options.days || 825;

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  const notBefore = new Date(Date.now() - 24 * 3600 * 1000);
  const notAfter = new Date(Date.now() + days * 24 * 3600 * 1000);
  const subject = name('Returns Desk', 'Returns Desk (local)');

  const tbs = seq(
    ctx(0, int(2)),                                   // version v3
    int(crypto.randomBytes(12)),                      // serial
    algorithm(),
    subject,                                          // issuer (self-signed)
    seq(utcTime(notBefore), utcTime(notAfter)),
    subject,
    publicKey,                                        // SPKI, already DER
    ctx(3, seq(
      extension(OID.basicConstraints, true, seq(bool(true))),
      // digitalSignature + keyEncipherment + keyCertSign
      extension(OID.keyUsage, true, bits(Buffer.from([0xa4]))),
      extension(OID.extKeyUsage, false, seq(oid(OID.serverAuth))),
      extension(OID.subjectAltName, false, subjectAltNames(hosts))
    ))
  );

  const signature = crypto.createSign('RSA-SHA256').update(tbs).sign(privateKey);
  const der = seq(tbs, algorithm(), bits(signature));

  const pem = '-----BEGIN CERTIFICATE-----\n' +
    (der.toString('base64').match(/.{1,64}/g) || []).join('\n') +
    '\n-----END CERTIFICATE-----\n';

  return { cert: pem, key: privateKey, hosts, notAfter };
}

module.exports = { generate, localHosts };
