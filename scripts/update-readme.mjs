import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const readmePath = path.join(root, 'README.md');
const localPostsPath = path.join(root, 'dist', 'api', 'search.json');
const startMarker = '<!--START_SECTION:bmqy-->';
const endMarker = '<!--END_SECTION:bmqy-->';

loadDotEnv();

const source = getOption('--source') || process.env.README_API_URL || getDefaultSource();
const siteUrl = process.env.SITE_URL || 'https://bmqy.net';

function loadDotEnv() {
  const envPath = path.join(root, '.env');
  if (!existsSync(envPath)) return;

  const content = requireTextFile(envPath);
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || match[1] in process.env) continue;

    const value = match[2].trim();
    process.env[match[1]] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
}

function requireTextFile(filePath) {
  return readFileSync(filePath, 'utf8');
}

function getOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function getDefaultSource() {
  if (existsSync(localPostsPath)) return localPostsPath;

  return new URL('/api/search.json', ensureTrailingSlash(process.env.SITE_URL || 'https://bmqy.net')).href;
}

async function loadPosts(sourcePath) {
  if (/^https?:\/\//i.test(sourcePath)) {
    const response = await fetch(sourcePath, {
      headers: { 'User-Agent': 'notion-astro-readme-updater' },
    });

    if (!response.ok) {
      throw new Error(`读取文章 API 失败：HTTP ${response.status}`);
    }

    return response.json();
  }

  const filePath = path.resolve(root, sourcePath);
  return JSON.parse(await readFile(filePath, 'utf8'));
}

function ensureTrailingSlash(value) {
  return value.endsWith('/') ? value : `${value}/`;
}

function comparePosts(left, right) {
  const leftAbbrlink = String(left.abbrlink).trim();
  const rightAbbrlink = String(right.abbrlink).trim();
  const leftNumber = Number(leftAbbrlink);
  const rightNumber = Number(rightAbbrlink);

  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return rightNumber - leftNumber;
  }

  return rightAbbrlink.localeCompare(leftAbbrlink, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

function escapeMarkdownLabel(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]').replace(/\s+/g, ' ').trim();
}

function getPostUrl(abbrlink) {
  return new URL(`${encodeURIComponent(String(abbrlink))}.html`, ensureTrailingSlash(siteUrl)).href;
}

function formatTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

function buildReadmeLinks(posts) {
  return [...posts]
    .sort(comparePosts)
    .map((post) => `[${escapeMarkdownLabel(post.title)}](${getPostUrl(post.abbrlink)})`)
    .join('\n\n');
}

function buildReadmeSection(links) {
  return `${startMarker}\n\n## 博客目录(${formatTimestamp()}更新)\n\n${links}\n\n${endMarker}`;
}

function getMarkerPattern() {
  return new RegExp(`${escapeRegExp(startMarker)}[\\s\\S]*?${escapeRegExp(endMarker)}`);
}

function getExistingSection(readme) {
  return readme.match(getMarkerPattern())?.[0];
}

function getSectionLinks(section) {
  return section
    .split(/\r?\n/)
    .filter((line) => /^\[[\s\S]*\]\([^\s]+\)$/.test(line))
    .join('\n\n');
}

function replaceReadmeSection(readme, section) {
  const markerPattern = getMarkerPattern();
  return markerPattern.test(readme)
    ? readme.replace(markerPattern, section)
    : `${readme.trimEnd()}\n\n${section}\n`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const response = await loadPosts(source);
if (!Array.isArray(response)) {
  throw new Error('文章 API 返回格式无效：顶层必须是数组。');
}

const posts = response
  .map((item) => item?.data)
  .filter((post) => post && typeof post.title === 'string' && post.abbrlink !== undefined && post.abbrlink !== null);

if (posts.length === 0) {
  throw new Error('没有读取到有效文章，已停止更新 README。');
}

const currentReadme = await readFile(readmePath, 'utf8');
const links = buildReadmeLinks(posts);
const existingSection = getExistingSection(currentReadme);
const section = existingSection && getSectionLinks(existingSection) === links
  ? existingSection
  : buildReadmeSection(links);
const nextReadme = replaceReadmeSection(currentReadme, section);

if (nextReadme !== currentReadme) {
  await writeFile(readmePath, nextReadme, 'utf8');
  console.log(`README 文章目录已更新，共 ${posts.length} 篇。来源：${source}`);
} else {
  console.log(`README 文章目录没有变化，共 ${posts.length} 篇。来源：${source}`);
}
