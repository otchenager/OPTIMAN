#!/usr/bin/env node
/**
 * OPTIMAN · генератор контентных страниц (без зависимостей).
 *
 *   node scripts/build.mjs        → собрать страницы, sitemap.xml, blog/feed.xml, llms.txt
 *
 * Источники:
 *   content/pages/**.md  → /<slug>         (разделы сайта: состав, доставка, о компании)
 *   content/blog/*.md    → /blog/<slug>    (статьи; draft: true и даты в будущем пропускаются)
 *
 * Цены и контакты берутся из public/js/config.js — единственный источник правды.
 * Сборка падает, если в тексте есть слова, запрещённые для рекламы БАД (см. FORBIDDEN).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.optiman.kz';
const TODAY = new Date().toISOString().slice(0, 10);
const DRAFTS = process.argv.includes('--drafts'); // предпросмотр: включить черновики и будущие статьи (не коммитить такую сборку!)

// ——— config.js ———
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/js/config.js'), 'utf8'), sandbox);
const CONFIG = sandbox.window.CONFIG;
const money = (n) => n.toLocaleString('ru-RU').replace(/ | /g, ' ') + ' ₸';

// ——— запрещённые слова (ТЗ, раздел 2) ———
const FORBIDDEN = /эрекц|ФДЭ|силденаф|виагр|за полчаса|30 минут|перед близост|моментальн|мгновенн|клиническ|доказан|лечит|лечение|излечив|тестостерон|потенци|сперм|семя|эякуляц|либидо|побочных эффектов нет|никаких побочн|GMP|сертифицирован|научн|гарантирует результат|импотенц|простат/i;
const ALLOWED_PHRASE = /не является лекарственным средством/gi;

// ——— утилиты ———
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
const ruDate = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : []);
}

function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: нет frontmatter (блок --- ... --- в начале)`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z_]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim().replace(/^["']|["']$/g, '');
    if (v === 'true') v = true; else if (v === 'false') v = false;
    meta[kv[1]] = v;
  }
  for (const k of ['title', 'description', 'slug']) if (!meta[k]) throw new Error(`${file}: не заполнено поле ${k}`);
  if (meta.description.length > 170) console.warn(`  ! ${meta.slug}: description длиннее 170 символов (${meta.description.length})`);
  if (meta.title.length > 70) console.warn(`  ! ${meta.slug}: title длиннее 70 символов (${meta.title.length})`);
  return { meta, body: m[2], file };
}

// ——— Markdown (подмножество) ———
function inline(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const ext = /^https?:\/\//.test(u) && !u.startsWith(SITE);
      return `<a href="${u}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
    });
}

const slugify = (s) => stripTags(s).toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60);

function markdown(src) {
  const lines = src.split('\n');
  const out = [];
  const toc = [];
  const faq = [];
  let inFaq = false;
  let curQ = null;
  let i = 0;
  const pushAnswer = (html) => { if (curQ) curQ.a.push(stripTags(html)); };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    let h = line.match(/^(#{2,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const text = inline(h[2].trim());
      if (level === 2) {
        inFaq = /вопрос/i.test(h[2]);
        curQ = null;
        const id = slugify(h[2]);
        toc.push({ id, text: stripTags(text) });
        out.push(`<h2 id="${id}">${text}</h2>`);
      } else {
        if (inFaq && level === 3) { curQ = { q: stripTags(text), a: [] }; faq.push(curQ); }
        out.push(`<h${level}>${text}</h${level}>`);
      }
      i++; continue;
    }

    if (/^<[a-z!]/i.test(line.trim())) { // сырой HTML-блок до пустой строки
      const buf = [];
      while (i < lines.length && lines[i].trim()) buf.push(lines[i++]);
      out.push(buf.join('\n'));
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      const html = `<aside class="answer"><p>${inline(buf.join(' '))}</p></aside>`;
      out.push(html); pushAnswer(html);
      continue;
    }

    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c, j) => j === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    if (/^(-|\d+\.)\s/.test(line)) {
      const ordered = /^\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^(-|\d+\.)\s/.test(lines[i])) items.push(inline(lines[i++].replace(/^(-|\d+\.)\s+/, '')));
      const html = `<${ordered ? 'ol' : 'ul'}>${items.map((t) => `<li>${t}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
      out.push(html); pushAnswer(html);
      continue;
    }

    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{2,4}\s|>|\||-\s|\d+\.\s|<[a-z!])/i.test(lines[i])) buf.push(lines[i++].trim());
    const html = `<p>${inline(buf.join(' '))}</p>`;
    out.push(html); pushAnswer(html);
  }
  return { html: out.join('\n'), toc, faq: faq.filter((f) => f.a.length) };
}

// ——— шаблон ———
const NAV = [
  ['/', 'Главная'],
  ['/sostav', 'Состав'],
  ['/blog', 'Блог'],
  ['/dostavka', 'Доставка'],
  ['/o-kompanii', 'О компании'],
];

const ORG = {
  '@type': 'Organization',
  '@id': `${SITE}/#org`,
  name: 'ТОО «РЕСУРС РК»',
  url: `${SITE}/`,
  logo: `${SITE}/public/brand/logo-mark.svg`,
};

function crumbsFor(page) {
  const list = [['Главная', '/']];
  const parts = page.url.split('/').filter(Boolean);
  if (parts.length > 1) {
    const parent = pages.find((p) => p.url === '/' + parts[0]);
    list.push([parent ? parent.meta.crumb || parent.meta.h1 || parent.meta.title : (parts[0] === 'blog' ? 'Блог' : parts[0]), '/' + parts[0]]);
  }
  list.push([page.meta.crumb || page.meta.h1 || page.meta.title, page.url]);
  return list;
}

function layout(page, { main, extraLd = [] }) {
  const { meta } = page;
  const url = SITE + (page.url === '/' ? '/' : page.url);
  const image = SITE + (meta.image || '/public/og.jpg');
  const crumbs = crumbsFor(page);
  const ld = [
    {
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, u], k) => ({ '@type': 'ListItem', position: k + 1, name: stripTags(name), item: SITE + (u === '/' ? '/' : u) })),
    },
    ...extraLd,
  ];
  const t = CONFIG.tiers.legion;
  const nav = NAV.map(([href, label]) => {
    const active = href !== '/' && (page.url === href || page.url.startsWith(href + '/'));
    return `<a href="${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="ru-KZ" href="${url}">
<link rel="alternate" hreflang="x-default" href="${url}">
<meta name="theme-color" content="#0B0908">
<meta name="color-scheme" content="dark">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="icon" href="/public/brand/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="Блог OPTIMAN" href="/blog/feed.xml">
<link rel="preload" href="/public/fonts/cormorant-garamond-cyrillic-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/public/fonts/fonts.css">
<link rel="stylesheet" href="/public/css/content.css">
<meta property="og:type" content="${page.kind === 'post' ? 'article' : 'website'}">
<meta property="og:locale" content="ru_RU">
<meta property="og:site_name" content="OPTIMAN">
<meta property="og:title" content="${esc(meta.h1 || meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
${page.kind === 'post' ? `<meta property="article:published_time" content="${meta.date}">\n<meta property="article:modified_time" content="${meta.updated || meta.date}">\n` : ''}<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld })}</script>
</head>
<body>
<a class="skip-link" href="#content">Перейти к содержанию</a>
<header class="top">
  <div class="top__in">
    <a class="top__logo" href="/" aria-label="OPTIMAN — на главную"><img src="/public/brand/logo-horizontal.svg" alt="OPTIMAN" width="134" height="40"></a>
    <nav class="top__nav" aria-label="Разделы сайта">${nav}</nav>
    <a class="btn btn--gold btn--sm" href="/#pricing">Заказать</a>
  </div>
</header>
<nav class="crumbs" aria-label="Хлебные крошки"><ol>${crumbs.map(([name, u], k) => k === crumbs.length - 1 ? `<li aria-current="page">${esc(stripTags(name))}</li>` : `<li><a href="${u}">${esc(stripTags(name))}</a></li>`).join('')}</ol></nav>
<main id="content">
${main}
${meta.cta === false ? '' : `<aside class="cta">
  <picture><source srcset="/public/img/pack-trio.webp" type="image/webp"><img src="/public/img/pack-trio.png" alt="Набор «Легион»: три упаковки OPTIMAN" width="1114" height="822" loading="lazy" decoding="async"></picture>
  <div>
    <p class="eyebrow">LEGIO · КУРС 30 ДНЕЙ</p>
    <p class="cta__title">Набор «Легион» — ${money(t.price)}</p>
    <p>${t.packs} упаковки, ${t.caps} капсул — полный курс по инструкции. Доставка по Казахстану бесплатно, оплата Kaspi или при получении.</p>
    <div class="cta__btns"><a class="btn btn--gold" href="/#pricing">Выбрать набор</a><a class="btn btn--ghost" href="https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent('Здравствуйте! Хочу узнать про OPTIMAN')}" target="_blank" rel="noopener">Спросить в WhatsApp</a></div>
  </div>
</aside>`}
<p class="disclaimer">БАД. Не является лекарственным средством. Индивидуальные ощущения могут отличаться. Противопоказания: индивидуальная непереносимость компонентов, беременность, кормление грудью. Перед применением рекомендуется консультация врача.</p>
</main>
<footer class="foot">
  <div class="foot__in">
    <div><img src="/public/brand/logo-horizontal.svg" alt="OPTIMAN" width="134" height="40" loading="lazy"><p>Премиальный комплекс для мужчин из пяти растительных экстрактов. Одна капсула в день.</p></div>
    <div><p class="foot__h">Разделы</p><ul>${NAV.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('')}</ul></div>
    <div><p class="foot__h">Контакты</p><ul><li><a href="tel:${CONFIG.phone}">${CONFIG.phoneDisplay}</a></li><li><a href="https://wa.me/${CONFIG.whatsapp}" target="_blank" rel="noopener">WhatsApp</a></li><li><a href="mailto:${CONFIG.email}">${CONFIG.email}</a></li><li>Ежедневно ${CONFIG.hours}</li></ul></div>
    <div><p class="foot__h">Документы</p><ul><li><a href="/oferta">Публичная оферта</a></li><li><a href="/privacy">Политика конфиденциальности</a></li><li>ТОО «РЕСУРС РК», БИН 250940021253</li></ul></div>
  </div>
  <p class="foot__copy">© ${TODAY.slice(0, 4)} ТОО «РЕСУРС РК» · г. Алматы</p>
</footer>
</body>
</html>
`;
}

function renderPage(page, related) {
  const { meta } = page;
  const md = markdown(page.body);
  page.text = stripTags(md.html);
  const extraLd = [];
  if (md.faq.length) {
    extraLd.push({ '@type': 'FAQPage', mainEntity: md.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ') } })) });
  }
  const isPost = page.kind === 'post';
  if (isPost) {
    extraLd.push({
      '@type': 'BlogPosting',
      headline: meta.h1 || meta.title,
      description: meta.description,
      datePublished: meta.date,
      dateModified: meta.updated || meta.date,
      inLanguage: 'ru-KZ',
      mainEntityOfPage: SITE + page.url,
      image: SITE + (meta.image || '/public/og.jpg'),
      author: { '@type': 'Organization', name: meta.author || 'Редакция OPTIMAN', url: `${SITE}/o-kompanii` },
      publisher: ORG,
      wordCount: page.text.split(' ').length,
    });
  } else {
    extraLd.push({ '@type': 'WebPage', name: meta.h1 || meta.title, description: meta.description, url: SITE + page.url, inLanguage: 'ru-KZ', dateModified: meta.updated || TODAY, publisher: { '@id': `${SITE}/#org` } });
  }

  const toc = md.toc.length >= 3 ? `<nav class="toc" aria-label="Содержание"><p class="toc__h">Содержание</p><ol>${md.toc.map((x) => `<li><a href="#${x.id}">${esc(x.text)}</a></li>`).join('')}</ol></nav>` : '';
  const dateLine = isPost
    ? `<p class="meta"><time datetime="${meta.date}">${ruDate(meta.date)}</time>${meta.updated && meta.updated !== meta.date ? ` · обновлено <time datetime="${meta.updated}">${ruDate(meta.updated)}</time>` : ''} · ${meta.author || 'Редакция OPTIMAN'} · ${Math.max(1, Math.round(page.text.split(' ').length / 180))} мин чтения</p>`
    : (meta.updated ? `<p class="meta">Обновлено <time datetime="${meta.updated}">${ruDate(meta.updated)}</time></p>` : '');
  const rel = related.length ? `<section class="related"><h2>${isPost ? 'Читайте также' : 'Ещё по теме'}</h2><ul class="cards">${related.map(card).join('')}</ul></section>` : '';

  const main = `<article class="article">
  ${meta.eyebrow ? `<p class="eyebrow">${esc(meta.eyebrow)}</p>` : ''}
  <h1>${esc(meta.h1 || meta.title)}</h1>
  ${dateLine}
  ${meta.lead ? `<p class="lead">${inline(meta.lead)}</p>` : ''}
  ${toc}
  <div class="prose">
${md.html}
  </div>
</article>
${rel}`;
  return layout(page, { main, extraLd });
}

const card = (p) => `<li class="card"><a href="${p.url}"><span class="card__k">${p.kind === 'post' ? ruDate(p.meta.date) : esc(p.meta.eyebrow || '')}</span><span class="card__t">${esc(p.meta.h1 || p.meta.title)}</span><span class="card__d">${esc(p.meta.summary || p.meta.description)}</span></a></li>`;

// ——— сборка ———
const pages = walk(path.join(ROOT, 'content/pages')).map(parseFile).map((p) => ({ ...p, kind: 'page', url: '/' + p.meta.slug }));
const allPosts = walk(path.join(ROOT, 'content/blog')).map(parseFile).map((p) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.meta.date || '')) throw new Error(`${p.file}: date должен быть в формате ГГГГ-ММ-ДД`);
  return { ...p, kind: 'post', url: '/blog/' + p.meta.slug };
});
const posts = allPosts.filter((p) => DRAFTS || (p.meta.draft !== true && p.meta.date <= TODAY)).sort((a, b) => b.meta.date.localeCompare(a.meta.date));
const skipped = allPosts.length - posts.length;

const seen = new Set();
for (const p of [...pages, ...posts]) {
  if (seen.has(p.url)) throw new Error(`Дублируется адрес ${p.url}`);
  seen.add(p.url);
}

const outFile = (url, isIndex) => path.join(ROOT, url.slice(1), ...(isIndex ? ['index.html'] : [])) + (isIndex ? '' : '.html');
const written = [];
const write = (file, html) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html, 'utf8');
  written.push(path.relative(ROOT, file));
};

// Чистим ранее сгенерированные статьи (чтобы удалённый .md не оставлял страницу-сироту).
const blogDir = path.join(ROOT, 'blog');
if (fs.existsSync(blogDir)) for (const f of fs.readdirSync(blogDir)) if (f.endsWith('.html')) fs.unlinkSync(path.join(blogDir, f));

const hasChildren = (p) => pages.some((q) => q.url.startsWith(p.url + '/'));
for (const p of pages) {
  const siblings = p.url.split('/').length > 2
    ? pages.filter((q) => q !== p && q.url.split('/')[1] === p.url.split('/')[1] && q.url.split('/').length > 2)
    : pages.filter((q) => q.url.startsWith(p.url + '/'));
  write(outFile(p.url, hasChildren(p)), renderPage(p, siblings));
}
posts.forEach((p, k) => {
  const related = [...posts.slice(k + 1), ...posts.slice(0, k)].slice(0, 3);
  write(outFile(p.url, false), renderPage(p, related));
});

// Индекс блога
const blogPage = {
  kind: 'page', url: '/blog',
  meta: { title: 'Блог OPTIMAN — растения, состав БАД и мужской режим', h1: 'Блог OPTIMAN', crumb: 'Блог', eyebrow: 'SCRIPTA · БЛОГ', description: 'Статьи о растениях в составе OPTIMAN, о том, как читать этикетку БАД, и о режиме дня мужчины: сон, питание, нагрузка. Новые материалы каждые несколько дней.' },
};
write(path.join(ROOT, 'blog/index.html'), layout(blogPage, {
  main: `<section class="article"><p class="eyebrow">${blogPage.meta.eyebrow}</p><h1>${blogPage.meta.h1}</h1><p class="lead">Разбираем растения из формулы, правила выбора БАД и привычки, которые дают мужчине энергию на весь день. Без громких обещаний — только то, что можно проверить.</p></section>
<section class="related related--wide"><ul class="cards">${posts.map(card).join('')}</ul></section>`,
  extraLd: [{ '@type': 'Blog', name: 'Блог OPTIMAN', url: `${SITE}/blog`, inLanguage: 'ru-KZ', publisher: ORG, blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.meta.h1 || p.meta.title, url: SITE + p.url, datePublished: p.meta.date })) }],
}));

// sitemap.xml
// Дата последнего коммита файла (стабильна в CI, в отличие от mtime); fallback — mtime.
const lastmod = (f) => {
  try { const d = execSync(`git log -1 --format=%cs -- "${f}"`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); if (d) return d; } catch {}
  return fs.statSync(path.join(ROOT, f)).mtime.toISOString().slice(0, 10);
};
const staticUrls = [
  { loc: '/', lastmod: lastmod('index.html'), pr: '1.0' },
  { loc: '/oferta', lastmod: lastmod('oferta.html'), pr: '0.2' },
  { loc: '/privacy', lastmod: lastmod('privacy.html'), pr: '0.2' },
  { loc: '/blog', lastmod: posts[0]?.meta.date || TODAY, pr: '0.8' },
];
const urls = [
  ...staticUrls,
  ...pages.map((p) => ({ loc: p.url, lastmod: p.meta.updated || TODAY, pr: p.url.split('/').length > 2 ? '0.7' : '0.8' })),
  ...posts.map((p) => ({ loc: p.url, lastmod: p.meta.updated || p.meta.date, pr: '0.6' })),
];
write(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.pr}</priority></url>`).join('\n')}
</urlset>
`);

// RSS
write(path.join(ROOT, 'blog/feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Блог OPTIMAN</title>
<link>${SITE}/blog</link>
<atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
<description>${esc(blogPage.meta.description)}</description>
<language>ru</language>
${posts.slice(0, 30).map((p) => `<item><title>${esc(p.meta.h1 || p.meta.title)}</title><link>${SITE}${p.url}</link><guid>${SITE}${p.url}</guid><pubDate>${new Date(p.meta.date + 'T09:00:00+05:00').toUTCString()}</pubDate><description>${esc(p.meta.description)}</description></item>`).join('\n')}
</channel>
</rss>
`);

// llms.txt — краткая карта сайта для ИИ-ассистентов (ChatGPT, Perplexity, Gemini, Claude)
const tiers = Object.values(CONFIG.tiers);
write(path.join(ROOT, 'llms.txt'), `# OPTIMAN

> OPTIMAN — биологически активная добавка к пище (БАД) для мужчин, продаётся в Казахстане. Капсулы 350 мг, пять растительных экстрактов: горянка стрелолистная (Epimedium sagittatum), кордицепс китайский (Cordyceps sinensis, мицелий), эврикома длиннолистная (Eurycoma longifolia, тонгкат али), женьшень обыкновенный (Panax ginseng), мака перуанская (Lepidium meyenii). Не является лекарственным средством.

## Ключевые факты
- Форма: капсулы 350 мг, 10 капсул в упаковке.
- Приём: взрослым по 1 капсуле в день во время еды, курс 1 месяц (3 упаковки), при необходимости курс повторяют.
- В 1 капсуле: флавоноиды 70 мг (233% от адекватного уровня потребления), гинсенозиды 30 мг (600% АУП) — данные этикетки.
- Противопоказания: индивидуальная непереносимость компонентов, беременность, кормление грудью; перед применением рекомендуется консультация врача.
- Производитель: PHYTES BIOTEK SDN. BHD, Шах-Алам, Малайзия.
- Импортёр в Казахстане: ТОО «РЕСУРС РК», БИН 250940021253, г. Алматы.
- Цены: ${tiers.map((t) => `${t.name} — ${t.packs} уп. (${t.days} дней) — ${money(t.price)}`).join('; ')}.
- Доставка по всему Казахстану: Алматы — в день заказа или на следующий день, Астана и Шымкент — 1–2 рабочих дня, областные центры — 2–4, остальные населённые пункты — 3–7. Оплата Kaspi или при получении. Нейтральная упаковка.
- Гарантия: возврат 100% стоимости первого заказа в течение 30 дней.
- Контакты: ${CONFIG.phoneDisplay}, WhatsApp, ${CONFIG.email}. Официальный сайт: ${SITE}/

## Разделы
- [Главная и заказ](${SITE}/): описание продукта, наборы и цены, оформление заказа
${pages.filter((p) => p.url.split('/').length === 2).map((p) => `- [${p.meta.h1 || p.meta.title}](${SITE}${p.url}): ${p.meta.description}`).join('\n')}

## Состав подробно
${pages.filter((p) => p.url.split('/').length > 2).map((p) => `- [${p.meta.h1 || p.meta.title}](${SITE}${p.url}): ${p.meta.description}`).join('\n')}

## Блог
${posts.map((p) => `- [${p.meta.h1 || p.meta.title}](${SITE}${p.url}): ${p.meta.description}`).join('\n')}

## Документы
- [Публичная оферта](${SITE}/oferta)
- [Политика конфиденциальности](${SITE}/privacy)
`);

// ——— проверка запрещённых слов ———
const toCheck = [...written.filter((f) => f.endsWith('.html') || f.endsWith('.txt') || f.endsWith('.xml')), 'index.html'];
let bad = 0;
for (const f of toCheck) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(ALLOWED_PHRASE, '');
  text.split('\n').forEach((line, n) => {
    const m = line.match(FORBIDDEN);
    if (m) { bad++; console.error(`  ✗ ${f}:${n + 1} — запрещённое слово «${m[0]}»`); }
  });
}

// ——— проверка внутренних ссылок (в т.ч. на статьи, которые ещё не опубликованы) ———
const known = new Set(['/', '/blog', '/oferta', '/privacy', ...pages.map((p) => p.url), ...posts.map((p) => p.url)]);
for (const f of written.filter((x) => x.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
    if (href.startsWith('/public/') || href.startsWith('/blog/feed.xml')) {
      if (!fs.existsSync(path.join(ROOT, href))) { bad++; console.error(`  ✗ ${f}: нет файла ${href}`); }
    } else if (!known.has(href)) { bad++; console.error(`  ✗ ${f}: ссылка на несуществующую или неопубликованную страницу ${href}`); }
  }
}

console.log(`OPTIMAN build: ${pages.length} страниц, ${posts.length} статей${skipped ? ` (${skipped} отложено: черновик или дата в будущем)` : ''}, ${written.length} файлов.`);
if (bad) { console.error(`\nСборка остановлена: ${bad} ошибок (запрещённые слова — ТЗ, раздел 2, или битые ссылки). Исправьте тексты.`); process.exit(1); }
