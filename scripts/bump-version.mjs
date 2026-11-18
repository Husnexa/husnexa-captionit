// Runs at the start of `npm run desktop:exe`.
// When an installer for the current version already exists in dist-desktop, the patch number goes up
// (1.2.0 -> 1.2.1), so every build gets its own version and installer name. The first build of a
// version you set by hand (for example `npm version 1.3.0 --no-git-tag-version`) keeps that number.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readVersion = () => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const productName = JSON.parse(fs.readFileSync(path.join(root, 'electron-builder.json'), 'utf8')).productName;

const current = readVersion();
const built = path.join(root, 'dist-desktop', `${productName} Setup ${current}.exe`);

if (fs.existsSync(built)) {
  // npm also updates package-lock.json; no git tag or commit is made
  execSync('npm version patch --no-git-tag-version', { cwd: root, stdio: 'ignore' });
  console.log(`Version ${current} was already built; this build is ${readVersion()}.`);
} else {
  console.log(`Building version ${current}.`);
}
