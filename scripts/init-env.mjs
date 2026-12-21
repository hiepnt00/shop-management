import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const defaults = readFileSync(new URL('.env.example', root), 'utf8');
const password = () => randomBytes(32).toString('hex');
const databasePassword = password();
const settings = defaults
  .replace('change_me_runtime_locally', password())
  .replaceAll('change_me_locally', databasePassword)
  .replace('change_me_to_a_long_random_password', password())
  .replace('replace_with_a_long_random_secret', password());
writeFileSync(new URL('.env', root), settings, { flag: 'wx', mode: 0o600 });
console.log('Created .env. The local login is in INITIAL_ADMIN_USERNAME and INITIAL_ADMIN_PASSWORD.');

