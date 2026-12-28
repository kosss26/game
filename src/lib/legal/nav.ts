export type LegalKey = "docs" | "oferta" | "terms" | "license" | "privacy" | "consent" | "contacts";

export const LEGAL_NAV: { key: LegalKey; href: string; label: string }[] = [
  { key: "docs", href: "/docs", label: "Документы" },
  { key: "oferta", href: "/oferta", label: "Публичная оферта" },
  { key: "terms", href: "/terms", label: "Пользовательское соглашение" },
  { key: "license", href: "/license", label: "Лицензионное соглашение" },
  { key: "privacy", href: "/privacy", label: "Политика конфиденциальности" },
  { key: "consent", href: "/consent", label: "Согласие на обработку данных" },
  { key: "contacts", href: "/contacts", label: "Контакты и поддержка" },
];

export const SELLER_LINE = "Косяков Евгений Абрамович, самозанятый (НПД), ИНН 223503789106";
