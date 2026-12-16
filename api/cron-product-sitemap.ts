import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createHmac, timingSafeEqual } from 'crypto'
import { neon } from '@neondatabase/serverless'

export const config = { maxDuration: 60 }

const SITEMAP_URL = 'https://www.simonmaree.nl/product-sitemap.xml'
const EXTRA_SLUGS = new Set(['skd-brons-ugp-verticaal-type-1'])
const DEFAULT_KLEUREN = ['RAL 9010', 'RAL 9005', 'RAL 7021']
const CONCEPT_MARKER = '[sitemap-concept]'

type SitemapEntry = { url: string; images: string[] }

type Candidate = {
  id: string
  naam: string
  afbeeldingUrl: string
  paginaUrl: string
  montagetype: string
  materiaal: string
  collectie: string
  kleuren: string[]
}

function bootstrapPassword() {
  return process.env.ADMIN_PASSWORD?.trim() || 'admin1234'
}
function adminSecret() {
  return process.env.ADMIN_SECRET?.trim() || `sm-admin:${bootstrapPassword()}`
}
function cronSecret() {
  return process.env.CRON_SECRET?.trim() || ''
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

function requireCronOrAdmin(req: VercelRequest) {
  const token = bearerToken(req.headers.authorization)
  if (!token) return false

  const expectedCron = cronSecret()
  if (expectedCron && safeEqual(token, expectedCron)) return true

  // Admin JWT (zelfde formaat als overige admin-API’s)
  const parts = token.split('.')
  if (parts.length !== 4) return false
  const [exp, nonce, username, sig] = parts
  if (!exp || !nonce || !username || !sig) return false
  if (!Number.isFinite(Number(exp)) || Date.now() > Number(exp)) return false
  const payload = `${exp}.${nonce}.${username}`
  const expected = createHmac('sha256', adminSecret()).update(payload).digest('hex')
  return safeEqual(sig, expected)
}

function decodeXml(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
}

function parseSitemap(xml: string): SitemapEntry[] {
  const entries: SitemapEntry[] = []
  const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) ?? []
  for (const block of urlBlocks) {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1]
    if (!loc) continue
    const images = [...block.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map(
      (m) => decodeXml(m[1]!),
    )
    entries.push({ url: decodeXml(loc), images })
  }
  return entries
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
  // /producten/{cat}/{sub}/{slug}/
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

function inferMateriaal(slug: string, sub: string) {
  if (sub === 'aluminium-voordeur' || slug.includes('aluminium')) return 'aluminium'
  if (sub === 'steel-look-deuren' || slug.startsWith('skd-')) return 'staal'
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

function normalizePaginaUrl(url: string) {
  return url.trim().replace(/\/?$/, '/')
}

function toCandidate(entry: SitemapEntry): Candidate | null {
  const segments = pathSegments(entry.url)
  if (!isProductPage(segments)) return null
  if (!entry.images[0]) return null

  const slug = segments[segments.length - 1]!
  const cat = segments[0] ?? ''
  const sub = segments[1] ?? ''
  const naam = titleFromSlug(slug)

  return {
    id: slug,
    naam,
    afbeeldingUrl: entry.images[0],
    paginaUrl: normalizePaginaUrl(entry.url),
    montagetype: inferMontagetype(segments),
    materiaal: inferMateriaal(slug, sub),
    collectie: collectieLabel(sub, cat),
    kleuren: inferKleuren(slug, naam),
  }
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

  // Id bezet door ander product → langere id uit pad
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

async function runSitemapConceptImport(sql: ReturnType<typeof neon>) {
  const res = await fetch(SITEMAP_URL, {
    headers: { Accept: 'application/xml,text/xml,*/*' },
  })
  if (!res.ok) throw new Error(`Sitemap HTTP ${res.status}`)
  const xml = await res.text()
  const entries = parseSitemap(xml)
  const candidates = entries.map(toCandidate).filter((c): c is Candidate => Boolean(c))

  const existingRows = (await sql`
    SELECT id, pagina_url FROM producten
  `) as Array<{ id: string; pagina_url: string | null }>

  const existingIds = new Set(existingRows.map((r) => r.id))
  const existingUrls = new Map<string, string>()
  for (const row of existingRows) {
    if (row.pagina_url) {
      existingUrls.set(normalizePaginaUrl(row.pagina_url), row.id)
    }
  }

  const added: Array<{ id: string; naam: string; paginaUrl: string }> = []
  const skippedExisting: string[] = []
  const errors: Array<{ id: string; error: string }> = []

  for (const candidate of candidates) {
    const pick = pickUniqueId(
      candidate.id,
      candidate.paginaUrl,
      existingIds,
      existingUrls,
    )
    if (pick.exists) {
      skippedExisting.push(pick.id)
      continue
    }

    const montagetypes = [candidate.montagetype]
    const agentExtra = `${CONCEPT_MARKER} Automatisch uit product-sitemap; nog controleren (montage, kleuren, beslag).`

    try {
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
          ${agentExtra},
          ${false},
          now()
        )
        ON CONFLICT (id) DO NOTHING
      `
      // pagina_url unique: als die botst, alsnog skippen
      existingIds.add(pick.id)
      existingUrls.set(candidate.paginaUrl, pick.id)
      added.push({
        id: pick.id,
        naam: candidate.naam,
        paginaUrl: candidate.paginaUrl,
      })
    } catch (err) {
      errors.push({
        id: pick.id,
        error: err instanceof Error ? err.message : 'Insert mislukt',
      })
    }
  }

  return {
    sitemapUrl: SITEMAP_URL,
    scanned: entries.length,
    candidates: candidates.length,
    added: added.length,
    skippedExisting: skippedExisting.length,
    errors: errors.length,
    addedProducts: added.slice(0, 50),
    errorSamples: errors.slice(0, 10),
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  if (!requireCronOrAdmin(req)) {
    res.status(401).json({ error: 'Niet geautoriseerd' })
    return
  }

  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    res.status(500).json({ error: 'DATABASE_URL ontbreekt' })
    return
  }

  try {
    const sql = neon(databaseUrl)
    const result = await runSitemapConceptImport(sql)
    res.status(200).json({ ok: true, ...result })
  } catch (err) {
    console.error('[api/cron-product-sitemap]', err)
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Sitemap-sync mislukt',
    })
  }
}
