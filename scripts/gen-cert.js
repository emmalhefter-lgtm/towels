'use strict';

/* Creates the local https certificate so the phone's camera can scan live.
   Run once:  npm run cert */

const fs = require('fs');
const path = require('path');
const { generate } = require('../lib/selfsigned');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const extraHosts = process.argv.slice(2);
const result = generate({ hosts: extraHosts.length ? extraHosts : undefined });

fs.writeFileSync(path.join(DATA_DIR, 'cert.pem'), result.cert);
fs.writeFileSync(path.join(DATA_DIR, 'key.pem'), result.key, { mode: 0o600 });

console.log('\n  Certificate written to data/cert.pem');
console.log('  Good for: ' + result.hosts.join(', '));
console.log('  Expires:  ' + result.notAfter.toDateString());
console.log('\n  Restart the server (npm start) and use the https address on your phone.');
console.log('  The phone will warn that the certificate is not trusted — that is expected');
console.log('  for a certificate you made yourself. Tap Advanced, then continue.\n');
console.log('  Wi-Fi changed and the phone address is different? Run npm run cert again.\n');
