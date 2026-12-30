import type {
    BlockObjectResponse,
    ListBlockChildrenResponse,
    PageObjectResponse,
    QueryDataSourceResponse,
    RichTextItemResponse,
} from '@notionhq/client/build/src/api-endpoints';

export type NotionPage = Extract<QueryDataSourceResponse['results'][number], PageObjectResponse>;
export type NotionBlock = Extract<ListBlockChildrenResponse['results'][number], BlockObjectResponse>;

export function plainText(richText: RichTextItemResponse[] = []) {
  return richText.map((item) => item.plain_text).join('');
}

export function richTextToHtml(richText: RichTextItemResponse[] = []) {
  return richText.map(renderRichText).join('');
}

export function renderBlocks(blocks: NotionBlock[]) {
  return blocks.map(renderBlock).join('\n');
}

function renderBlock(block: NotionBlock) {
  switch (block.type) {
    case 'paragraph': {
      const html = richTextToHtml(block.paragraph.rich_text);
      return html ? `<p>${html}</p>` : '';
    }
    case 'heading_1':
      return `<h1>${richTextToHtml(block.heading_1.rich_text)}</h1>`;
    case 'heading_2':
      return `<h2>${richTextToHtml(block.heading_2.rich_text)}</h2>`;
    case 'heading_3':
      return `<h3>${richTextToHtml(block.heading_3.rich_text)}</h3>`;
    case 'bulleted_list_item':
      return `<ul><li>${richTextToHtml(block.bulleted_list_item.rich_text)}</li></ul>`;
    case 'numbered_list_item':
      return `<ol><li>${richTextToHtml(block.numbered_list_item.rich_text)}</li></ol>`;
    case 'to_do':
      return `<label class="notion-todo"><input type="checkbox" ${block.to_do.checked ? 'checked' : ''} disabled /> ${richTextToHtml(block.to_do.rich_text)}</label>`;
    case 'toggle':
      return `<details><summary>${richTextToHtml(block.toggle.rich_text)}</summary></details>`;
    case 'quote':
      return `<blockquote>${richTextToHtml(block.quote.rich_text)}</blockquote>`;
    case 'callout':
      return `<aside class="notion-callout">${block.callout.icon?.type === 'emoji' ? `<span>${escapeHtml(block.callout.icon.emoji)}</span>` : ''}<div>${richTextToHtml(block.callout.rich_text)}</div></aside>`;
    case 'code':
      return `<pre><code class="language-${escapeAttribute(block.code.language)}">${escapeHtml(plainText(block.code.rich_text))}</code></pre>`;
    case 'divider':
      return '<hr />';
    case 'image': {
      const src = block.image.type === 'external' ? block.image.external.url : block.image.file.url;
      const caption = plainText(block.image.caption);
      return `<figure><img src="${escapeAttribute(src)}" alt="${escapeAttribute(caption)}" loading="lazy" />${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`;
    }
    case 'bookmark':
      return `<p><a href="${escapeAttribute(block.bookmark.url)}" target="_blank" rel="noreferrer">${escapeHtml(block.bookmark.url)}</a></p>`;
    case 'embed':
      return `<p><a href="${escapeAttribute(block.embed.url)}" target="_blank" rel="noreferrer">${escapeHtml(block.embed.url)}</a></p>`;
    case 'equation':
      return `<p class="notion-equation">${escapeHtml(block.equation.expression)}</p>`;
    case 'table':
      return '<p class="notion-unsupported">暂未渲染 table block</p>';
    default:
      return `<p class="notion-unsupported">暂未渲染 ${escapeHtml(block.type)} block</p>`;
  }
}

function renderRichText(item: RichTextItemResponse) {
  let html = escapeHtml(item.plain_text);

  if (item.href) {
    html = `<a href="${escapeAttribute(item.href)}" target="_blank" rel="noreferrer">${html}</a>`;
  }
  if (item.annotations.code) html = `<code>${html}</code>`;
  if (item.annotations.bold) html = `<strong>${html}</strong>`;
  if (item.annotations.italic) html = `<em>${html}</em>`;
  if (item.annotations.strikethrough) html = `<s>${html}</s>`;
  if (item.annotations.underline) html = `<u>${html}</u>`;

  return html;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replaceAll('`', '&#96;');
}
