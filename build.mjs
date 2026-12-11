// Arma la landing en cada idioma: src/template.html + src/i18n/<idioma>.json → dist/<idioma>/index.html
// Uso: node build.mjs   (sin dependencias)

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const SITE_URL = 'https://gamewise.vierek.com.ar';
const LANGS = ['es', 'en', 'pt']; // el primero es el idioma por defecto
const OUT = 'dist';

const template = readFileSync('src/template.html', 'utf8');
const dicts = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(`src/i18n/${l}.json`, 'utf8'))]));

// Todos los idiomas tienen que tener las mismas claves
const base = Object.keys(dicts[LANGS[0]]).sort();
for (const l of LANGS.slice(1)) {
  const keys = Object.keys(dicts[l]).sort();
  const missing = base.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !base.includes(k));
  if (missing.length || extra.length) {
    throw new Error(`${l}.json no coincide con ${LANGS[0]}.json. Faltan: ${missing.join(', ') || '-'} · Sobran: ${extra.join(', ') || '-'}`);
  }
}

const hreflangLinks = [
  ...LANGS.map((l) => `  <link rel="alternate" hreflang="${dicts[l].html_lang}" href="${SITE_URL}/${l}/">`),
  `  <link rel="alternate" hreflang="x-default" href="${SITE_URL}/">`,
].join('\n');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('public', OUT, { recursive: true });

// Íconos de Font Awesome Free (src/icons) → un solo sprite en línea
const ICONS = {
  check: 'check', arrow: 'arrow-right', play: 'play', trophy: 'trophy', memory: 'clock-rotate-left',
  minus: 'minus', globe: 'globe', bullseye: 'bullseye', analysis: 'magnifying-glass-chart',
  list: 'list-check', crosshairs: 'crosshairs', chart: 'chart-line', next: 'rotate-right', steam: 'steam', bars: 'bars',
};
const iconSprite = [
  '  <svg class="sprite" width="0" height="0" aria-hidden="true">',
  '    <!-- Font Awesome Free by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0) -->',
  ...Object.entries(ICONS).map(([id, file]) => {
    const svg = readFileSync(`src/icons/${file}.svg`, 'utf8');
    const viewBox = svg.match(/viewBox="([^"]+)"/)[1];
    const paths = svg.replace(/<!--[\s\S]*?-->/g, '').match(/<path[^>]*\/>/g).join('');
    return `    <symbol id="i-${id}" viewBox="${viewBox}" fill="currentColor">${paths.replace(/\s*fill="[^"]*"/g, '')}</symbol>`;
  }),
  '  </svg>',
].join('\n');

// Versión de estilos y JS según su contenido: si cambian, cambia la URL y ningún caché
// (navegador o Cloudflare) puede servir el archivo viejo con la página nueva.
const assetVersion = (file) => createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 10);
const cssV = assetVersion('public/styles.css');
const jsV = assetVersion('public/main.js');

const used = new Set();
for (const lang of LANGS) {
  const langLinks = LANGS.map((l) => {
    const current = l === lang ? ' aria-current="page"' : '';
    return `        <a href="/${l}/" hreflang="${dicts[l].html_lang}" lang="${dicts[l].html_lang}" data-lang="${l}" title="${dicts[l].lang_name}"${current}>${dicts[l].lang_short}</a>`;
  }).join('\n');

  const vars = {
    ...dicts[lang],
    lang,
    site_url: SITE_URL,
    page_url: `${SITE_URL}/${lang}/`,
    hreflang_links: hreflangLinks,
    lang_links: langLinks,
    icon_sprite: iconSprite,
  };

  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in vars)) throw new Error(`Falta la clave "${key}" para ${lang}`);
    used.add(key);
    return vars[key];
  });

  const versioned = html
    .replace('href="/styles.css"', `href="/styles.css?v=${cssV}"`)
    .replace('src="/main.js"', `src="/main.js?v=${jsV}"`);
  mkdirSync(join(OUT, lang), { recursive: true });
  writeFileSync(join(OUT, lang, 'index.html'), versioned);
}

// ===== Páginas legales (términos y privacidad) =====
// El texto vive en src/legal/es/*.md (Markdown simple: títulos, párrafos, listas, tablas y **negrita**).
// Lo que falta completar va entre corchetes y en mayúscula, por ejemplo [CUIT]: se resalta en la página.
// En producción el build se corta si queda algún dato sin completar, para no publicar un borrador.
const LEGAL = [
  { slug: 'terminos', file: 'terminos.md', description: 'Términos y condiciones de uso de GAMEWISE.' },
  { slug: 'privacidad', file: 'privacidad.md', description: 'Cómo GAMEWISE trata tus datos personales.' },
];
const PLACEHOLDER = /\[[A-ZÁÉÍÓÚÑ][^\]\n]*\]/g;

const escapeHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (t) => escapeHtml(t)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(PLACEHOLDER, (m) => `<mark class="todo">${m}</mark>`);

function markdownToHtml(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  let title = '';
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,3}) (.+)$/);
    if (h) {
      const level = h[1].length;
      if (level === 1) title = h[2];
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      i++; continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const [head, , ...body] = rows;
      out.push('<div class="legal__table"><table>');
      out.push(`<thead><tr>${cells(head).map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead>`);
      out.push(`<tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody>`);
      out.push('</table></div>');
      continue;
    }
    if (/^- /.test(line)) {
      const items = [];
      while (i < lines.length && /^( {2})?- /.test(lines[i])) {
        const nested = lines[i].startsWith('  ');
        const text = lines[i].replace(/^ *- /, '');
        if (nested && items.length) items[items.length - 1].children.push(text);
        else items.push({ text, children: [] });
        i++;
      }
      out.push('<ul>');
      for (const it of items) {
        const sub = it.children.length ? `<ul>${it.children.map((c) => `<li>${inline(c)}</li>`).join('')}</ul>` : '';
        out.push(`<li>${inline(it.text)}${sub}</li>`);
      }
      out.push('</ul>');
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3} |\||- )/.test(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return { title, html: out.map((l) => `      ${l}`).join('\n') };
}

const legalTemplate = readFileSync('src/legal.html', 'utf8');
const pending = [];
for (const [idx, page] of LEGAL.entries()) {
  const md = readFileSync(`src/legal/es/${page.file}`, 'utf8');
  const found = [...new Set(md.match(PLACEHOLDER) || [])];
  if (found.length) pending.push(`${page.file}: ${found.join(', ')}`);
  const { title, html } = markdownToHtml(md);
  const other = LEGAL[(idx + 1) % LEGAL.length];
  const otherTitle = markdownToHtml(readFileSync(`src/legal/es/${other.file}`, 'utf8')).title;
  const vars = {
    title: escapeHtml(title),
    description: page.description,
    page_url: `${SITE_URL}/es/${page.slug}/`,
    robots: found.length ? '  <meta name="robots" content="noindex">' : '',
    draft_notice: found.length
      ? '      <p class="legal__draft">Borrador: los datos resaltados todavía no están completos.</p>'
      : '',
    content: html,
    other_href: `/es/${other.slug}/`,
    other_label: escapeHtml(otherTitle),
  };
  const page_html = legalTemplate
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!(key in vars)) throw new Error(`Falta la clave "${key}" en la página legal ${page.slug}`);
      return vars[key];
    })
    .replace('href="/styles.css"', `href="/styles.css?v=${cssV}"`);
  mkdirSync(join(OUT, 'es', page.slug), { recursive: true });
  writeFileSync(join(OUT, 'es', page.slug, 'index.html'), page_html);
}
if (pending.length) {
  const msg = `Páginas legales con datos sin completar → ${pending.join(' | ')}`;
  if (process.env.VERCEL_ENV === 'production') throw new Error(`${msg}. Completalos antes de publicar en producción.`);
  console.warn(msg);
}

// Claves que ningún texto usa (avisa, no corta el build). Las og_* se usan para la imagen de redes.
const unused = base.filter((k) => !used.has(k) && !k.startsWith('og_line') && k !== 'og_sub' && k !== 'lang_name' && k !== 'lang_short');
if (unused.length) console.warn('Claves sin usar:', unused.join(', '));

// Raíz: normalmente la resuelve middleware.js (redirige por país o por la cookie del selector).
// Este archivo es el respaldo si el middleware no corre: elige por el idioma del navegador.
writeFileSync(join(OUT, 'index.html'), `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>GAMEWISE</title>
  <meta name="robots" content="noindex">
  <link rel="icon" type="image/png" href="/assets/favicon.png">
${hreflangLinks}
  <link rel="stylesheet" href="/styles.css?v=${cssV}">
  <script src="/lang.js"></script>
</head>
<body class="fallback">
  <p>${LANGS.map((l) => `<a href="/${l}/">${dicts[l].lang_name}</a>`).join('')}</p>
</body>
</html>
`);

console.log(`Listo: ${LANGS.map((l) => `/${l}/`).join(' ')} + ${LEGAL.map((p) => `/es/${p.slug}/`).join(' ')} en ${OUT}/ (${readdirSync(OUT).length} entradas)`);
