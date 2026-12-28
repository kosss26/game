import Link from "next/link";
import { renderLegalMarkdown, parseLegalMarkdown } from "@/lib/legal/markdown";
import { LEGAL_NAV, SELLER_LINE, type LegalKey } from "@/lib/legal/nav";
import { DOCS_MD, OFERTA_MD, TERMS_MD, LICENSE_MD, PRIVACY_MD, CONSENT_MD, CONTACTS_MD } from "@/lib/legal/texts";

const TEXTS: Record<LegalKey, string> = { docs: DOCS_MD, oferta: OFERTA_MD, terms: TERMS_MD, license: LICENSE_MD, privacy: PRIVACY_MD, consent: CONSENT_MD, contacts: CONTACTS_MD };

export function legalTitle(key: LegalKey): string {
  const h1 = parseLegalMarkdown(TEXTS[key]).find((b) => b.kind === "h1");
  return h1 && "text" in h1 ? h1.text : "Документы";
}

/** Server-rendered legal page: the whole text is in the HTML, no JavaScript needed. */
export function LegalDocPage({ doc, markdown }: { doc: LegalKey; markdown?: string }) {
  const source = markdown ?? TEXTS[doc];
  const blocks = parseLegalMarkdown(source);
  const first = blocks.find((b) => b.kind === "h1");
  const title = first && "text" in first ? first.text : "Документы";
  const body = renderLegalMarkdown(source.replace(/^#\s+.*\n/, ""));
  return (
    <main className="library-shell legal-reader legal-doc">
      <div className="legal-content">
        <Link href="/" className="legal-back">← К историям</Link>
        <p className="legal-eyebrow">Полночь · документы</p>
        <h1>{title}</h1>
        <nav className="legal-navigation" aria-label="Документы">
          {LEGAL_NAV.map((item) => (
            <a key={item.key} href={item.href} aria-current={item.key === doc ? "page" : undefined}>{item.label}</a>
          ))}
        </nav>
        <article className="legal-body" dangerouslySetInnerHTML={{ __html: body }} />
        <footer className="legal-footer">
          <p>{SELLER_LINE}</p>
          <p>Связь: <a href="mailto:kosyakov40@gmail.com">Kosyakov40@gmail.com</a> · <a href="/support">Поддержка на сайте</a></p>
          <p>«Полночь» · <a href="https://midnt.ru">midnt.ru</a></p>
        </footer>
      </div>
    </main>
  );
}
