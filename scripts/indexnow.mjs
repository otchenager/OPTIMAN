#!/usr/bin/env node
/**
 * Отправляет все адреса из sitemap.xml в IndexNow (Яндекс, Bing, Seznam и др. делятся данными между собой).
 * Ключ — файл <KEY>.txt в корне сайта. Запускается из GitHub Actions после деплоя.
 *   node scripts/indexnow.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'www.optiman.kz';
const KEY = '61926d6d1b47f50ccc1dd4b2bbd14d56';

const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList }),
});
console.log(`IndexNow: ${urlList.length} URL → HTTP ${res.status}`);
if (res.status >= 400) { console.log(await res.text()); process.exitCode = 1; }
