/**
 * Builds the web game into www/ for Capacitor, which copies that folder into
 * the iOS and Android projects. capacitor.config.js runs this before every
 * `cap` command that copies web assets, so `npx cap sync` alone always ships
 * the current sources rather than whatever www/ last held.
 *
 *   npm run web:sync     just rebuild www/
 *   npm run sync         rebuild www/ and copy it into both native projects
 *
 * It is the website's Expo export with two changes that only make sense
 * inside an app:
 *
 *  - It is always built for the root: the apps serve it from
 *    capacitor://localhost/ (iOS) and https://localhost/ (Android), whatever
 *    PAGES_BASE_URL is set to for the website.
 *  - The viewport covers the whole screen (viewport-fit=cover), so the
 *    SafeAreaView's env(safe-area-inset-*) padding keeps the game clear of the
 *    notch, the status bar and the home indicator. Pinch-zoom is off too: the
 *    3D harbour handles its own pinch, and anywhere else a two-finger gesture
 *    would leave the whole app zoomed with no way back.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import syncDependencies from './sync-dependencies.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');

rmSync(out, { recursive: true, force: true });
execSync('npx expo export --platform web --output-dir www', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PAGES_BASE_URL: '' },
});

const page = join(out, 'index.html');
if (!existsSync(page)) throw new Error('sync-web: the export wrote no www/index.html');

const VIEWPORT =
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />';
const html = readFileSync(page, 'utf8');
const app = html.replace(/<meta\s+name="viewport"[^>]*>/i, VIEWPORT);
// Without it the game would sit under the notch on every iPhone, so fail loudly.
if (app === html) throw new Error('sync-web: www/index.html has no viewport meta tag to replace');
writeFileSync(page, app);

// Fixes to installed native plugins that npm install undoes.
syncDependencies();

console.log('www/ built for the apps');
