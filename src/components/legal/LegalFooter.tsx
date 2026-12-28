import { SELLER_LINE } from "@/lib/legal/nav";

/** Footer disclosure for Robokassa moderation: seller requisites and links to the legal documents. */
export function LegalFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`library-legal legal-site-footer ${className}`.trim()}>
      <p className="legal-site-links">
        <a href="/docs">Документы</a>
        <span aria-hidden="true"> · </span>
        <a href="/oferta">Публичная оферта</a>
        <span aria-hidden="true"> · </span>
        <a href="/contacts">Контакты</a>
      </p>
      <p className="legal-site-seller">{SELLER_LINE}</p>
    </footer>
  );
}
