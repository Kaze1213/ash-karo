import { cp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

const output = path.resolve('dist');
const marker = path.join(output, '.ash-build');
try {
  await access(output);
  await access(marker);
  await rm(output, { recursive: true });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  try {
    await access(output);
    throw new Error('The dist directory already exists without an ASH build marker.');
  } catch (check) {
    if (check.code !== 'ENOENT') throw check;
  }
}
await mkdir(output, { recursive: true });
await writeFile(marker, 'Generated ASH storefront build\n');
for (const file of ['index.html','shop.html','product.html','cart.html','checkout.html','favicon.svg','og-ashcollection.png']) {
  await cp(file, path.join(output, file));
}
for (const dir of ['css','fonts']) await cp(dir, path.join(output, dir), { recursive: true });
await mkdir(path.join(output, 'js'));
for (const file of ['boot.js','app.js','store.js','cart.js','ui.js','storefront-shell.js','catalogue-source.mjs']) {
  await cp(path.join('js', file), path.join(output, 'js', file));
}
try {
  await access('assets/catalogue');
  await cp('assets/catalogue', path.join(output, 'assets/catalogue'), { recursive: true });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
console.log('Storefront preview built in dist/');

await cp('admin', path.join(output, 'admin'), { recursive: true });

const publicConfig = {
  url: process.env.SUPABASE_URL || '',
  publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || ''
};
await writeFile(path.join(output, 'js/catalogue-config.mjs'),
  'export const catalogueConfig = ' + JSON.stringify(publicConfig) + ';\n');