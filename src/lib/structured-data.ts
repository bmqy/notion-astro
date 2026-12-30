import type { BlogPost } from '@/lib/content';
import { getCategoryPath, getPostPath } from '@/lib/posts';
import { site } from '@/lib/site';

export type JsonLd = Record<string, unknown>;

function absoluteUrl(value: string) {
  return new URL(value, site.url).toString();
}

function personSchema(): JsonLd {
  const sameAs = [site.contact.github, site.contact.telegram].filter((value): value is string => Boolean(value));

  return {
    '@type': 'Person',
    name: site.authorName,
    description: site.authorBio,
    url: absoluteUrl('/about/'),
    image: absoluteUrl(site.logo),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

export function buildWebsiteJsonLd(): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site.title,
    url: absoluteUrl('/'),
    description: site.description,
    inLanguage: 'zh-CN',
    author: personSchema(),
  };
}

export function buildPersonJsonLd(): JsonLd {
  return {
    '@context': 'https://schema.org',
    ...personSchema(),
  };
}

export function buildProfilePageJsonLd(): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: absoluteUrl('/about/'),
    inLanguage: 'zh-CN',
    mainEntity: personSchema(),
  };
}

export function buildBlogPostingJsonLd(post: BlogPost): JsonLd {
  const url = absoluteUrl(getPostPath(post.data.abbrlink));
  const description = post.data.seoDescription || post.data.summary || post.data.title;

  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.data.title,
    description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    datePublished: post.data.date.toISOString(),
    dateModified: (post.data.updatedAt ?? post.data.date).toISOString(),
    inLanguage: 'zh-CN',
    author: personSchema(),
    publisher: {
      '@type': 'Organization',
      name: site.title,
      url: absoluteUrl('/'),
      logo: { '@type': 'ImageObject', url: absoluteUrl(site.logo) },
    },
    ...(post.data.cover ? { image: [absoluteUrl(post.data.cover)] } : {}),
    articleSection: post.data.category,
    ...(post.data.tags.length > 0 ? { keywords: post.data.tags.join(', ') } : {}),
  };
}

export function buildBreadcrumbJsonLd(items: { name: string; path: string }[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function buildPostWebPageJsonLd(post: BlogPost): JsonLd {
  const url = absoluteUrl(getPostPath(post.data.abbrlink));

  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': url,
    url,
    name: post.data.title,
    description: post.data.seoDescription || post.data.summary || post.data.title,
    inLanguage: 'zh-CN',
    isPartOf: { '@type': 'WebSite', name: site.title, url: absoluteUrl('/') },
  };
}

export function buildPostBreadcrumbJsonLd(post: BlogPost): JsonLd {
  return buildBreadcrumbJsonLd([
    { name: '首页', path: '/' },
    { name: post.data.category, path: getCategoryPath(post.data.category) },
    { name: post.data.title, path: getPostPath(post.data.abbrlink) },
  ]);
}
