import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createHmac, timingSafeEqual } from 'crypto'
import { neon } from '@neondatabase/serverless'

export const config = { maxDuration: 60 }

function bootstrapPassword() {
  return process.env.ADMIN_PASSWORD?.trim() || 'admin1234'
}
function adminSecret() {
  return process.env.ADMIN_SECRET?.trim() || `sm-admin:${bootstrapPassword()}`
}
function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}
function bearerToken(authorization: string | string[] | undefined) {
  const raw = Array.isArray(authorization) ? authorization[0] : authorization
  if (!raw) return undefined
  const m = /^Bearer\s+(.+)$/i.exec(raw.trim())
  return m?.[1]?.trim()
}
function requireAuth(req: VercelRequest) {
  const token = bearerToken(req.headers.authorization)
  if (!token) return false
  const parts = token.split('.')
  if (parts.length !== 4) return false
  const [exp, nonce, username, sig] = parts
  if (!exp || !nonce || !username || !sig) return false
  if (!Number.isFinite(Number(exp)) || Date.now() > Number(exp)) return false
  const payload = `${exp}.${nonce}.${username}`
  const expected = createHmac('sha256', adminSecret()).update(payload).digest('hex')
  return safeEqual(sig, expected)
}

function cronSecret() {
  return process.env.CRON_SECRET?.trim() || ''
}
function requireCronAuth(req: VercelRequest) {
  const token = bearerToken(req.headers.authorization)
  const expected = cronSecret()
  if (!token || !expected) return false
  return safeEqual(token, expected)
}


type DbRow = {
  id: string
  naam: string
  afbeelding_url: string
  pagina_url: string | null
  montagetype: string
  montagetypes: unknown
  materiaal: string
  collectie: string
  kleuren: unknown
  kleur_ids: unknown
  beslag_id?: string | null
  agent_extra?: string | null
  actief: boolean
  updated_at: string | Date | null
}

function parseArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }
  return []
}

function slugifyId(id: string) {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function mapAdmin(row: DbRow) {
  const montagetypes = parseArray(row.montagetypes)
  const types =
    montagetypes.length > 0
      ? montagetypes
      : row.montagetype
        ? [row.montagetype]
        : []
  const kleurIds = parseArray(row.kleur_ids)
  const legacy = parseArray(row.kleuren)
  return {
    id: row.id,
    naam: row.naam,
    afbeeldingUrl: row.afbeelding_url,
    paginaUrl: row.pagina_url ?? '',
    montagetype: types[0] || row.montagetype,
    montagetypes: types,
    materiaal: row.materiaal,
    collectie: row.collectie,
    kleuren: legacy,
    kleurIds: kleurIds.length > 0 ? kleurIds : legacy,
    beslagId: row.beslag_id ?? null,
    agentExtra: row.agent_extra ?? '',
    actief: row.actief !== false,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    seoTitle: row.seo_title ?? '',
    seoDescription: row.seo_description ?? '',
    seoH1: row.seo_h1 ?? '',
    seoBody: row.seo_body ?? '',
    seoFaq: parseFaq(row.seo_faq),
  }
}

const SITEMAP_URL = 'https://www.simonmaree.nl/product-sitemap.xml'
const EXTRA_SLUGS = new Set(['skd-brons-ugp-verticaal-type-1'])
const DEFAULT_KLEUREN = ['RAL 9010', 'RAL 9005', 'RAL 7021']
const CONCEPT_MARKER = '[sitemap-concept]'
const ALLOWED_HOSTS = new Set(['simonmaree.nl', 'www.simonmaree.nl'])

type Sql = ReturnType<typeof neon>

type Candidate = {
  id: string
  naam: string
  afbeeldingUrl: string
  paginaUrl: string
  montagetype: string
  materiaal: string
  collectie: string
  kleuren: string[]
  agentExtra: string
}


function decodeXml(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
}

function decodeHtml(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim()
}

function normalizePaginaUrl(url: string) {
  return url.trim().replace(/\/?$/, '/')
}

function pathSegments(productUrl: string): string[] | null {
  try {
    const u = new URL(productUrl)
    const parts = u.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'producten') return null
    return parts.slice(1)
  } catch {
    return null
  }
}

function isProductPage(segments: string[] | null): segments is string[] {
  if (!segments || segments.length === 0) return false
  if (segments.length === 1 && EXTRA_SLUGS.has(segments[0]!)) return true
  return segments.length === 3
}

function titleFromSlug(slug: string) {
  return slug
    .split('-')
    .map((w) => {
      if (/^(skd|wk|ndb|ugp|dg\d+|cc|ls|vd|hd|vl)\d*$/i.test(w)) return w.toUpperCase()
      if (w.length <= 2) return w.toUpperCase()
      return w.charAt(0).toUpperCase() + w.slice(1)
    })
    .join(' ')
}

function collectieLabel(sub: string, cat: string) {
  const map: Record<string, string> = {
    'steel-look-deuren': 'Steel look',
    'kamerhoge-deuren': 'Kamerhoog',
    'moderne-binnendeuren': 'Modern',
    'eiken-binnendeuren': 'Eiken',
    'aluminium-voordeur': 'Aluminium voordeuren',
    voordeur: 'Voordeuren',
    tuindeuren: 'Tuindeuren',
    'openslaande-garagedeuren': 'Garagedeuren',
    schuifdeuren: 'Schuifdeuren',
    taatsdeuren: 'Taatsdeuren',
    opdekdeuren: 'Opdek',
  }
  if (sub && map[sub]) return map[sub]
  if (cat === 'binnendeuren') return 'Binnendeuren'
  if (cat === 'buitendeuren') return 'Buitendeuren'
  return sub || cat || 'Overig'
}

function inferMateriaal(slug: string, sub: string, hint = '') {
  const s = `${slug} ${sub} ${hint}`.toLowerCase()
  if (s.includes('aluminium')) return 'aluminium'
  if (s.includes('staal') || s.includes('steel') || slug.startsWith('skd-')) return 'staal'
  return 'hout'
}

function inferMontagetype(segments: string[]) {
  const [cat, sub] = segments
  if (cat === 'buitendeuren') {
    if (sub === 'openslaande-garagedeuren') return 'voordeur-met-kozijn'
    return 'voordeur'
  }
  if (sub === 'taatsdeuren') return 'taatsdeur'
  if (sub === 'schuifdeuren') return 'schuifdeur'
  if (sub === 'kamerhoge-deuren') return 'deur-met-kozijn'
  return 'deur-bestaand-kozijn'
}

function inferKleuren(slug: string, naam: string) {
  const s = `${slug} ${naam}`.toLowerCase()
  const found: string[] = []
  const rules: Array<[RegExp, string]> = [
    [/zwart/, 'RAL 9005'],
    [/wit/, 'RAL 9010'],
    [/brons/, 'Brons'],
    [/zilver/, 'Zilver'],
    [/grijs|kwarts-grijs|lichtgrijs|licht-grijs/, 'Grijs'],
    [/blauw/, 'Blauw'],
    [/groen/, 'Groen'],
    [/bruin/, 'Bruin'],
    [/beige/, 'Beige'],
    [/houtlook/, 'Houtlook'],
    [/eiken|afrormosia/, 'Eiken'],
    [/donker-eiken/, 'Donker eiken'],
    [/licht-eiken/, 'Licht eiken'],
  ]
  for (const [re, label] of rules) {
    if (re.test(s) && !found.includes(label)) found.push(label)
  }
  return found.length > 0 ? found : [...DEFAULT_KLEUREN]
}

function metaContent(html: string, property: string) {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`,
    'i',
  )
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`,
    'i',
  )
  return decodeHtml(html.match(re)?.[1] || html.match(re2)?.[1] || '')
}

function extractSpecs(html: string): Record<string, string> {
  const specs: Record<string, string> = {}
  const blocks =
    html.match(
      /blockSpecifications__specification[\s\S]*?blockSpecifications__specificationValue[\s\S]*?<\/div>\s*<\/div>/gi,
    ) ?? []
  for (const block of blocks) {
    const title = block.match(
      /blockSpecifications__specificationTitle[^>]*>\s*([^<]+)/i,
    )?.[1]
    const value = block.match(
      /blockSpecifications__specificationValue[\s\S]*?<div class="text[^"]*">\s*([^<]+)/i,
    )?.[1]
    if (title && value) specs[decodeHtml(title)] = decodeHtml(value)
  }
  return specs
}

function pickUniqueId(
  preferred: string,
  paginaUrl: string,
  existingIds: Set<string>,
  existingUrls: Map<string, string>,
) {
  const byUrl = existingUrls.get(normalizePaginaUrl(paginaUrl))
  if (byUrl) return { id: byUrl, exists: true as const }

  if (!existingIds.has(preferred)) return { id: preferred, exists: false as const }

  let alt = preferred
  try {
    const parts = new URL(paginaUrl).pathname.split('/').filter(Boolean)
    if (parts[0] === 'producten' && parts.length >= 3) {
      alt = parts.slice(1).join('-')
    }
  } catch {
    alt = `${preferred}-${Date.now().toString(36)}`
  }
  if (!existingIds.has(alt)) return { id: alt, exists: false as const }
  return { id: `${alt}-${Date.now().toString(36)}`, exists: false as const }
}

async function loadExisting(sql: Sql) {
  const existingRows = (await sql`
    SELECT id, pagina_url FROM producten
  `) as Array<{ id: string; pagina_url: string | null }>
  const existingIds = new Set(existingRows.map((r) => r.id))
  const existingUrls = new Map<string, string>()
  for (const row of existingRows) {
    if (row.pagina_url) existingUrls.set(normalizePaginaUrl(row.pagina_url), row.id)
  }
  return { existingIds, existingUrls }
}

async function insertConcept(sql: Sql, candidate: Candidate, existingIds: Set<string>, existingUrls: Map<string, string>) {
  const pick = pickUniqueId(
    candidate.id,
    candidate.paginaUrl,
    existingIds,
    existingUrls,
  )
  if (pick.exists) {
    return { status: 'exists' as const, id: pick.id }
  }

  const montagetypes = [candidate.montagetype]
  await sql`
    INSERT INTO producten (
      id, naam, afbeelding_url, pagina_url,
      montagetype, montagetypes, materiaal, collectie, kleuren, kleur_ids,
      beslag_id, agent_extra, actief, updated_at
    ) VALUES (
      ${pick.id},
      ${candidate.naam},
      ${candidate.afbeeldingUrl},
      ${candidate.paginaUrl},
      ${candidate.montagetype},
      ${JSON.stringify(montagetypes)}::jsonb,
      ${candidate.materiaal},
      ${candidate.collectie},
      ${JSON.stringify(candidate.kleuren)}::jsonb,
      ${JSON.stringify([])}::jsonb,
      ${null},
      ${candidate.agentExtra},
      ${false},
      now()
    )
  `
  existingIds.add(pick.id)
  existingUrls.set(candidate.paginaUrl, pick.id)
  return { status: 'added' as const, id: pick.id, candidate }
}

function candidateFromPath(url: string, imageUrl: string, naamHint = '', extra = ''): Candidate | null {
  const segments = pathSegments(url)
  if (!isProductPage(segments)) return null
  if (!imageUrl) return null
  const slug = segments[segments.length - 1]!
  const cat = segments[0] ?? ''
  const sub = segments[1] ?? ''
  const naam = naamHint.trim() || titleFromSlug(slug)
  return {
    id: slug,
    naam,
    afbeeldingUrl: imageUrl,
    paginaUrl: normalizePaginaUrl(url),
    montagetype: inferMontagetype(segments),
    materiaal: inferMateriaal(slug, sub, extra),
    collectie: collectieLabel(sub, cat),
    kleuren: inferKleuren(slug, naam),
    agentExtra: `${CONCEPT_MARKER} ${extra}`.trim(),
  }
}

async function scrapeProductUrl(pageUrl: string): Promise<Candidate> {
  let parsed: URL
  try {
    parsed = new URL(pageUrl.trim())
  } catch {
    throw Object.assign(new Error('Ongeldige URL'), { statusCode: 400 })
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw Object.assign(new Error('Alleen simonmaree.nl product-URL’s zijn toegestaan'), {
      statusCode: 400,
    })
  }
  if (!parsed.pathname.includes('/producten/')) {
    throw Object.assign(new Error('URL lijkt geen productpagina (/producten/…)'), {
      statusCode: 400,
    })
  }

  const res = await fetch(parsed.toString(), {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': 'SimonMareeVisualiseerBot/1.0 (+product-import)',
    },
  })
  if (!res.ok) throw new Error(`Productpagina HTTP ${res.status}`)
  const html = await res.text()

  const canonical =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] ||
    metaContent(html, 'og:url') ||
    parsed.toString()
  const naam =
    metaContent(html, 'og:title') ||
    decodeHtml(
      html.match(/heroProduct__title[^>]*>\s*([^<]+)/i)?.[1] ||
        html.match(/<h1[^>]*>\s*([^<]+)/i)?.[1] ||
        '',
    ) ||
    titleFromSlug((() => {
      const segs = pathSegments(canonical)
      return segs && segs.length > 0 ? segs[segs.length - 1]! : 'product'
    })())
  const image =
    metaContent(html, 'og:image') ||
    html.match(
      /https:\/\/www\.simonmaree\.nl\/app\/uploads\/images\/producten\/[^"'\s>]+\.(?:jpg|jpeg|png|webp)/i,
    )?.[0] ||
    ''
  const description = metaContent(html, 'og:description') || metaContent(html, 'description')
  const subtitle = decodeHtml(
    html.match(/heroProduct__subtitle[^>]*>\s*([^<]+)/i)?.[1] || '',
  )
  const specs = extractSpecs(html)
  const specLines = Object.entries(specs)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ')
  const materiaalHint = specs.Materiaalsoort || specs.Merk || ''

  const notes = [
    CONCEPT_MARKER,
    'Handmatig gescrapet vanaf productpagina; nog controleren (montage, kleuren, beslag).',
    subtitle ? `Ondertitel: ${subtitle}` : '',
    description ? `Beschrijving: ${description}` : '',
    specLines ? `Specs: ${specLines}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const candidate = candidateFromPath(canonical, image, naam, notes)
  if (!candidate) {
    throw Object.assign(
      new Error('Kon geen product afleiden uit deze URL (verwacht /producten/cat/sub/slug/)'),
      { statusCode: 400 },
    )
  }
  candidate.materiaal = inferMateriaal(candidate.id, '', materiaalHint || notes)
  candidate.agentExtra = notes
  return candidate
}

async function runSitemapConceptImport(sql: Sql) {
  const res = await fetch(SITEMAP_URL, {
    headers: { Accept: 'application/xml,text/xml,*/*' },
  })
  if (!res.ok) throw new Error(`Sitemap HTTP ${res.status}`)
  const xml = await res.text()
  const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) ?? []
  const entries = urlBlocks.map((block) => {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1]
    if (!loc) return null
    const images = [...block.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) =>
      decodeXml(m[1]!),
    )
    return { url: decodeXml(loc), images }
  }).filter(Boolean) as Array<{ url: string; images: string[] }>

  const { existingIds, existingUrls } = await loadExisting(sql)
  const added: Array<{ id: string; naam: string; paginaUrl: string }> = []
  let skippedExisting = 0
  let candidates = 0
  const errors: Array<{ id: string; error: string }> = []

  for (const entry of entries) {
    const base = candidateFromPath(
      entry.url,
      entry.images[0] || '',
      '',
      `${CONCEPT_MARKER} Automatisch uit product-sitemap; nog controleren (montage, kleuren, beslag).`,
    )
    if (!base) continue
    candidates += 1
    try {
      const result = await insertConcept(sql, base, existingIds, existingUrls)
      if (result.status === 'exists') skippedExisting += 1
      else {
        added.push({
          id: result.id,
          naam: result.candidate!.naam,
          paginaUrl: result.candidate!.paginaUrl,
        })
      }
    } catch (err) {
      errors.push({
        id: base.id,
        error: err instanceof Error ? err.message : 'Insert mislukt',
      })
    }
  }

  return {
    mode: 'sitemap' as const,
    scanned: entries.length,
    candidates,
    added: added.length,
    skippedExisting,
    errors: errors.length,
    addedProducts: added.slice(0, 50),
    errorSamples: errors.slice(0, 10),
  }
}



async function ensureProductSeoColumns(sql: ReturnType<typeof neon>) {
  await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_title TEXT`
  await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_description TEXT`
  await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_h1 TEXT`
  await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_body TEXT`
  await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_faq JSONB NOT NULL DEFAULT '[]'::jsonb`
}

function parseFaq(value: unknown): Array<{ vraag: string; antwoord: string }> {
  let raw: unknown = value
  if (typeof value === 'string') {
    try { raw = JSON.parse(value) } catch { raw = [] }
  }
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      return {
        vraag: String(row.vraag ?? '').trim(),
        antwoord: String(row.antwoord ?? '').trim(),
      }
    })
    .filter((item) => item.vraag && item.antwoord)
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    res.status(500).json({ error: 'DATABASE_URL ontbreekt' })
    return
  }

  const sql = neon(databaseUrl)
  await ensureProductSeoColumns(sql)
  const queryAction = String(
    (Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action) || '',
  ).trim()
  const bodyEarly =
    req.method === 'POST' || req.method === 'PATCH'
      ? ((typeof req.body === 'string'
          ? JSON.parse(req.body || '{}')
          : req.body ?? {}) as Record<string, unknown>)
      : {}
  const importAction = String(bodyEarly.action || queryAction || '').trim()
  const isCron = requireCronAuth(req)
  const isAdmin = requireAuth(req)

  try {
    // Sitemap-crawl: cron-secret of admin; URL-scrape: alleen admin
    if (importAction === 'sitemap' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isCron && !isAdmin) {
        res.status(401).json({ error: 'Niet geautoriseerd' })
        return
      }
      const result = await runSitemapConceptImport(sql)
      res.status(200).json({ ok: true, ...result })
      return
    }

    if (importAction === 'scrape' && req.method === 'POST') {
      if (!isAdmin) {
        res.status(401).json({ error: 'Niet ingelogd' })
        return
      }
      const url = String(bodyEarly.url || '').trim()
      if (!url) {
        res.status(400).json({ error: 'URL is verplicht' })
        return
      }
      const candidate = await scrapeProductUrl(url)
      const { existingIds, existingUrls } = await loadExisting(sql)
      const result = await insertConcept(sql, candidate, existingIds, existingUrls)
      if (result.status === 'exists') {
        const rows = await sql`
          SELECT id, naam, afbeelding_url, pagina_url, montagetype, montagetypes,
                 materiaal, collectie, kleuren, kleur_ids, beslag_id, agent_extra,
                 actief, updated_at
          FROM producten WHERE id = ${result.id} LIMIT 1
        `
        res.status(200).json({
          ok: true,
          mode: 'scrape',
          status: 'exists',
          message: 'Dit product stond al in de database.',
          product: mapAdmin((rows as DbRow[])[0]!),
        })
        return
      }
      const rows = await sql`
        SELECT id, naam, afbeelding_url, pagina_url, montagetype, montagetypes,
               materiaal, collectie, kleuren, kleur_ids, beslag_id, agent_extra,
               actief, updated_at, seo_title, seo_description, seo_h1, seo_body, seo_faq
        FROM producten WHERE id = ${result.id} LIMIT 1
      `
      res.status(200).json({
        ok: true,
        mode: 'scrape',
        status: 'added',
        message: 'Productpagina gescrapet en als concept toegevoegd.',
        product: mapAdmin((rows as DbRow[])[0]!),
        scraped: {
          naam: candidate.naam,
          afbeeldingUrl: candidate.afbeeldingUrl,
          paginaUrl: candidate.paginaUrl,
          collectie: candidate.collectie,
          montagetype: candidate.montagetype,
          materiaal: candidate.materiaal,
        },
      })
      return
    }

    if (!isAdmin) {
      res.status(401).json({ error: 'Niet ingelogd' })
      return
    }

    if (req.method === 'GET') {
      const rows = await sql`
        SELECT id, naam, afbeelding_url, pagina_url, montagetype, montagetypes,
               materiaal, collectie, kleuren, kleur_ids, beslag_id, agent_extra,
               actief, updated_at, seo_title, seo_description, seo_h1, seo_body, seo_faq
        FROM producten
        ORDER BY actief DESC, collectie ASC, naam ASC
      `
      res.status(200).json({ producten: (rows as DbRow[]).map(mapAdmin) })
      return
    }

    if (req.method === 'POST' || req.method === 'PATCH') {
      const body = (typeof req.body === 'string'
        ? JSON.parse(req.body || '{}')
        : req.body ?? {}) as Record<string, unknown>
      const id = slugifyId(String(body.id ?? ''))
      if (!id) {
        res.status(400).json({ error: 'id is verplicht' })
        return
      }

      if (req.method === 'PATCH') {
        const existing = await sql`
          SELECT id, naam, afbeelding_url, pagina_url, montagetype, montagetypes,
                 materiaal, collectie, kleuren, kleur_ids, beslag_id, agent_extra,
                 actief, updated_at
          FROM producten WHERE id = ${id} LIMIT 1
        `
        const row = (existing as DbRow[])[0]
        if (!row) {
          res.status(404).json({ error: 'Product niet gevonden' })
          return
        }
        const mapped = mapAdmin(row)
        body.naam = body.naam ?? mapped.naam
        body.afbeeldingUrl = body.afbeeldingUrl ?? mapped.afbeeldingUrl
        body.paginaUrl = body.paginaUrl ?? mapped.paginaUrl
        body.montagetypes = body.montagetypes ?? mapped.montagetypes
        body.materiaal = body.materiaal ?? mapped.materiaal
        body.collectie = body.collectie ?? mapped.collectie
        body.kleurIds = body.kleurIds ?? mapped.kleurIds
        body.beslagId = body.beslagId ?? mapped.beslagId
        body.agentExtra = body.agentExtra ?? mapped.agentExtra
        body.actief = body.actief ?? mapped.actief
        body.seoTitle = body.seoTitle ?? mapped.seoTitle
        body.seoDescription = body.seoDescription ?? mapped.seoDescription
        body.seoH1 = body.seoH1 ?? mapped.seoH1
        body.seoBody = body.seoBody ?? mapped.seoBody
        body.seoFaq = body.seoFaq ?? mapped.seoFaq
      }

      const naam = String(body.naam ?? '').trim()
      const afbeeldingUrl = String(body.afbeeldingUrl ?? '').trim()
      if (!naam || !afbeeldingUrl) {
        res.status(400).json({ error: 'Naam en afbeelding-URL zijn verplicht' })
        return
      }

      const paginaUrl =
        String(body.paginaUrl ?? '').trim() ||
        `https://www.simonmaree.nl/producten/${id}/`
      const montagetypes = Array.isArray(body.montagetypes)
        ? body.montagetypes.map(String)
        : [String(body.montagetype ?? 'deur-bestaand-kozijn')]
      if (montagetypes.length === 0) {
        res.status(400).json({ error: 'Kies minstens één montagetype' })
        return
      }
      const materiaal = String(body.materiaal ?? 'hout')
      const collectie = String(body.collectie ?? 'Overig').trim() || 'Overig'
      const kleurIds = Array.isArray(body.kleurIds)
        ? body.kleurIds.map(String)
        : Array.isArray(body.kleuren)
          ? body.kleuren.map(String)
          : []
      const beslagId =
        body.beslagId === null || body.beslagId === ''
          ? null
          : String(body.beslagId ?? '') || null
      const agentExtra = String(body.agentExtra ?? '')
      const actief = body.actief !== false
      const primary = montagetypes[0]!
      const seoTitle = String(body.seoTitle ?? '').trim()
      const seoDescription = String(body.seoDescription ?? '').trim()
      const seoH1 = String(body.seoH1 ?? '').trim()
      const seoBody = String(body.seoBody ?? '').trim()
      const seoFaq = parseFaq(body.seoFaq)

      await sql`
        INSERT INTO producten (
          id, naam, afbeelding_url, pagina_url,
          montagetype, montagetypes, materiaal, collectie, kleuren, kleur_ids,
          beslag_id, agent_extra, actief, updated_at,
          seo_title, seo_description, seo_h1, seo_body, seo_faq
        ) VALUES (
          ${id}, ${naam}, ${afbeeldingUrl}, ${paginaUrl},
          ${primary}, ${JSON.stringify(montagetypes)}::jsonb, ${materiaal}, ${collectie},
          ${JSON.stringify(kleurIds)}::jsonb, ${JSON.stringify(kleurIds)}::jsonb,
          ${beslagId}, ${agentExtra}, ${actief}, now(),
          ${seoTitle || null}, ${seoDescription || null}, ${seoH1 || null}, ${seoBody || null},
          ${JSON.stringify(seoFaq)}::jsonb
        )
        ON CONFLICT (id) DO UPDATE SET
          naam = EXCLUDED.naam,
          afbeelding_url = EXCLUDED.afbeelding_url,
          pagina_url = EXCLUDED.pagina_url,
          montagetype = EXCLUDED.montagetype,
          montagetypes = EXCLUDED.montagetypes,
          materiaal = EXCLUDED.materiaal,
          collectie = EXCLUDED.collectie,
          kleuren = EXCLUDED.kleuren,
          kleur_ids = EXCLUDED.kleur_ids,
          beslag_id = EXCLUDED.beslag_id,
          agent_extra = EXCLUDED.agent_extra,
          actief = EXCLUDED.actief,
          seo_title = EXCLUDED.seo_title,
          seo_description = EXCLUDED.seo_description,
          seo_h1 = EXCLUDED.seo_h1,
          seo_body = EXCLUDED.seo_body,
          seo_faq = EXCLUDED.seo_faq,
          updated_at = now()
      `

      const rows = await sql`
        SELECT id, naam, afbeelding_url, pagina_url, montagetype, montagetypes,
               materiaal, collectie, kleuren, kleur_ids, beslag_id, agent_extra,
               actief, updated_at, seo_title, seo_description, seo_h1, seo_body, seo_faq
        FROM producten WHERE id = ${id} LIMIT 1
      `
      res.status(200).json({ product: mapAdmin((rows as DbRow[])[0]!) })
      return
    }

    res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/admin-producten]', err)
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Beheeractie mislukt',
    })
  }
}
