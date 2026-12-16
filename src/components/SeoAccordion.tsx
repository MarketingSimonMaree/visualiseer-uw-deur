import { useState } from 'react'
import type { SeoAccordionItem } from '../lib/adminApi'
import type { SeoFaqItem } from '../types/product'

type Item = { titel: string; inhoud: string }

function toItems(
  accordion?: SeoAccordionItem[] | null,
  faq?: SeoFaqItem[] | null,
  body?: string | null,
  h1?: string | null,
): Item[] {
  const items: Item[] = []
  if (body?.trim()) {
    items.push({
      titel: h1?.trim() || 'Over deze deur visualiseren',
      inhoud: body.trim(),
    })
  }
  for (const row of accordion || []) {
    if (row.titel?.trim() && row.inhoud?.trim()) {
      items.push({ titel: row.titel.trim(), inhoud: row.inhoud.trim() })
    }
  }
  for (const row of faq || []) {
    if (row.vraag?.trim() && row.antwoord?.trim()) {
      items.push({ titel: row.vraag.trim(), inhoud: row.antwoord.trim() })
    }
  }
  return items
}

export function SeoAccordion({
  accordion,
  faq,
  body,
  h1,
  className = '',
}: {
  accordion?: SeoAccordionItem[] | null
  faq?: SeoFaqItem[] | null
  body?: string | null
  h1?: string | null
  className?: string
}) {
  const items = toItems(accordion, faq, body, h1)
  const [open, setOpen] = useState<number | null>(items.length ? 0 : null)
  if (!items.length) return null

  return (
    <section className={`seo-accordion mt-8 ${className}`.trim()} aria-label="Meer informatie">
      <h2 className="mb-3 text-lg font-semibold text-[var(--colorText)]">
        Meer over visualiseren
      </h2>
      <div className="overflow-hidden rounded-[var(--borderRadius)] border border-[var(--colorBorder)] bg-white">
        {items.map((item, index) => {
          const isOpen = open === index
          return (
            <div
              key={`${item.titel}-${index}`}
              className={index > 0 ? 'border-t border-[var(--colorBorder)]' : ''}
            >
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : index)}
              >
                <span>{item.titel}</span>
                <span className="text-[var(--colorDarkGray)]" aria-hidden>
                  {isOpen ? '−' : '+'}
                </span>
              </button>
              {isOpen ? (
                <div className="px-4 pb-4 text-sm leading-relaxed text-[var(--colorDarkGray)] whitespace-pre-wrap">
                  {item.inhoud}
                </div>
              ) : (
                // Voor crawlers: inhoud blijft in DOM
                <div className="sr-only">{item.inhoud}</div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
