import { copyFile, mkdir, rm } from 'node:fs/promises';

const site = 'dist/playground';
await rm(site, { recursive: true, force: true });
await mkdir(`${site}/demo`, { recursive: true });
for (const file of ['index.html', 'demo/glass.html', 'demo/dom.html', 'demo/buttons.html', 'demo/overlays.html', 'demo/photo.jpg', 'LICENSE-APACHE', 'LICENSE-MIT']) {
  await copyFile(file, `${site}/${file}`);
}
