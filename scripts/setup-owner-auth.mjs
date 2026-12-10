#!/usr/bin/env node
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buffer) {
  let bits = 0;
  let value = 0;
  let result = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    result += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return result;
}

async function main() {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n=== OpenGravity Web — Configuración de Acceso Propietario (2FA) ===\n');
    const password = await rl.question('Ingresá tu Contraseña Maestra: ');
    if (!password || password.length < 8) {
      console.error('Error: la contraseña debe tener al menos 8 caracteres.');
      process.exit(1);
    }

    const iterations = 310000;
    const salt = crypto.randomBytes(16);
    const derived = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
    const passwordHash = `pbkdf2_sha256$${iterations}$${salt.toString('hex')}$${derived.toString('hex')}`;

    const totpSecret = encodeBase32(crypto.randomBytes(20));
    const sessionSecret = crypto.randomBytes(32).toString('hex');
    const issuer = encodeURIComponent('OpenGravity');
    const account = encodeURIComponent('owner@opengravity');
    const otpauthUri = `otpauth://totp/${issuer}:${account}?secret=${totpSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    console.log('\nCopiá estas variables en tu .env.local y en Vercel (Environment Variables):\n');
    console.log(`OWNER_PASSWORD_HASH="${passwordHash}"`);
    console.log(`OWNER_TOTP_SECRET="${totpSecret}"`);
    console.log(`AUTH_SESSION_SECRET="${sessionSecret}"`);
    console.log('AUTH_SESSION_TTL_HOURS="168"');
    console.log('\nURI para Google Authenticator / Authy / 1Password:');
    console.log(otpauthUri);
    console.log('');
  } finally {
    rl.close();
  }
}

main();
