import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PRODUCTION_BACKEND_URL,
  MOBILE_APPS,
} from '../src/config/mobileAppsConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = { target: 'all', sync: true, backendUrl: '' };
  for (const arg of argv) {
    if (arg.startsWith('--target=')) args.target = arg.slice('--target='.length).trim().toLowerCase();
    else if (arg === '--no-sync') args.sync = false;
    else if (arg === '--sync') args.sync = true;
    else if (arg.startsWith('--backend-url=')) args.backendUrl = arg.slice('--backend-url='.length).trim();
  }
  return args;
}

function runNodeCli(scriptRelPath, cmdArgs, extraEnv = {}) {
  const scriptAbs = path.join(FRONTEND_DIR, scriptRelPath);
  const result = spawnSync(process.execPath, [scriptAbs, ...cmdArgs], {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
    shell: false,
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): node ${scriptRelPath} ${cmdArgs.join(' ')}`);
  }
}

function ensureManifestPermissions(manifestPath, target) {
  if (!fs.existsSync(manifestPath)) return;
  let xml = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.CAMERA',
    'android.permission.POST_NOTIFICATIONS',
  ];
  if (target === 'rider') {
    permissions.push(
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
    );
  }

  const missing = permissions.filter((perm) => !xml.includes(`android:name="${perm}"`));
  if (missing.length === 0) return;

  const insertBlock = missing
    .map((perm) => `    <uses-permission android:name="${perm}" />`)
    .join('\n');

  xml = xml.replace(/<application\b/, `${insertBlock}\n\n    <application`);
  fs.writeFileSync(manifestPath, xml, 'utf8');
}

function writeCapacitorConfig(app) {
  const configPath = path.join(FRONTEND_DIR, 'capacitor.config.json');
  const config = {
    appId: app.appId,
    appName: app.appName,
    webDir: app.webDir,
    android: {
      path: app.androidDir,
    },
    server: {
      androidScheme: 'https',
      cleartext: true,
    },
  };
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  return configPath;
}

function ensureGradleWrapperExecutable(androidDirAbs) {
  const gradlew = path.join(androidDirAbs, 'gradlew');
  if (fs.existsSync(gradlew) && process.platform !== 'win32') {
    fs.chmodSync(gradlew, 0o755);
  }
}

const args = parseArgs(process.argv.slice(2));
const selectedTargets =
  args.target === 'all' ? Object.keys(MOBILE_APPS) : [args.target];

for (const key of selectedTargets) {
  if (!MOBILE_APPS[key]) {
    console.error(`Unknown mobile app target: "${key}". Expected: customer, supplier, rider, or all.`);
    process.exit(1);
  }
}

const resolvedBackendUrl =
  args.backendUrl ||
  process.env.VITE_BACKEND_URL?.trim() ||
  process.env.MOBILE_BACKEND_URL?.trim() ||
  DEFAULT_PRODUCTION_BACKEND_URL;

console.log(`📱 Preparing Capacitor apps [${selectedTargets.join(', ')}]`);
console.log(`🌐 Backend API URL: ${resolvedBackendUrl}`);

for (const key of selectedTargets) {
  const app = MOBILE_APPS[key];
  const androidDirAbs = path.join(FRONTEND_DIR, app.androidDir);
  console.log(`\n=== [${app.target}] ${app.appName} (${app.appId}) ===`);

  if (args.sync) {
    runNodeCli('node_modules/vite/bin/vite.js', ['build', '--outDir', app.webDir], {
      VITE_APP_TARGET: app.target,
      VITE_CAPACITOR_APP: 'true',
      VITE_BACKEND_URL: resolvedBackendUrl,
      VITE_PRODUCTION_BACKEND_URL: resolvedBackendUrl,
    });
  } else {
    fs.mkdirSync(path.join(FRONTEND_DIR, app.webDir), { recursive: true });
    const fallbackHtml = path.join(FRONTEND_DIR, app.webDir, 'index.html');
    if (!fs.existsSync(fallbackHtml)) {
      fs.writeFileSync(fallbackHtml, '<!doctype html><html><body>MShoppy Mobile</body></html>\n', 'utf8');
    }
  }

  writeCapacitorConfig(app);

  if (!fs.existsSync(androidDirAbs)) {
    runNodeCli('node_modules/@capacitor/cli/bin/capacitor', ['add', 'android']);
  }

  ensureManifestPermissions(
    path.join(androidDirAbs, 'app', 'src', 'main', 'AndroidManifest.xml'),
    app.target,
  );
  ensureGradleWrapperExecutable(androidDirAbs);

  if (args.sync) {
    runNodeCli('node_modules/@capacitor/cli/bin/capacitor', ['sync', 'android']);
  }
}

console.log('\n✅ Capacitor preparation finished.');
