// Runs at the start of `npm run desktop:exe`.
// Every build gets its own version, so installing it is always an upgrade: the patch number goes up
// when an installer for the current version already exists in dist-desktop, or when the app installed
// on this PC already has this version or a newer one (for example a build made from another folder or
// branch). A version you set by hand (`npm version 1.3.0 --no-git-tag-version`) is kept when it is new.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nextBuildVersion } from '../src/utils/versioning';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readVersion = (): string => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const productName: string = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8')).productName;

/** Version of the installed app (Windows: from its uninstall entry), or null. */
function installedVersion(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const script =
      "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue" +
      ` | Where-Object { $_.DisplayName -eq '${productName.replace(/'/g, "''")}' } | ForEach-Object { $_.DisplayVersion }`;
    const out = execSync(`powershell -NoProfile -NonInteractive -Command "${script.replace(/"/g, '\\"')}"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15000,
    });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] ?? null;
  } catch {
    return null;
  }
}

const current = readVersion();
const builtHere = fs.existsSync(path.join(root, 'dist-desktop', `${productName.replace(/\s+/g, '-')}-Setup-${current}.exe`));
const installed = installedVersion();
const next = nextBuildVersion(current, { builtHere, installed });

if (next !== current) {
  // npm also updates package-lock.json; no git tag or commit is made
  execSync(`npm version ${next} --no-git-tag-version --allow-same-version`, { cwd: root, stdio: 'ignore' });
  const why = builtHere ? `${current} was already built here` : `${installed} is installed on this PC`;
  console.log(`Version ${why}; this build is ${readVersion()}.`);
} else {
  console.log(`Building version ${current}${installed ? ` (installed: ${installed})` : ''}.`);
}
