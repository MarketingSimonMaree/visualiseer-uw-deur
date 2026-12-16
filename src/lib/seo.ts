import { VISUALISEER_URL } from '../config'
import type { Product, SeoFaqItem } from '../types/product'

const DEFAULT_HOME_TITLE = 'Deurvisualisator — Simon Maree'
const DEFAULT_HOME_DESCRIPTION =
  'Visualiseer uw nieuwe deur in uw eigen deuropening. Upload een foto, kies een model en kleur, en zie direct hoe het resultaat eruitziet — Deurenspecialist Simon Maree.'

function baseUrl() {
  return VISUALISEER_URL.endsWith('/')
    ? VISUALISEER_URL.slice(0, -1)
    : VISUALISEER_URL
}

export function productCanonicalUrl(productId: string) {
  const url = new URL(`${baseUrl()}/`)
  url.searchParams.set('product', productId)
  return url.toString()
}

export function defaultProductSeo(product: Pick<Product, 'id' | 'naam' | 'collectie'>) {
  const title = `${product.naam} visualiseren in uw woning | Simon Maree`
  const description = `Bekijk hoe de ${product.naam}${
    product.collectie ? ` (${product.collectie})` : ''
  } in uw eigen deuropening past met de deurvisualisator van Deurenspecialist Simon Maree.`
  const h1 = `${product.naam} visualiseren`
  return { title, description, h1 }
}

export function resolveProductSeo(product: Product) {
  const fallback = defaultProductSeo(product)
  return {
    title: product.seoTitle?.trim() || fallback.title,
    description: product.seoDescription?.trim() || fallback.description,
    h1: product.seoH1?.trim() || fallback.h1,
    body: product.seoBody?.trim() || '',
    faq: Array.isArray(product.seoFaq) ? product.seoFaq : [],
  }
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return
  const selector = `meta[${attr}="${key}"]`
  let el = document.head.querySelector(selector) as HTMLMetaElement | null
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel: string, href: string) {
  if (typeof document === 'undefined') return
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

function upsertJsonLd(id: string, data: Record<string, unknown>) {
  if (typeof document === 'undefined') return
  let el = document.getElementById(id) as HTMLScriptElement | null
  if (!el) {
    el = document.createElement('script')
    el.type = 'application/ld+json'
    el.id = id
    document.head.appendChild(el)
  }
  el.textContent = JSON.stringify(data)
}

export function applyHomeSeo(opts?: {
  title?: string
  description?: string
}) {
  const title = opts?.title?.trim() || DEFAULT_HOME_TITLE
  const description = opts?.description?.trim() || DEFAULT_HOME_DESCRIPTION
  const canonical = `${baseUrl()}/`
  document.title = title
  upsertMeta('name', 'description', description)
  upsertMeta('property', 'og:title', title)
  upsertMeta('property', 'og:description', description)
  upsertMeta('property', 'og:url', canonical)
  upsertMeta('property', 'og:type', 'website')
  upsertLink('canonical', canonical)
  upsertJsonLd('sm-seo-jsonld', {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Deurvisualisator Simon Maree',
    url: canonical,
    applicationCategory: 'DesignApplication',
    operatingSystem: 'Web',
    description,
    provider: {
      '@type': 'Organization',
      name: 'Deurenspecialist Simon Maree',
      url: 'https://www.simonmaree.nl/',
    },
  })
}

export function applyProductSeo(product: Product) {
  const seo = resolveProductSeo(product)
  const canonical = productCanonicalUrl(product.id)
  document.title = seo.title
  upsertMeta('name', 'description', seo.description)
  upsertMeta('property', 'og:title', seo.title)
  upsertMeta('property', 'og:description', seo.description)
  upsertMeta('property', 'og:url', canonical)
  upsertMeta('property', 'og:type', 'website')
  if (product.afbeeldingUrl) {
    upsertMeta('property', 'og:image', product.afbeeldingUrl)
  }
  upsertLink('canonical', canonical)

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebPage',
      name: seo.title,
      description: seo.description,
      url: canonical,
      isPartOf: { '@type': 'WebSite', name: 'Deurvisualisator Simon Maree', url: `${baseUrl()}/` },
    },
    {
      '@type': 'Product',
      name: product.naam,
      image: product.afbeeldingUrl,
      description: seo.description,
      brand: { '@type': 'Brand', name: 'Simon Maree' },
      category: product.collectie || undefined,
    },
  ]

  const faq = seo.faq.filter((item: SeoFaqItem) => item.vraag?.trim() && item.antwoord?.trim())
  if (faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faq.map((item) => ({
        '@type': 'Question',
        name: item.vraag,
        acceptedAnswer: { '@type': 'Answer', text: item.antwoord },
      })),
    })
  }

  upsertJsonLd('sm-seo-jsonld', {
    '@context': 'https://schema.org',
    '@graph': graph,
  })

  return seo
}
