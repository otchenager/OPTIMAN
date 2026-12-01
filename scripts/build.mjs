#!/usr/bin/env node
/**
 * OPTIMAN · генератор контентных страниц (без зависимостей). Два языка: русский (корень) и казахский (/kk).
 *
 *   node scripts/build.mjs            → собрать страницы, kk/index.html, sitemap.xml, blog/feed.xml, llms.txt
 *   node scripts/build.mjs --drafts   → предпросмотр с черновиками и будущими статьями (не коммитить!)
 *
 * Источники:
 *   content/pages/**.md      → /<slug>            content/kk/pages/**.md → /kk/<slug>
 *   content/blog/*.md        → /blog/<slug>       content/kk/blog/*.md   → /kk/blog/<slug>
 *   index.html + scripts/i18n/kk-landing.mjs → kk/index.html (казахский лендинг)
 *
 * Страницы с одинаковым slug на двух языках автоматически связываются hreflang и переключателем языка.
 * Цены и контакты — из public/js/config.js. Сборка падает на запрещённых словах (RU и KK) и битых ссылках.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.optiman.kz';
const TODAY = new Date().toISOString().slice(0, 10);
const DRAFTS = process.argv.includes('--drafts');

// ——— config.js ———
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/js/config.js'), 'utf8'), sandbox);
const CONFIG = sandbox.window.CONFIG;
const money = (n) => n.toLocaleString('ru-RU').replace(/ | /g, ' ') + ' ₸';

// ——— запрещённые слова (ТЗ, раздел 2) + казахские эквиваленты ———
const FORBIDDEN = new RegExp([
  'эрекц|ФДЭ|силденаф|виагр|за полчаса|30 минут|перед близост|моментальн|мгновенн|клиническ|доказан|лечит|лечение|излечив|тестостерон|потенци|сперм|семя|эякуляц|либидо|побочных эффектов нет|никаких побочн|GMP|сертифицирован|научн|гарантирует результат|импотенц|простат',
  // kk: емдеу/емдейді (лечение), клиникалық, дәлелденген, ғылыми, сертификатталған, лезде/бірден әсер (мгновенно), 30 минутта, жанама әсері жоқ
  '(?<![а-яёәғқңөұүһі])емде[йул]|клиникалық|дәлелден|ғылыми|сертификатта|лезде|бірден әсер|30 минутта|жанама әсері жоқ|нәтижеге кепілдік',
].join('|'), 'i');
const ALLOWED_PHRASE = /не является лекарственным средством|дәрілік зат болып табылмайды/gi;

// ——— языки ———
const KK_MONTHS = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];
const LANGS = {
  ru: {
    prefix: '', html: 'ru', hreflang: 'ru-KZ', og: 'ru_RU', switchLabel: 'РУС',
    date: (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    S: {
      home: 'Главная', nav: [['/sostav', 'Состав'], ['/blog', 'Блог'], ['/dostavka', 'Доставка'], ['/o-kompanii', 'О компании']],
      order: 'Заказать', skip: 'Перейти к содержанию', toHome: 'OPTIMAN — на главную', sections: 'Разделы сайта', crumbs: 'Хлебные крошки',
      toc: 'Содержание', readAlso: 'Читайте также', more: 'Ещё по теме', updated: 'Обновлено', updatedLc: 'обновлено', min: 'мин чтения', author: 'Редакция OPTIMAN', blog: 'Блог',
      ctaAlt: 'Набор «Легион»: три упаковки OPTIMAN', ctaEyebrow: 'LEGIO · КУРС 30 ДНЕЙ', ctaTitle: (p) => `Набор «Легион» — ${p}`,
      ctaText: (t) => `${t.packs} упаковки, ${t.caps} капсул — полный курс по инструкции. Доставка по Казахстану бесплатно, оплата Kaspi или при получении.`,
      ctaBtn: 'Выбрать набор', waBtn: 'Спросить в WhatsApp', waText: 'Здравствуйте! Хочу узнать про OPTIMAN',
      disclaimer: 'БАД. Не является лекарственным средством. Индивидуальные ощущения могут отличаться. Противопоказания: индивидуальная непереносимость компонентов, беременность, кормление грудью. Перед применением рекомендуется консультация врача.',
      about: 'Премиальный комплекс для мужчин из пяти растительных экстрактов. Одна капсула в день.',
      footSections: 'Разделы', footContacts: 'Контакты', footDocs: 'Документы', daily: 'Ежедневно', oferta: 'Публичная оферта', privacy: 'Политика конфиденциальности',
      copy: 'ТОО «РЕСУРС РК» · г. Алматы', company: 'ТОО «РЕСУРС РК», БИН 250940021253', sgr: 'СГР ЕАЭС',
      blogMeta: { title: 'Блог OPTIMAN — растения, состав БАД и мужской режим', h1: 'Блог OPTIMAN', eyebrow: 'SCRIPTA · БЛОГ', description: 'Статьи о растениях в составе OPTIMAN, о том, как читать этикетку БАД, и о режиме дня мужчины: сон, питание, нагрузка. Новые материалы каждые несколько дней.' },
      blogLead: 'Разбираем растения из формулы, правила выбора БАД и привычки, которые дают мужчине энергию на весь день. Без громких обещаний — только то, что можно проверить.',
    },
  },
  kk: {
    prefix: '/kk', html: 'kk', hreflang: 'kk-KZ', og: 'kk_KZ', switchLabel: 'ҚАЗ',
    date: (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${y} жылғы ${d} ${KK_MONTHS[m - 1]}`; },
    S: {
      home: 'Басты бет', nav: [['/sostav', 'Құрамы'], ['/blog', 'Блог'], ['/dostavka', 'Жеткізу'], ['/o-kompanii', 'Компания туралы']],
      order: 'Тапсырыс беру', skip: 'Мазмұнға өту', toHome: 'OPTIMAN — басты бетке', sections: 'Сайт бөлімдері', crumbs: 'Навигация тізбегі',
      toc: 'Мазмұны', readAlso: 'Тағы оқыңыз', more: 'Тақырып бойынша', updated: 'Жаңартылған күні', updatedLc: 'жаңартылды', min: 'мин оқу', author: 'OPTIMAN редакциясы', blog: 'Блог',
      ctaAlt: '«Легион» жиынтығы: OPTIMAN-ның үш қаптамасы', ctaEyebrow: 'LEGIO · 30 КҮНДІК КУРС', ctaTitle: (p) => `«Легион» жиынтығы — ${p}`,
      ctaText: (t) => `${t.packs} қаптама, ${t.caps} капсула — нұсқаулық бойынша толық курс. Қазақстан бойынша жеткізу тегін, төлем Kaspi арқылы немесе алған кезде.`,
      ctaBtn: 'Жиынтықты таңдау', waBtn: 'WhatsApp-та сұрау', waText: 'Сәлеметсіз бе! OPTIMAN туралы білгім келеді',
      disclaimer: 'ББҚ. Дәрілік зат болып табылмайды. Жеке сезімдер әртүрлі болуы мүмкін. Қарсы көрсетілімдер: компоненттерді жеке көтере алмау, жүктілік, емізу кезеңі. Қолданар алдында дәрігермен кеңесу ұсынылады.',
      about: 'Ер адамдарға арналған бес өсімдік сығындысынан тұратын премиум кешен. Күніне бір капсула.',
      footSections: 'Бөлімдер', footContacts: 'Байланыс', footDocs: 'Құжаттар', daily: 'Күн сайын', oferta: 'Жария оферта (орыс тілінде)', privacy: 'Құпиялылық саясаты (орыс тілінде)',
      copy: '«РЕСУРС РК» ЖШС · Алматы қ.', company: '«РЕСУРС РК» ЖШС, БСН 250940021253', sgr: 'ЕАЭО МТК', sgrNum: (s) => s.replace(' от ', ', '),
      blogMeta: { title: 'OPTIMAN блогы — өсімдіктер, ББҚ құрамы және ер адамның режимі', h1: 'OPTIMAN блогы', eyebrow: 'SCRIPTA · БЛОГ', description: 'OPTIMAN құрамындағы өсімдіктер, ББҚ затбелгісін қалай оқу керектігі және ер адамның күн тәртібі туралы мақалалар.' },
      blogLead: 'Формуладағы өсімдіктерді, ББҚ таңдау ережелерін және ер адамға күні бойы қуат беретін әдеттерді талдаймыз. Даңғаза уәделерсіз — тек тексеруге болатын фактілер.',
    },
  },
};
const L = (lang) => LANGS[lang];
const P = (lang, u) => (lang === 'ru' ? u : (u === '/' ? '/kk' : '/kk' + u)); // локализованный путь

// ——— утилиты ———
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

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
    const kv = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*):\s*(.*)$/);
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

const slugify = (s) => stripTags(s).toLowerCase().replace(/[^a-zа-яёәғқңөұүһі0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60);

function markdown(src) {
  const lines = src.split('\n');
  const out = [], toc = [], faq = [];
  let inFaq = false, curQ = null, i = 0;
  const pushAnswer = (html) => { if (curQ) curQ.a.push(stripTags(html)); };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const h = line.match(/^(#{2,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const text = inline(h[2].trim());
      if (level === 2) {
        inFaq = /вопрос|сұрақ/i.test(h[2]);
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
    if (/^<[a-z!]/i.test(line.trim())) {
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

// ——— сбор контента ———
function load(lang) {
  const base = lang === 'ru' ? 'content' : `content/${lang}`;
  const pages = walk(path.join(ROOT, base, 'pages')).map(parseFile).map((p) => ({ ...p, lang, kind: 'page', key: '/' + p.meta.slug, url: P(lang, '/' + p.meta.slug) }));
  const all = walk(path.join(ROOT, base, 'blog')).map(parseFile).map((p) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.meta.date || '')) throw new Error(`${p.file}: date должен быть в формате ГГГГ-ММ-ДД`);
    return { ...p, lang, kind: 'post', key: '/blog/' + p.meta.slug, url: P(lang, '/blog/' + p.meta.slug) };
  });
  const posts = all.filter((p) => DRAFTS || (p.meta.draft !== true && p.meta.date <= TODAY)).sort((a, b) => b.meta.date.localeCompare(a.meta.date));
  return { pages, posts, skipped: all.length - posts.length };
}
const DATA = { ru: load('ru'), kk: load('kk') };
const allPages = [...DATA.ru.pages, ...DATA.kk.pages];
const allPosts = [...DATA.ru.posts, ...DATA.kk.posts];

// Ключ страницы (без языкового префикса) → какие языки её имеют. Лендинг и блог — особые случаи.
const keysByLang = { ru: new Set(['/']), kk: new Set(['/']) };
for (const p of [...allPages, ...allPosts]) keysByLang[p.lang].add(p.key);
for (const lang of ['ru', 'kk']) if (DATA[lang].posts.length || lang === 'ru') keysByLang[lang].add('/blog');
const alternates = (key) => Object.keys(LANGS).filter((l) => keysByLang[l].has(key)).map((l) => [l, P(l, key)]);

const seen = new Set();
for (const p of [...allPages, ...allPosts]) {
  if (seen.has(p.url)) throw new Error(`Дублируется адрес ${p.url}`);
  seen.add(p.url);
}

const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'ТОО «РЕСУРС РК»', url: `${SITE}/`, logo: `${SITE}/public/brand/logo-mark.svg` };

function crumbsFor(page) {
  const { S } = L(page.lang);
  const list = [[S.home, P(page.lang, '/')]];
  const parts = page.key.split('/').filter(Boolean);
  if (parts.length > 1) {
    const parent = allPages.find((p) => p.lang === page.lang && p.key === '/' + parts[0]);
    list.push([parent ? parent.meta.crumb || parent.meta.h1 || parent.meta.title : (parts[0] === 'blog' ? S.blog : parts[0]), P(page.lang, '/' + parts[0])]);
  }
  list.push([page.meta.crumb || page.meta.h1 || page.meta.title, page.url]);
  return list;
}

function layout(page, { main, extraLd = [] }) {
  const { meta, lang } = page;
  const { S } = L(lang);
  const abs = (u) => SITE + (u === '/' ? '/' : u);
  const url = abs(page.url);
  const image = SITE + (meta.image || '/public/og.jpg');
  const crumbs = crumbsFor(page);
  const alts = alternates(page.key);
  const other = alts.find(([l]) => l !== lang) || [lang === 'ru' ? 'kk' : 'ru', P(lang === 'ru' ? 'kk' : 'ru', '/')];
  const ld = [
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, u], k) => ({ '@type': 'ListItem', position: k + 1, name: stripTags(name), item: abs(u) })) },
    ...extraLd,
  ];
  const t = CONFIG.tiers.legion;
  const navItems = [[P(lang, '/'), S.home], ...S.nav.map(([h, l]) => [P(lang, h), l])];
  const nav = navItems.map(([href, label], k) => {
    const active = k > 0 && (page.url === href || page.url.startsWith(href + '/'));
    return `<a href="${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');
  const home = P(lang, '/');

  return `<!doctype html>
<html lang="${L(lang).html}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.description)}">
<link rel="canonical" href="${url}">
${alts.map(([l, u]) => `<link rel="alternate" hreflang="${L(l).hreflang}" href="${abs(u)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${abs(alts.find(([l]) => l === 'ru')?.[1] || page.url)}">
<meta name="theme-color" content="#0B0908">
<meta name="color-scheme" content="dark">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="icon" href="/public/brand/favicon.svg" type="image/svg+xml">
${lang === 'ru' ? '<link rel="alternate" type="application/rss+xml" title="Блог OPTIMAN" href="/blog/feed.xml">\n' : ''}<link rel="preload" href="/public/fonts/cormorant-garamond-cyrillic-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/public/fonts/fonts.css">
<link rel="stylesheet" href="/public/css/content.css">
<meta property="og:type" content="${page.kind === 'post' ? 'article' : 'website'}">
<meta property="og:locale" content="${L(lang).og}">
<meta property="og:site_name" content="OPTIMAN">
<meta property="og:title" content="${esc(meta.h1 || meta.title)}">
<meta property="og:description" content="${esc(meta.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
${page.kind === 'post' ? `<meta property="article:published_time" content="${meta.date}">\n<meta property="article:modified_time" content="${meta.updated || meta.date}">\n` : ''}<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld })}</script>
</head>
<body>
<a class="skip-link" href="#content">${S.skip}</a>
<header class="top">
  <div class="top__in">
    <a class="top__logo" href="${home}" aria-label="${S.toHome}"><img src="/public/brand/logo-horizontal.svg" alt="OPTIMAN" width="134" height="40"></a>
    <nav class="top__nav" aria-label="${S.sections}">${nav}</nav>
    <a class="lang" href="${other[1]}" hreflang="${L(other[0]).hreflang}" lang="${L(other[0]).html}">${L(other[0]).switchLabel}</a>
    <a class="btn btn--gold btn--sm" href="${home}#pricing">${S.order}</a>
  </div>
</header>
<nav class="crumbs" aria-label="${S.crumbs}"><ol>${crumbs.map(([name, u], k) => k === crumbs.length - 1 ? `<li aria-current="page">${esc(stripTags(name))}</li>` : `<li><a href="${u}">${esc(stripTags(name))}</a></li>`).join('')}</ol></nav>
<main id="content">
${main}
${meta.cta === false ? '' : `<aside class="cta">
  <picture><source srcset="/public/img/pack-trio.webp" type="image/webp"><img src="/public/img/pack-trio.png" alt="${S.ctaAlt}" width="1114" height="822" loading="lazy" decoding="async"></picture>
  <div>
    <p class="eyebrow">${S.ctaEyebrow}</p>
    <p class="cta__title">${S.ctaTitle(money(t.price))}</p>
    <p>${S.ctaText(t)}</p>
    <div class="cta__btns"><a class="btn btn--gold" href="${home}#pricing">${S.ctaBtn}</a><a class="btn btn--ghost" href="https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(S.waText)}" target="_blank" rel="noopener">${S.waBtn}</a></div>
  </div>
</aside>`}
<p class="disclaimer">${S.disclaimer}</p>
</main>
<footer class="foot">
  <div class="foot__in">
    <div><img src="/public/brand/logo-horizontal.svg" alt="OPTIMAN" width="134" height="40" loading="lazy"><p>${S.about}</p></div>
    <div><p class="foot__h">${S.footSections}</p><ul>${navItems.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('')}</ul></div>
    <div><p class="foot__h">${S.footContacts}</p><ul><li><a href="tel:${CONFIG.phone}">${CONFIG.phoneDisplay}</a></li><li><a href="https://wa.me/${CONFIG.whatsapp}" target="_blank" rel="noopener">WhatsApp</a></li><li><a href="mailto:${CONFIG.email}">${CONFIG.email}</a></li><li>${S.daily} ${CONFIG.hours}</li></ul></div>
    <div><p class="foot__h">${S.footDocs}</p><ul><li><a href="/oferta">${S.oferta}</a></li><li><a href="/privacy">${S.privacy}</a></li><li>${S.company}</li>${CONFIG.sgr ? `<li><a href="${CONFIG.sgrPdf}" target="_blank" rel="noopener">${S.sgr}: ${S.sgrNum ? S.sgrNum(CONFIG.sgr) : CONFIG.sgr}</a></li>` : ''}</ul></div>
  </div>
  <p class="foot__copy">© ${TODAY.slice(0, 4)} ${S.copy}</p>
</footer>
</body>
</html>
`;
}

const card = (p) => `<li class="card"><a href="${p.url}"><span class="card__k">${p.kind === 'post' ? L(p.lang).date(p.meta.date) : esc(p.meta.eyebrow || '')}</span><span class="card__t">${esc(p.meta.h1 || p.meta.title)}</span><span class="card__d">${esc(p.meta.summary || p.meta.description)}</span></a></li>`;

function renderPage(page, related) {
  const { meta, lang } = page;
  const { S, date } = L(lang);
  const md = markdown(page.body);
  page.text = stripTags(md.html);
  const inLanguage = L(lang).hreflang;
  const extraLd = [];
  if (md.faq.length) extraLd.push({ '@type': 'FAQPage', mainEntity: md.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ') } })) });
  const isPost = page.kind === 'post';
  if (isPost) {
    extraLd.push({
      '@type': 'BlogPosting', headline: meta.h1 || meta.title, description: meta.description,
      datePublished: meta.date, dateModified: meta.updated || meta.date, inLanguage,
      mainEntityOfPage: SITE + page.url, image: SITE + (meta.image || '/public/og.jpg'),
      author: { '@type': 'Organization', name: meta.author || S.author, url: `${SITE}${P(lang, '/o-kompanii')}` },
      publisher: ORG, wordCount: page.text.split(' ').length,
    });
  } else {
    extraLd.push({ '@type': 'WebPage', name: meta.h1 || meta.title, description: meta.description, url: SITE + page.url, inLanguage, dateModified: meta.updated || TODAY, publisher: { '@id': `${SITE}/#org` } });
  }
  const toc = md.toc.length >= 3 ? `<nav class="toc" aria-label="${S.toc}"><p class="toc__h">${S.toc}</p><ol>${md.toc.map((x) => `<li><a href="#${x.id}">${esc(x.text)}</a></li>`).join('')}</ol></nav>` : '';
  const dateLine = isPost
    ? `<p class="meta"><time datetime="${meta.date}">${date(meta.date)}</time>${meta.updated && meta.updated !== meta.date ? ` · ${S.updatedLc} <time datetime="${meta.updated}">${date(meta.updated)}</time>` : ''} · ${meta.author || S.author} · ${Math.max(1, Math.round(page.text.split(' ').length / 180))} ${S.min}</p>`
    : (meta.updated ? `<p class="meta">${S.updated} <time datetime="${meta.updated}">${date(meta.updated)}</time></p>` : '');
  const rel = related.length ? `<section class="related"><h2>${isPost ? S.readAlso : S.more}</h2><ul class="cards">${related.map(card).join('')}</ul></section>` : '';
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

// ——— запись ———
const outFile = (url, isIndex) => path.join(ROOT, url.slice(1), ...(isIndex ? ['index.html'] : [])) + (isIndex ? '' : '.html');
const written = [];
const write = (file, html) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html, 'utf8');
  written.push(path.relative(ROOT, file).split(path.sep).join('/'));
};

// Чистим ранее сгенерированные статьи, чтобы удалённый .md не оставлял страницу-сироту.
for (const dir of ['blog', 'kk/blog']) {
  const abs = path.join(ROOT, dir);
  if (fs.existsSync(abs)) for (const f of fs.readdirSync(abs)) if (f.endsWith('.html')) fs.unlinkSync(path.join(abs, f));
}

for (const lang of Object.keys(LANGS)) {
  const { pages, posts } = DATA[lang];
  const { S } = L(lang);
  const hasChildren = (p) => pages.some((q) => q.key.startsWith(p.key + '/'));
  for (const p of pages) {
    const depth = p.key.split('/').length;
    const siblings = depth > 2
      ? pages.filter((q) => q !== p && q.key.split('/')[1] === p.key.split('/')[1] && q.key.split('/').length > 2)
      : pages.filter((q) => q.key.startsWith(p.key + '/'));
    write(outFile(p.url, hasChildren(p)), renderPage(p, siblings));
  }
  posts.forEach((p, k) => write(outFile(p.url, false), renderPage(p, [...posts.slice(k + 1), ...posts.slice(0, k)].slice(0, 3))));

  if (!keysByLang[lang].has('/blog')) continue;
  const blogPage = { lang, kind: 'page', key: '/blog', url: P(lang, '/blog'), meta: { ...S.blogMeta, crumb: S.blog } };
  write(path.join(ROOT, P(lang, '/blog').slice(1), 'index.html'), layout(blogPage, {
    main: `<section class="article"><p class="eyebrow">${S.blogMeta.eyebrow}</p><h1>${S.blogMeta.h1}</h1><p class="lead">${S.blogLead}</p></section>
<section class="related related--wide"><ul class="cards">${posts.map(card).join('')}</ul></section>`,
    extraLd: [{ '@type': 'Blog', name: S.blogMeta.h1, url: SITE + P(lang, '/blog'), inLanguage: L(lang).hreflang, publisher: ORG, blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.meta.h1 || p.meta.title, url: SITE + p.url, datePublished: p.meta.date })) }],
  }));
}

// ——— казахский лендинг: index.html + словарь замен ———
const { default: KK_LANDING, ld: KK_LD } = await import(pathToFileURL(path.join(ROOT, 'scripts/i18n/kk-landing.mjs')).href);
{
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n'); // CRLF на Windows ломает поиск фраз словаря
  // JSON-LD: русский граф (организация, товар, FAQ) заменяем казахским, который ссылается на те же @id
  html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">\n${JSON.stringify(KK_LD, null, 1)}\n</script>`);
  const missing = [];
  for (const [ru, kk] of KK_LANDING) {
    if (!html.includes(ru)) { missing.push(ru); continue; }
    html = html.split(ru).join(kk);
  }
  if (missing.length) {
    console.error(`  ✗ kk/index.html: ${missing.length} фраз из scripts/i18n/kk-landing.mjs не найдены в index.html (русский текст изменился — обновите перевод):`);
    for (const m of missing) console.error(`      «${m.slice(0, 90)}»`);
    process.exitCode = 1;
  }
  write(path.join(ROOT, 'kk/index.html'), html);
}

// ——— sitemap.xml ———
const lastmod = (f) => {
  try { const d = execSync(`git log -1 --format=%cs -- "${f}"`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); if (d) return d; } catch {}
  return fs.statSync(path.join(ROOT, f)).mtime.toISOString().slice(0, 10);
};
const PACK_IMAGES = ['/public/img/pack-trio.webp', '/public/img/pack-single.webp', '/public/img/pack-duo.webp', '/public/img/pack-six.webp', '/public/og.jpg'];
const urls = [
  { loc: '/',lastmod: lastmod('index.html'), pr: '1.0' },
  { loc: '/kk', lastmod: lastmod('index.html'), pr: '0.9' },
  { loc: '/oferta', lastmod: lastmod('oferta.html'), pr: '0.2' },
  { loc: '/privacy', lastmod: lastmod('privacy.html'), pr: '0.2' },
  ...Object.keys(LANGS).filter((l) => keysByLang[l].has('/blog')).map((l) => ({ loc: P(l, '/blog'), lastmod: DATA[l].posts[0]?.meta.date || TODAY, pr: '0.8' })),
  ...allPages.map((p) => ({ loc: p.url, lastmod: p.meta.updated || TODAY, pr: p.key.split('/').length > 2 ? '0.7' : '0.8' })),
  ...allPosts.map((p) => ({ loc: p.url, lastmod: p.meta.updated || p.meta.date, pr: '0.6' })),
];
write(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => `  <url><loc>${SITE}${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.pr}</priority>${(u.loc === '/' || u.loc === '/kk') ? PACK_IMAGES.map((i) => `<image:image><image:loc>${SITE}${i}</image:loc></image:image>`).join('') : ''}</url>`).join('\n')}
</urlset>
`);

// ——— RSS (русский блог) ———
const ruPosts = DATA.ru.posts;
write(path.join(ROOT, 'blog/feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Блог OPTIMAN</title>
<link>${SITE}/blog</link>
<atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
<description>${esc(LANGS.ru.S.blogMeta.description)}</description>
<language>ru</language>
${ruPosts.slice(0, 30).map((p) => `<item><title>${esc(p.meta.h1 || p.meta.title)}</title><link>${SITE}${p.url}</link><guid>${SITE}${p.url}</guid><pubDate>${new Date(p.meta.date + 'T09:00:00+05:00').toUTCString()}</pubDate><description>${esc(p.meta.description)}</description></item>`).join('\n')}
</channel>
</rss>
`);

// ——— llms.txt — краткая карта сайта для ИИ-ассистентов ———
const tiers = Object.values(CONFIG.tiers);
const list = (arr) => arr.map((p) => `- [${p.meta.h1 || p.meta.title}](${SITE}${p.url}): ${p.meta.description}`).join('\n');
write(path.join(ROOT, 'llms.txt'), `# OPTIMAN

> OPTIMAN — биологически активная добавка к пище (БАД) для мужчин, продаётся в Казахстане. Капсулы 350 мг, пять растительных экстрактов: горянка стрелолистная (Epimedium sagittatum), кордицепс китайский (Cordyceps sinensis, мицелий), эврикома длиннолистная (Eurycoma longifolia, тонгкат али), женьшень обыкновенный (Panax ginseng), мака перуанская (Lepidium meyenii). Не является лекарственным средством. Сайт на русском и казахском языках.

## Ключевые факты
- Форма: капсулы 350 мг, 10 капсул в упаковке.
- Приём: взрослым по 1 капсуле в день во время еды, курс 1 месяц (3 упаковки), при необходимости курс повторяют.
- В 1 капсуле: флавоноиды 70 мг (233% от адекватного уровня потребления), гинсенозиды 30 мг (600% АУП) — данные этикетки.
- Противопоказания: индивидуальная непереносимость компонентов, беременность, кормление грудью; перед применением рекомендуется консультация врача.
- Производитель: PHYTES BIOTEK SDN. BHD, Шах-Алам, Малайзия.
- Импортёр в Казахстане: ТОО «РЕСУРС РК», БИН 250940021253, г. Алматы.
- Свидетельство о государственной регистрации ЕАЭС (СГР): ${CONFIG.sgr}, срок действия не ограничен. Скан: ${SITE}${CONFIG.sgrPdf}
- Купить: на сайте ${SITE}/ или на Kaspi.kz: ${CONFIG.marketplaces.kaspi} (там же отзывы покупателей).
- Цены: ${tiers.map((t) => `${t.name} — ${t.packs} уп. (${t.days} дней) — ${money(t.price)}`).join('; ')}.
- Доставка по всему Казахстану: Алматы — в день заказа или на следующий день, Астана и Шымкент — 1–2 рабочих дня, областные центры — 2–4, остальные населённые пункты — 3–7. Оплата Kaspi или при получении. Нейтральная упаковка.
- Гарантия: возврат 100% стоимости первого заказа в течение 30 дней.
- Контакты: ${CONFIG.phoneDisplay}, WhatsApp, ${CONFIG.email}. Официальный сайт: ${SITE}/

## Разделы
- [Главная и заказ](${SITE}/): описание продукта, наборы и цены, оформление заказа
${list(DATA.ru.pages.filter((p) => p.key.split('/').length === 2))}

## Состав подробно
${list(DATA.ru.pages.filter((p) => p.key.split('/').length > 2))}

## Блог
${list(DATA.ru.posts)}

## Қазақша (казахская версия)
- [Басты бет](${SITE}/kk): өнім сипаттамасы, жиынтықтар мен бағалар, тапсырыс
${list([...DATA.kk.pages, ...DATA.kk.posts])}

## Документы
- [Публичная оферта](${SITE}/oferta)
- [Политика конфиденциальности](${SITE}/privacy)
`);

// ——— проверки ———
let bad = 0;
for (const f of [...written.filter((x) => /\.(html|txt|xml)$/.test(x)), 'index.html']) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(ALLOWED_PHRASE, '');
  text.split('\n').forEach((line, n) => {
    const m = line.match(FORBIDDEN);
    if (m) { bad++; console.error(`  ✗ ${f}:${n + 1} — запрещённое слово «${m[0]}»`); }
  });
}
const known = new Set(['/oferta', '/privacy']);
for (const l of Object.keys(LANGS)) for (const k of keysByLang[l]) known.add(P(l, k));
for (const f of [...written.filter((x) => x.endsWith('.html')), 'index.html']) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
    if (href.startsWith('/public/') || href.endsWith('.xml')) {
      if (!fs.existsSync(path.join(ROOT, href))) { bad++; console.error(`  ✗ ${f}: нет файла ${href}`); }
    } else if (!known.has(href)) { bad++; console.error(`  ✗ ${f}: ссылка на несуществующую или неопубликованную страницу ${href}`); }
  }
}

const sk = DATA.ru.skipped + DATA.kk.skipped;
console.log(`OPTIMAN build: RU ${DATA.ru.pages.length} стр. + ${DATA.ru.posts.length} статей, KK ${DATA.kk.pages.length} стр. + ${DATA.kk.posts.length} статей${sk ? ` (${sk} отложено)` : ''}, ${written.length} файлов.`);
if (bad || process.exitCode) { console.error(`\nСборка остановлена: ${bad} ошибок (запрещённые слова, битые ссылки или устаревший перевод лендинга).`); process.exit(1); }
