#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const patchRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const targetRoot = path.resolve(process.argv[2] || '');
if (!process.argv[2]) {
  console.error('Usage: node scripts/apply-to-planx.mjs /path/to/Plan-X');
  process.exit(2);
}
const read = (relative) => fs.readFileSync(path.join(targetRoot, relative), 'utf8');
const write = (relative, content) => {
  const full = path.join(targetRoot, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
};
const copy = (from, to) => {
  const fullFrom = path.join(patchRoot, from);
  const fullTo = path.join(targetRoot, to);
  fs.mkdirSync(path.dirname(fullTo), { recursive: true });
  fs.copyFileSync(fullFrom, fullTo);
};
const requireReplace = (source, marker, replacement, label) => {
  if (!source.includes(marker)) throw new Error(`Could not find expected Plan-X marker (${label}). No further files were changed after this point.`);
  return source.replace(marker, replacement);
};

if (!fs.existsSync(path.join(targetRoot, 'src/App.tsx')) || !fs.existsSync(path.join(targetRoot, 'capacitor.config.ts'))) {
  throw new Error('Target folder does not look like the Plan-X repository root.');
}

// Copy the complete PrepOS feature layer into a namespace inside the existing app.
copy('src/App.tsx', 'src/prepos/PrepOSWorkspace.tsx');
copy('src/types.ts', 'src/prepos/types.ts');
copy('src/styles.css', 'src/prepos/styles.css');
copy('src/data/defaults.ts', 'src/prepos/data/defaults.ts');
for (const file of ['ai.ts', 'planner.ts', 'practice.ts', 'reminders.ts', 'revision.ts', 'storage.ts']) {
  copy(`src/lib/${file}`, `src/prepos/lib/${file}`);
}

let prepApp = read('src/prepos/PrepOSWorkspace.tsx');
prepApp = requireReplace(prepApp, "import { useEffect", "import './styles.css';\nimport { useEffect", 'PrepOS stylesheet import');
prepApp = requireReplace(prepApp, 'export function App({ legacyState, onExitToMadhyamikFocus }: PrepOSWorkspaceProps = {}) {', 'export default function PrepOSWorkspace({ legacyState, onExitToMadhyamikFocus }: PrepOSWorkspaceProps = {}) {', 'PrepOS default component export');
if (prepApp.includes('className="app-shell"')) {
  prepApp = prepApp.replace('className="app-shell"', 'className="app-shell prepos-shell"');
} else if (!prepApp.includes('className="app-shell prepos-shell"')) {
  throw new Error('PrepOS root class was not found.');
}
write('src/prepos/PrepOSWorkspace.tsx', prepApp);

// Add a PrepOS route without deleting or replacing the original Madhyamik Focus pages.
let host = read('src/App.tsx');
host = requireReplace(host,
  "import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';",
  "import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';\nimport PrepOSWorkspace from './prepos/PrepOSWorkspace';",
  'React import');
host = requireReplace(host,
  "  | 'settings';",
  "  | 'settings'\n  | 'prepos';",
  'PageId route union');
host = requireReplace(host,
  '<div className="app">',
  "<div className={`app ${activePage === 'prepos' ? 'prepos-active' : ''}`}>",
  'root app wrapper');
host = host.replaceAll('className="brand-name">Madhyamik Focus', 'className="brand-name">PrepOS');
host = host.replaceAll('className="brand-sub">CLASS 10 · WBBSE 2027', 'className="brand-sub">WBBSE · PRO STUDY SYSTEM');
host = host.replaceAll('className="brand-sub">WBBSE · 2027', 'className="brand-sub">WBBSE · PRO STUDY SYSTEM');

const sideNavMarker = '        </nav>\n        <div className="side-bottom">';
const sideNavAdded = `          <button\n            type="button"\n            className={\`nav-btn \${activePage === 'prepos' ? 'active' : ''}\`}\n            onClick={() => navigate('prepos')}\n          >\n            <span className="nav-ico">✦</span>PrepOS\n          </button>\n${sideNavMarker}`;
host = requireReplace(host, sideNavMarker, sideNavAdded, 'desktop sidebar navigation');

const pageMarker = '</header>\n\n        {/* Overview */}';
const pageAdded = `</header>\n\n        {activePage === 'prepos' && (\n          <section className="page active prepos-mount-page">\n            <PrepOSWorkspace legacyState={state} onExitToMadhyamikFocus={() => navigate('overview')} />\n          </section>\n        )}\n\n        {/* Overview */}`;
host = requireReplace(host, pageMarker, pageAdded, 'main page mount');

// Add PrepOS to the phone tab bar. The original Home, Plan, Timer and Routine items remain.
const mobileMarker = '      </nav>\n\n      {addTaskModalOpen && (';
const mobileAdded = `        <button\n          type="button"\n          className={activePage === 'prepos' ? 'active' : ''}\n          onClick={() => navigate('prepos')}\n        >\n          <span>✦</span>PrepOS\n        </button>\n      </nav>\n\n      {addTaskModalOpen && (`;
host = requireReplace(host, mobileMarker, mobileAdded, 'mobile bottom navigation');
write('src/App.tsx', host);

// Keep the old app's styles and add only a route-level mount rule.
let hostCss = read('src/index.css');
if (!hostCss.includes('/* PrepOS host route integration */')) {
  hostCss += `\n\n/* PrepOS host route integration */\n.prepos-active > .sidebar,\n.prepos-active > .main > .topbar,\n.prepos-active > .mobile-nav { display: none !important; }\n.prepos-active > .main { margin-left: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important; min-height: 100dvh; }\n.prepos-active > .main > .page:not(.prepos-mount-page) { display: none !important; }\n.prepos-active > .main > .prepos-mount-page { display: block !important; min-height: 100dvh; padding: 0 !important; margin: 0 !important; }\n.prepos-active .prepos-mount-page .prepos-shell { min-height: 100dvh; }\n`;
  write('src/index.css', hostCss);
}

// Retain Plan-X's Android application ID so this is an upgrade/merge, not a second app.
let cap = read('capacitor.config.ts');
cap = cap.replace(/appName:\s*['"][^'"]*['"]/, "appName: 'PrepOS'");
write('capacitor.config.ts', cap);
let pkg = JSON.parse(read('package.json'));
pkg.name = 'prepos';
write('package.json', JSON.stringify(pkg, null, 2) + '\n');
let html = read('index.html');
html = html.replace(/<title>[^<]*<\/title>/, '<title>PrepOS — Offline AI Study Companion</title>')
  .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/>/, '<meta name="apple-mobile-web-app-title" content="PrepOS" />')
  .replace(/<meta name="description" content="[^"]*"\s*\/>/, '<meta name="description" content="PrepOS combines the Madhyamik Focus planner, Pro learning tools and on-device AI study assistance." />')
  .replace(/<meta property="og:title" content="[^"]*"\s*\/>/, '<meta property="og:title" content="PrepOS — Offline AI Study Companion" />');
write('index.html', html);

const stringsPath = 'android/app/src/main/res/values/strings.xml';
if (fs.existsSync(path.join(targetRoot, stringsPath))) {
  let strings = read(stringsPath);
  strings = strings.replace(/(<string name="app_name">)[^<]*(<\/string>)/, '$1PrepOS$2')
    .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, '$1PrepOS$2');
  write(stringsPath, strings);
}

// Register the Kotlin plugin in the existing Plan-X MainActivity; don't remove StudyAlarm.
const mainActivityPath = 'android/app/src/main/java/com/madhyamikfocus/app/MainActivity.java';
if (fs.existsSync(path.join(targetRoot, mainActivityPath))) {
  let java = read(mainActivityPath);
  if (!java.includes('import com.madhyamikfocus.app.ai.GemmaRuntimePlugin;')) {
    java = requireReplace(java, 'import com.getcapacitor.BridgeActivity;', 'import com.getcapacitor.BridgeActivity;\nimport com.madhyamikfocus.app.ai.GemmaRuntimePlugin;', 'MainActivity import');
  }
  if (!java.includes('registerPlugin(GemmaRuntimePlugin.class);')) {
    java = requireReplace(java, 'registerPlugin(StudyAlarmPlugin.class);', 'registerPlugin(StudyAlarmPlugin.class);\n        registerPlugin(GemmaRuntimePlugin.class);', 'MainActivity plugin registration');
  }
  write(mainActivityPath, java);
}


// Configure the Kotlin compiler and LiteRT-LM dependency in the existing Android build.
let rootGradle = read('android/build.gradle');
if (!rootGradle.includes('org.jetbrains.kotlin:kotlin-gradle-plugin')) {
  rootGradle = requireReplace(rootGradle, "classpath 'com.android.tools.build:gradle:8.13.0'", "classpath 'com.android.tools.build:gradle:8.13.0'\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0'", 'root Gradle Kotlin classpath');
  write('android/build.gradle', rootGradle);
}
let appGradle = read('android/app/build.gradle');
if (!appGradle.includes("apply plugin: 'kotlin-android'")) {
  appGradle = requireReplace(appGradle, "apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'", 'Android module Kotlin plugin');
}
if (!appGradle.includes('com.google.ai.edge.litertlm:litertlm-android')) {
  appGradle = requireReplace(appGradle, "implementation project(':capacitor-cordova-android-plugins')", "implementation project(':capacitor-cordova-android-plugins')\n    implementation 'com.google.ai.edge.litertlm:litertlm-android:0.21.0'", 'LiteRT-LM Android dependency');
}
appGradle = appGradle.replace('versionCode 3', 'versionCode 4').replace('versionName "1.2.0"', 'versionName "2.0.0"');
write('android/app/build.gradle', appGradle);

// Copy the native runtime starter to the exact package used by Plan-X.
copy('android/app/src/main/java/com/madhyamikfocus/app/ai/GemmaRuntimePlugin.kt', 'android/app/src/main/java/com/madhyamikfocus/app/ai/GemmaRuntimePlugin.kt');

write('PREPOS_INTEGRATION_APPLIED.md', `# PrepOS integration applied\n\n- PrepOS is mounted inside the existing Plan-X application; the old Madhyamik Focus Overview, Planner, Exam Routine, Focus Timer, Progress, Board Updates and Settings remain in the host app.\n- The app display name is PrepOS. The original Android application ID \`com.madhyamikfocus.app\` is intentionally preserved.\n- PrepOS feature source lives in \`src/prepos/\`.\n- The existing StudyAlarm plugin remains registered; GemmaRuntime is additionally registered.\n- Pro notes, flashcards and quizzes can be imported from the Pro Zustand JSON export in PrepOS Settings. Plan-X data is migrated from the old IndexedDB/localStorage on first PrepOS load.\n\n## Required before building\n\n1. Review the added Kotlin 2.5.0 Gradle plugin and LiteRT-LM 0.21.0 dependency against the installed toolchain.\n2. Compile and fix any API/version mismatches, run the web typecheck/build, then \`npx cap sync android\` and \`./gradlew assembleDebug\`.\n3. Test the actual .litertlm artifact on target hardware. The native bridge is starter code, not a verified production runtime.\n`);

console.log('PrepOS integration files copied and host project patched.');
console.log('Next: run the host npm typecheck/build and Android Gradle assembleDebug, then validate the native model and reminders on a real device.');