// Gera os cartões de atividade do README com dados públicos do GitHub.
import { readFileSync, writeFileSync } from 'node:fs';

const LOGIN = process.env.PROFILE_LOGIN ?? 'latariaio';
const TOKEN = process.env.GITHUB_TOKEN;
const WIDTH = 420;
const HEIGHT = 300;
const MAX_LANGUAGES = 4;

const COLORS = {
  cream: '#F7EFE0',
  pink: '#E91E7A',
  mustard: '#F2B705',
  teal: '#0E7C86',
  black: '#141414',
};
// Uma cor por linguagem, da mais usada para a menos usada; a última é a de "outras".
const LANGUAGE_COLORS = [COLORS.pink, COLORS.mustard, COLORS.teal, COLORS.cream, '#8A867E'];

const TEXTS = {
  en: {
    locale: 'en-US',
    activity: 'Contributions in the last year',
    total: 'Total',
    activeDays: 'Active days',
    pullRequests: 'Pull requests',
    languages: 'Languages in the last year',
    scope: 'By code size, in public repositories',
    other: 'Other',
    updated: 'Updated',
  },
  pt: {
    locale: 'pt-BR',
    activity: 'Contribuições no último ano',
    total: 'Total',
    activeDays: 'Dias ativos',
    pullRequests: 'Pull requests',
    languages: 'Linguagens no último ano',
    scope: 'Por volume de código, em repos públicos',
    other: 'Outras',
    updated: 'Atualizado em',
  },
};

const QUERY = `query ($login: String!) {
  user(login: $login) {
    contributionsCollection {
      totalPullRequestContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { contributionCount } }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        name
        pushedAt
        languages(first: 20) { edges { size node { name } } }
      }
    }
  }
}`;

async function fetchProfile() {
  // PROFILE_DATA permite testar o desenho sem chamar a API.
  if (process.env.PROFILE_DATA) return JSON.parse(readFileSync(process.env.PROFILE_DATA, 'utf8'));
  if (!TOKEN) throw new Error('GITHUB_TOKEN não definido');

  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });
  if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
  const { data, errors } = await response.json();
  if (errors) throw new Error(errors.map((error) => error.message).join('; '));
  return data.user;
}

function summarizeLanguages(repositories) {
  const oneYearAgo = Date.now() - 365 * 24 * 60 * 60 * 1000;
  const totals = new Map();
  for (const repository of repositories) {
    if (repository.name === LOGIN || Date.parse(repository.pushedAt) < oneYearAgo) continue;
    for (const { size, node } of repository.languages.edges) {
      const current = totals.get(node.name) ?? { name: node.name, size: 0 };
      current.size += size;
      totals.set(node.name, current);
    }
  }
  const sorted = [...totals.values()].sort((a, b) => b.size - a.size);
  const totalSize = sorted.reduce((sum, language) => sum + language.size, 0);
  const top = sorted.slice(0, MAX_LANGUAGES);
  const rest = totalSize - top.reduce((sum, language) => sum + language.size, 0);
  if (rest > 0) top.push({ name: null, size: rest });
  return top.map((language, index) => ({ ...language, color: LANGUAGE_COLORS[index], share: language.size / totalSize }));
}

const escapeXml = (value) =>
  String(value).replace(/[<>&"]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[char]);

// As fontes vão embutidas porque o GitHub bloqueia fontes externas em SVG.
const readFont = (name) => readFileSync(new URL(`./fonts/${name}.woff2`, import.meta.url)).toString('base64');
const monoFont = readFont('GeistMono-Medium');
const sansFont = readFont('Geist-SemiBold');

function renderCard(label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeXml(label)}">
<style>@font-face{font-family:GM;src:url(data:font/woff2;base64,${monoFont})}@font-face{font-family:GS;src:url(data:font/woff2;base64,${sansFont})}text{font-family:GS,sans-serif;fill:${COLORS.cream}}.muted{font-family:GM,monospace;fill-opacity:.75;font-size:12px}.title{font-size:19px;letter-spacing:-.4px;fill:${COLORS.mustard}}.value{font-size:34px;letter-spacing:-1px}.item{font-size:15px}</style>
<rect x="1" y="1" width="${WIDTH - 2}" height="${HEIGHT - 2}" rx="20" fill="${COLORS.black}" stroke="${COLORS.teal}" stroke-width="2"/>
<text class="title" x="24" y="36">${escapeXml(label)}</text>
${body}
</svg>
`;
}

function renderActivity(collection, text) {
  const { totalContributions, weeks } = collection.contributionCalendar;
  const weekly = weeks.map((week) => week.contributionDays.reduce((sum, day) => sum + day.contributionCount, 0));
  const activeDays = weeks.flatMap((week) => week.contributionDays).filter((day) => day.contributionCount > 0).length;
  const peak = Math.max(...weekly, 1);
  const barStep = 372 / weekly.length;

  const values = [
    [text.total, totalContributions],
    [text.activeDays, activeDays],
    [text.pullRequests, collection.totalPullRequestContributions],
  ]
    .map(
      ([name, value], index) =>
        `<text class="value" x="${24 + index * 128}" y="82">${value.toLocaleString(text.locale)}</text><text class="muted" x="${24 + index * 128}" y="102">${name}</text>`,
    )
    .join('');

  // Uma barra por semana, da mais antiga para a mais recente.
  const bars = weekly
    .map((count, index) => {
      const height = count === 0 ? 2 : Math.max(4, Math.round((count / peak) * 130));
      const color = count === 0 ? COLORS.teal : COLORS.pink;
      return `<rect x="${(24 + index * barStep).toFixed(1)}" y="${264 - height}" width="${(barStep - 2).toFixed(1)}" height="${height}" rx="1.5" fill="${color}"/>`;
    })
    .join('');

  return renderCard(text.activity, values + bars);
}

function renderLanguages(languages, text) {
  let offset = 24;
  const segments = languages
    .map(({ share, color }) => {
      const segment = `<rect x="${offset.toFixed(1)}" y="58" width="${(share * 372).toFixed(1)}" height="12" fill="${color}"/>`;
      offset += share * 372;
      return segment;
    })
    .join('');

  const rows = languages
    .map(({ name, share, color }, index) => {
      const y = 106 + index * 31;
      const percent = share.toLocaleString(text.locale, { style: 'percent', maximumFractionDigits: 1 });
      return `<rect x="24" y="${y - 11}" width="12" height="12" rx="4" fill="${color}"/><text class="item" x="46" y="${y}">${escapeXml(name ?? text.other)}</text><text class="item" x="396" y="${y}" text-anchor="end">${percent}</text>`;
    })
    .join('');

  const date = new Date().toLocaleDateString(text.locale, { timeZone: 'America/Belem', dateStyle: 'medium' });
  const footer = `<text class="muted" x="24" y="262">${text.scope}</text><text class="muted" x="24" y="280">${text.updated} ${date}</text>`;
  return renderCard(text.languages, segments + rows + footer);
}

const profile = await fetchProfile();
const languages = summarizeLanguages(profile.repositories.nodes);
if (languages.length === 0) throw new Error('Nenhuma linguagem encontrada nos repositórios públicos');

for (const [language, text] of Object.entries(TEXTS)) {
  const target = (name) => new URL(`../assets/${name}-${language}.svg`, import.meta.url);
  writeFileSync(target('activity'), renderActivity(profile.contributionsCollection, text));
  writeFileSync(target('languages'), renderLanguages(languages, text));
}
