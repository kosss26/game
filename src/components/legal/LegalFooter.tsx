/** Game footer links to the legal documents. Seller requisites stay on the legal pages themselves. */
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
    </footer>
  );
}
