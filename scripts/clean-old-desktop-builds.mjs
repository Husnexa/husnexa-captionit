import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.resolve(projectRoot, 'dist-desktop');
const expectedOutputDir = path.resolve(projectRoot, 'dist-desktop');
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
// No spaces in the name: GitHub Releases rewrites spaces, and latest.yml must name the uploaded file exactly
const currentInstallerName = `Husnexa-Captionit-Setup-${packageJson.version}.exe`;
// Installers from before the rename (and the old spaced name) count as old versions too
const installerPrefixes = ['Husnexa-Captionit-Setup-', 'Husnexa Captionit Setup ', 'Urdu Caption Studio Setup '];
const currentInstallerPath = path.resolve(outputDir, currentInstallerName);

if (outputDir !== expectedOutputDir || path.dirname(currentInstallerPath) !== outputDir) {
  throw new Error('Refusing to clean installer files outside dist-desktop.');
}
if (!fs.existsSync(currentInstallerPath)) {
  throw new Error(`The new installer was not found; old versions were kept: ${currentInstallerPath}`);
}

let removed = 0;
for (const entry of fs.readdirSync(outputDir, { withFileTypes: true })) {
  if (!entry.isFile() || !installerPrefixes.some((prefix) => entry.name.startsWith(prefix))) continue;
  if (!entry.name.endsWith('.exe') && !entry.name.endsWith('.exe.blockmap')) continue;
  if (entry.name === currentInstallerName || entry.name === `${currentInstallerName}.blockmap`) continue;

  const targetPath = path.resolve(outputDir, entry.name);
  if (path.dirname(targetPath) !== outputDir) continue;
  fs.rmSync(targetPath, { force: true });
  removed++;
}

console.log(`Kept ${currentInstallerName}; removed ${removed} older installer file(s).`);
