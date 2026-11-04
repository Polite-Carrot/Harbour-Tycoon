'use strict';
/* Capacitor loads this by requiring it, so the side effect below runs before
 * every `cap` command that reads the config. That keeps `npx cap sync` honest:
 * www/ is rebuilt from the current sources first (scripts/sync-web.mjs), so
 * the apps can never ship a stale snapshot of the game. Commands that only
 * look at the native projects skip the export, which takes several seconds. */
const path = require('path');
const { execFileSync } = require('child_process');

const READ_ONLY = new Set(['ls', 'list', 'open', 'doctor', 'config', 'telemetry', 'help']);
const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith('-'));
const readOnly =
  !command || READ_ONLY.has(command) || args.some((arg) => ['-h', '--help', '-V', '--version'].includes(arg));

if (!readOnly) {
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'scripts', 'sync-web.mjs')], {
      stdio: 'inherit',
      cwd: __dirname,
    });
  } catch (err) {
    console.error('capacitor.config.js: scripts/sync-web.mjs failed:', err && err.message);
    process.exit(1);
  }
}

module.exports = {
  appId: 'com.politecarrot.harbourtycoon',
  appName: 'Harbour Tycoon',
  webDir: 'www',
  // Black behind the page while it loads, so the launch screen (the carrot on
  // black) runs straight into the Polite Carrot intro with no white flash.
  backgroundColor: '#000000',
};
