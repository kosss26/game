const LINKS: [string, string][] = [
  ["/oferta", "Оферта"],
  ["/terms", "Соглашение"],
  ["/license", "Лицензия"],
  ["/privacy", "Конфиденциальность"],
  ["/contacts", "Контакты"],
];

/** Shown next to web (Robokassa) purchase buttons: offer acceptance and links to the documents. */
export function PurchaseLegalNote(_props: { compact?: boolean } = {}) {
  return (
    <div className="purchase-legal">
      <p className="purchase-consent">
        Нажимая кнопку покупки, вы принимаете условия <a href="/oferta" target="_blank" rel="noopener noreferrer">публичной оферты</a> и просите открыть доступ сразу после оплаты. Вопросы о возврате — в оферте и в <a href="/contacts" target="_blank" rel="noopener noreferrer">поддержке</a>.
      </p>
      <p className="purchase-docs">
        {LINKS.map(([href, label], i) => (
          <span key={href}>{i > 0 && <span aria-hidden="true"> · </span>}<a href={href} target="_blank" rel="noopener noreferrer">{label}</a></span>
        ))}
      </p>
    </div>
  );
}
