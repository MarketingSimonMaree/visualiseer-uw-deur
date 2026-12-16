import { useRef, useState } from 'react'
import { ImageLoadError, loadKamerFoto } from '../lib/imageLoader'
import type { SituatieTekst } from '../lib/adminApi'
import type { KamerFoto, Product } from '../types/product'
import { SeoAccordion } from './SeoAccordion'
import { resolveProductSeo } from '../lib/seo'

/** Voorbeeldfoto van simonmaree.nl — hoe de klant moet fotograferen. */
const VOORBEELD_FOTO_URL =
  'https://www.simonmaree.nl/app/uploads/Simon-Maree-Deurenspecialist-Opdekdeur-Bestaand-Kozijn-DSC07216-22.jpg'

interface Props {
  foto: KamerFoto | null
  teksten: SituatieTekst
  /** Vastgezet deurmodel via deeplink (?product=). */
  preselectedProduct?: Product | null
  onLoaded: (foto: KamerFoto) => void
  onContinue: () => void
}

export function FotoUpload({
  foto,
  teksten,
  preselectedProduct,
  onLoaded,
  onContinue,
}: Props) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setBusy(true)
    try {
      const result = await loadKamerFoto(file, setProgress)
      if (foto?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(foto.previewUrl)
      onLoaded(result)
    } catch (err) {
      setError(
        err instanceof ImageLoadError
          ? err.message
          : 'Deze foto konden we niet verwerken. Probeer een andere foto met meer daglicht.',
      )
    } finally {
      setBusy(false)
      setProgress(null)
      if (cameraRef.current) cameraRef.current.value = ''
      if (galleryRef.current) galleryRef.current.value = ''
    }
  }

  return (
    <section className="page">
      {preselectedProduct && (
        <div className="mb-5 flex items-center gap-4 rounded-[var(--borderRadius)] border border-[var(--colorGray)] bg-white p-4 shadow-[0_6px_20px_rgba(0,0,0,0.04)]">
          <img
            src={preselectedProduct.afbeeldingUrl}
            alt=""
            className="h-24 w-16 object-contain"
          />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--colorDarkGray)]">
              Gekozen model
            </p>
            <p className="font-bold">{preselectedProduct.naam}</p>
            <p className="text-sm text-[var(--colorDarkGray)]">
              {preselectedProduct.collectie}
            </p>
          </div>
        </div>
      )}

      <div className="situatie-grid">
        <div>
          <div className="page-intro">
            <h1 className="section-title">
              <span className="gold">{teksten.titelGold}</span> {teksten.titel}
            </h1>
            <p className="lead">
              {preselectedProduct
                ? `Upload een foto van de deuropening. Daarna kiest u kleur en beslag voor ${preselectedProduct.naam}.`
                : teksten.lead}
            </p>
          </div>

          {teksten.tips.length > 0 && (
            <ul className="tip-list">
              {teksten.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          )}

          {teksten.tipsExtra.length > 0 && (
            <>
              <p className="mt-5 text-sm font-semibold text-[var(--colorDarkGray)]">
                {teksten.tipsExtraTitel}
              </p>
              <ul className="tip-list tip-list-secondary">
                {teksten.tipsExtra.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </>
          )}

          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <input
            ref={galleryRef}
            type="file"
            accept="image/*,.heic,.heif"
            className="sr-only"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />

          <div className="cta-row upload-actions-mobile">
            <div className="upload-actions-pair">
              <button
                type="button"
                className={`btn btn-compact ${foto ? 'btn-secondary' : 'btn-primary'}`}
                disabled={busy}
                onClick={() => cameraRef.current?.click()}
                aria-label="Foto maken"
              >
                {busy ? (
                  <span className="truncate">{progress ?? 'Bezig…'}</span>
                ) : (
                  <>
                    <svg
                      className="btn-icon"
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      aria-hidden
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                    Foto
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                disabled={busy}
                onClick={() => galleryRef.current?.click()}
              >
                Uploaden
              </button>
            </div>
            {foto && (
              <button
                type="button"
                className="btn btn-primary btn-compact upload-actions-next"
                disabled={busy}
                onClick={onContinue}
              >
                Volgende
                <span className="btn-arrow" aria-hidden>
                  →
                </span>
              </button>
            )}
          </div>

          <div className="cta-row upload-actions-desktop">
            <button
              type="button"
              className={`btn ${foto ? 'btn-secondary' : 'btn-primary'}`}
              disabled={busy}
              onClick={() => galleryRef.current?.click()}
            >
              {busy
                ? progress ?? 'Bezig…'
                : foto
                  ? 'Andere foto uploaden'
                  : 'Upload uw foto'}
              <span className="btn-arrow" aria-hidden>
                →
              </span>
            </button>
            {foto && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={onContinue}
              >
                Volgende stap
                <span className="btn-arrow" aria-hidden>
                  →
                </span>
              </button>
            )}
          </div>

          {error && (
            <p className="mt-4 text-sm text-[var(--colorError)]" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="upload-panel">
          <div className="upload-panel-media">
            <img
              src={foto?.previewUrl ?? VOORBEELD_FOTO_URL}
              alt={
                foto
                  ? 'Uw geüploade deuropening'
                  : 'Voorbeeld: deur recht in het midden, volledig kozijn in beeld'
              }
              width={800}
              height={600}
              decoding="async"
              fetchPriority={foto ? 'high' : 'low'}
            />
          </div>
          <div className="upload-panel-footer">
            {foto
              ? 'Uw foto — klaar voor de volgende stap'
              : 'Voorbeeld van hoe uw foto eruit moet zien'}
          </div>
        </div>
      </div>

      {preselectedProduct ? (
        <SeoAccordion
          h1={resolveProductSeo(preselectedProduct).h1}
          body={
            resolveProductSeo(preselectedProduct).body ||
            `Visualiseer de ${preselectedProduct.naam} in uw eigen deuropening. Kies kleur en montage en bekijk direct hoe dit model past — Deurenspecialist Simon Maree.`
          }
          faq={preselectedProduct.seoFaq}
        />
      ) : (
        <SeoAccordion accordion={teksten.seoAccordion} />
      )}
    </section>
  )
}
