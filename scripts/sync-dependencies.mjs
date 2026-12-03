/**
 * Fixes to installed packages that have to be redone after every
 * `npm install`. Run by sync-web.mjs, which capacitor.config.js runs before
 * every `cap` command that copies web assets, so `npx cap sync` always
 * applies them.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Android Gradle Plugin 9 refuses getDefaultProguardFile('proguard-android.txt')
 * ("no longer supported"), and @capacitor-community/in-app-review 8.0.0 still
 * names it in its android/build.gradle, so the Android build fails. Its
 * release block has minifyEnabled false, so pointing it at
 * proguard-android-optimize.txt changes nothing but the build passing.
 * Rewritten on every sync because npm install puts the original back.
 * Only on AGP 9 and later: older versions accept the original line.
 */
export function patchInAppReviewGradle(base = root) {
  const gradle = join(base, 'node_modules/@capacitor-community/in-app-review/android/build.gradle');
  if (!existsSync(gradle)) return false;
  if (agpMajor(base) < 9) return false;
  const before = readFileSync(gradle, 'utf8');
  const after = before.replace(
    /getDefaultProguardFile\('proguard-android\.txt'\)/g,
    "getDefaultProguardFile('proguard-android-optimize.txt')",
  );
  if (after === before) return false;
  writeFileSync(gradle, after);
  console.log('sync-dependencies: patched in-app-review build.gradle for AGP 9 (proguard-android-optimize.txt)');
  return true;
}

/** The Android Gradle Plugin's major version from android/build.gradle, or 0 if it cannot be read. */
export function agpMajor(base = root) {
  try {
    const m = readFileSync(join(base, 'android/build.gradle'), 'utf8').match(/com\.android\.tools\.build:gradle:(\d+)/);
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}

export default function syncDependencies() {
  patchInAppReviewGradle();
}
