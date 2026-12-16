import type { VercelRequest, VercelResponse } from '@vercel/node'
import { neon } from '@neondatabase/serverless'

export const config = { maxDuration: 30 }

type DbProduct = {
  id: string
  naam: string
  afbeelding_url: string
  montagetype: string
  montagetypes: unknown
  materiaal: string
  collectie: string
  kleuren: unknown
  kleur_ids: unknown
  seo_title?: string | null
  seo_description?: string | null
  seo_h1?: string | null
  seo_body?: string | null
  seo_faq?: unknown
}

type DbKleur = {
  id: string
  naam: string
  categorie: string
  hex: string | null
  staaltje_url: string | null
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

function parseFaq(value: unknown): Array<{ vraag: string; antwoord: string }> {
  let raw: unknown = value
  if (typeof value === 'string') {
    try {
      raw = JSON.parse(value)
    } catch {
      raw = []
    }
  }
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      const row = (item && typeof item === 'object' ? item : {}) as Record<
        string,
        unknown
      >
      return {
        vraag: String(row.vraag ?? '').trim(),
        antwoord: String(row.antwoord ?? '').trim(),
      }
    })
    .filter((item) => item.vraag && item.antwoord)
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    res.status(500).json({ error: 'DATABASE_URL ontbreekt' })
    return
  }

  try {
    const sql = neon(databaseUrl)
    try {
      await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_title TEXT`
      await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_description TEXT`
      await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_h1 TEXT`
      await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_body TEXT`
      await sql`ALTER TABLE producten ADD COLUMN IF NOT EXISTS seo_faq JSONB NOT NULL DEFAULT '[]'::jsonb`
    } catch (err) {
      console.error('[api/producten] seo cols', err)
    }
    const montagetype =
      typeof req.query.montagetype === 'string' ? req.query.montagetype : null

    const rows = await sql`
      SELECT id, naam, afbeelding_url, montagetype, montagetypes, materiaal,
             collectie, kleuren, kleur_ids,
             seo_title, seo_description, seo_h1, seo_body, seo_faq
      FROM producten
      WHERE actief = true
      ORDER BY collectie ASC, naam ASC
    `

    const kleurRows = await sql`
      SELECT id, naam, categorie, hex, staaltje_url
      FROM kleuren_catalogus
      WHERE actief = true
    `
    const kleurMap = new Map(
      (kleurRows as DbKleur[]).map((k) => [
        k.id,
        {
          id: k.id,
          naam: k.naam,
          categorie: k.categorie,
          hex: k.hex,
          staaltjeUrl: k.staaltje_url,
        },
      ]),
    )

    // Collectie-defaults als fallback als product geen types/kleuren heeft
    let collectieDefaults = new Map<
      string,
      {
        montagetypes: string[]
        kleurIds: string[]
        beslagVolgtDeurkleur: boolean
        beslagKleurIds: string[]
      }
    >()
    try {
      const colRows = await sql`
        SELECT collectie, montagetypes, kleur_ids, beslag_volgt_deurkleur, beslag_kleur_ids
        FROM collectie_defaults
      `
      collectieDefaults = new Map(
        (
          colRows as Array<{
            collectie: string
            montagetypes: unknown
            kleur_ids: unknown
            beslag_volgt_deurkleur?: boolean | null
            beslag_kleur_ids?: unknown
          }>
        ).map((r) => [
          r.collectie,
          {
            montagetypes: parseArray(r.montagetypes),
            kleurIds: parseArray(r.kleur_ids),
            beslagVolgtDeurkleur: Boolean(r.beslag_volgt_deurkleur),
            beslagKleurIds: parseArray(r.beslag_kleur_ids),
          },
        ]),
      )
    } catch {
      // tabel/kolommen ontbreken nog — genegeerd
    }

    const producten = (rows as DbProduct[])
      .map((row) => {
        const def = collectieDefaults.get(row.collectie)
        let montagetypes = parseArray(row.montagetypes)
        if (montagetypes.length === 0 && row.montagetype) {
          montagetypes = [row.montagetype]
        }
        if (montagetypes.length === 0 && def?.montagetypes.length) {
          montagetypes = def.montagetypes
        }
        let kleurIds = parseArray(row.kleur_ids)
        const legacy = parseArray(row.kleuren)
        if (kleurIds.length === 0 && legacy.length) kleurIds = legacy
        if (kleurIds.length === 0 && def?.kleurIds.length) {
          kleurIds = def.kleurIds
        }
        const kleuren = kleurIds.map((id) => {
          const found = kleurMap.get(id)
          if (found) return found
          return {
            id,
            naam: id,
            categorie: /eiken|hout/i.test(id) ? 'eiken' : 'ral',
            hex: null,
            staaltjeUrl: null,
          }
        })
        return {
          id: row.id,
          naam: row.naam,
          afbeeldingUrl: row.afbeelding_url,
          montagetype: (montagetypes[0] || row.montagetype) as string,
          montagetypes,
          materiaal: row.materiaal,
          collectie: row.collectie,
          kleuren,
          beslagVolgtDeurkleur: Boolean(def?.beslagVolgtDeurkleur),
          beslagKleurIds: def?.beslagKleurIds ?? [],
          seoTitle: row.seo_title ?? '',
          seoDescription: row.seo_description ?? '',
          seoH1: row.seo_h1 ?? '',
          seoBody: row.seo_body ?? '',
          seoFaq: parseFaq(row.seo_faq),
        }
      })
      .filter((p) =>
        montagetype ? p.montagetypes.includes(montagetype) : true,
      )

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300')
    res.status(200).json({ producten })
  } catch (err) {
    console.error('[api/producten]', err)
    res.status(500).json({ error: 'Producten laden mislukt' })
  }
}
