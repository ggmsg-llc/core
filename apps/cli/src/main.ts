// SPDX-License-Identifier: AGPL-3.0-only
const COMMANDS = [
  'backup',
  'restore',
  'doctor',
  'create-admin',
  'reset-password',
] as const;

const [command] = process.argv.slice(2);

if (!command || !(COMMANDS as readonly string[]).includes(command)) {
  console.log(`Usage: vectora <${COMMANDS.join('|')}>`);
  process.exitCode = command ? 1 : 0;
} else {
  console.error(`vectora ${command}: not implemented yet`);
  process.exitCode = 1;
}
