import { renderLegalMarkdown } from "../markdown";
import { LEGAL_NAV, SELLER_LINE } from "../nav";
import * as T from "../texts";
import { readFileSync, existsSync } from "node:fs";

const texts: Record<string, string> = { docs: T.DOCS_MD, oferta: T.OFERTA_MD, terms: T.TERMS_MD, license: T.LICENSE_MD, privacy: T.PRIVACY_MD, consent: T.CONSENT_MD, contacts: T.CONTACTS_MD };

test("every legal document is published as a route and names the seller", () => {
  expect(LEGAL_NAV.map((d) => d.href)).toEqual(["/docs", "/oferta", "/terms", "/license", "/privacy", "/consent", "/contacts"]);
  for (const item of LEGAL_NAV) {
    expect(existsSync(`src/app${item.href}/page.tsx`)).toBe(true);
    const md = texts[item.key];
    expect(md).toMatch(/Косяков\S* Евгени\S* Абрамович\S*/);
    expect(md).toContain("223503789106");
    expect(md).toContain("Kosyakov40@gmail.com");
    expect(md).not.toMatch(/\[(EMAIL|ЦЕНА)|ЧЕРНОВИК|уточняется/);
  }
  expect(SELLER_LINE).toBe("Косяков Евгений Абрамович, самозанятый (НПД), ИНН 223503789106");
});

test("offer and overview state the approved pilot prices, Robocheki SMZ and the soft refund wording", () => {
  for (const md of [T.DOCS_MD, T.OFERTA_MD, T.TERMS_MD]) for (const price of ["29", "89", "129", "399"]) expect(md).toMatch(new RegExp(price + " ?(₽|руб)"));
  expect(T.OFERTA_MD).toContain("Робочеки СМЗ");
  expect(T.TERMS_MD).toContain("Робочеки СМЗ");
  expect(T.OFERTA_MD).toContain("О защите прав потребителей");
  expect(T.OFERTA_MD).not.toContain("передумал");
  for (const md of Object.values(texts)) expect(md).not.toMatch(/Stars|⭐/);
});

test("markdown renders to escaped HTML with links", () => {
  const html = renderLegalMarkdown(T.OFERTA_MD);
  expect(html).toContain("<h2>14. Реквизиты и контакты Продавца</h2>");
  expect(html).toContain('href="mailto:Kosyakov40@gmail.com"');
  expect(renderLegalMarkdown("<script>x</script>")).toBe("<p>&lt;script&gt;x&lt;/script&gt;</p>");
  expect(renderLegalMarkdown("[x](javascript:alert(1))") ).not.toContain("javascript");
  expect(renderLegalMarkdown(T.CONSENT_MD)).toContain('href="https://midnt.ru/privacy"');
});

test("old /legal link redirects to the documents overview", () => {
  expect(readFileSync("src/app/legal/page.tsx", "utf8")).toContain('permanentRedirect("/docs")');
});

test("game footers link to the documents without repeating the seller line", () => {
  const footer = readFileSync("src/components/legal/LegalFooter.tsx", "utf8");
  const profile = readFileSync("src/components/screens/ProfileScreen.tsx", "utf8");
  for (const src of [footer, profile]) {
    expect(src).not.toContain("SELLER_LINE");
    expect(src).not.toContain("legal-site-seller");
    for (const href of ["/docs", "/oferta", "/contacts"]) expect(src).toContain(`href="${href}"`);
  }
  expect(readFileSync("src/components/legal/LegalDocPage.tsx", "utf8")).toContain("SELLER_LINE");
});

test("privacy states that databases and backups are stored in Russia", () => {
  expect(T.PRIVACY_MD).toContain("## Где хранятся данные");
  expect(T.PRIVACY_MD).toContain("находящихся на территории Российской Федерации");
  expect(T.PRIVACY_MD).toContain("хранение резервных копий базы данных");
  expect(T.PRIVACY_MD).toContain("ч. 5 ст. 18");
  expect(T.PRIVACY_MD.indexOf("## Где хранятся данные")).toBeLessThan(T.PRIVACY_MD.indexOf("## Сколько хранятся данные"));
  expect(renderLegalMarkdown(T.PRIVACY_MD)).toContain("<h2>Где хранятся данные</h2>");
  expect(T.PRIVACY_MD).not.toContain("за пределы Российской Федерации");
});
