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

const priceLines = (md: string) => md.split("\n").filter((l) => /₽|рубл(ь|я|ей)/.test(l)).join("\n");

test("legal prices default to the approved 29 / 89 / 129 / 399 and pages read them on every request", () => {
  expect(T.renderDocsMd()).toBe(T.DOCS_MD);
  expect(T.renderOfertaMd()).toBe(T.OFERTA_MD);
  expect(T.renderTermsMd()).toBe(T.TERMS_MD);
  expect(T.renderDocsMd(T.DEFAULT_LEGAL_PRICING)).toBe(T.DOCS_MD);
  for (const md of [T.renderDocsMd(), T.renderTermsMd()]) for (const price of ["29 ₽", "89 ₽", "129 ₽", "399 ₽"]) expect(md).toContain(price);
  for (const price of ["29 рублей", "89 рублей", "129 рублей", "399 рублей"]) expect(T.renderOfertaMd()).toContain(price);
  for (const page of ["docs", "oferta", "terms"]) {
    const src = readFileSync(`src/app/${page}/page.tsx`, "utf8");
    expect(src).toContain('export const dynamic = "force-dynamic"');
    expect(src).toContain("getLegalPricing()");
  }
});

test("changed studio prices are substituted, with рубль / рубля / рублей declension in the offer", () => {
  const pricing = { skip: 2100, pass5: 10100, pass7: 11200, archive: 50000 };
  const docs = T.renderDocsMd(pricing);
  const terms = T.renderTermsMd(pricing);
  for (const md of [docs, terms]) {
    for (const price of ["21 ₽", "101 ₽", "112 ₽", "500 ₽"]) expect(md).toContain(price);
    for (const old of ["29 ₽", "89 ₽", "129 ₽", "399 ₽"]) expect(md).not.toContain(old);
    expect(md).toContain("для истории из 5 глав («Северное сияние», «04:44», «Не спится»)");
  }
  const oferta = T.renderOfertaMd(pricing);
  for (const price of ["21 рубль;", "101 рубль;", "112 рублей;", "500 рублей."]) expect(oferta).toContain(price);
  for (const old of ["29 рублей", "89 рублей", "129 рублей", "399 рублей"]) expect(oferta).not.toContain(old);
  expect(T.renderOfertaMd({ skip: 3200, pass5: 4300, pass7: 12200, archive: 100000 })).toContain("«Пропуск ожидания» — 32 рубля;");
  expect(T.renderOfertaMd({ skip: 3200, pass5: 4300, pass7: 12200, archive: 100000 })).toContain("для истории из 5 глав («Северное сияние», «04:44», «Не спится») — 43 рубля;");

  const words: Record<number, string> = { 1: "рубль", 2: "рубля", 4: "рубля", 5: "рублей", 11: "рублей", 12: "рублей", 14: "рублей", 21: "рубль", 22: "рубля", 25: "рублей", 29: "рублей", 31: "рубль", 101: "рубль", 111: "рублей", 112: "рублей", 1000: "рублей", 1001: "рубль" };
  for (const [rub, word] of Object.entries(words)) expect(T.rubleWord(Number(rub) * 100)).toBe(word);
  expect(priceLines(T.DOCS_MD)).toContain("29 ₽");
});

test("an individual story price is shown next to that story in docs, offer and terms", () => {
  const pricing = { skip: 2900, pass5: 8900, pass7: 12900, archive: 39900, stories: { "ne-spitsya": 14900 } };
  const docs = T.renderDocsMd(pricing);
  expect(docs).toContain("- «Вся история без ожидания» для историй из 5 глав («Северное сияние», «04:44») — снимает ожидание между оставшимися главами этой истории: 89 ₽.");
  expect(docs).toContain("- «Вся история без ожидания» для истории «Не спится» — снимает ожидание между оставшимися главами этой истории: 149 ₽.");
  expect(docs).not.toContain("из 5 глав («Северное сияние», «04:44», «Не спится»)");

  const terms = T.renderTermsMd(pricing);
  expect(terms).toContain("- «Вся история без ожидания» (сезонный пропуск) для историй из 5 глав («Северное сияние», «04:44») — 89 ₽;");
  expect(terms).toContain("- «Вся история без ожидания» (сезонный пропуск) для истории «Не спится» — 149 ₽;");

  const oferta = T.renderOfertaMd(pricing);
  expect(oferta).toContain("для историй из 5 глав («Северное сияние», «04:44») — 89 рублей;");
  expect(oferta).toContain("«Вся история без ожидания» для истории «Не спится» — 149 рублей;");

  // Индивидуальная цена, равная тарифу, список не дробит.
  expect(T.renderDocsMd({ ...pricing, stories: { "ne-spitsya": 8900 } })).toBe(T.DOCS_MD);
  // Две истории из 7 глав с одной индивидуальной ценой объединяются.
  const seven = T.renderTermsMd({ ...pricing, stories: { "beliy-shum": 9900, otlozhennye: 9900 } });
  expect(seven).toContain("- «Вся история без ожидания» для историй из 7 глав («Белый шум», «Отложенные сообщения») — 99 ₽;");
  expect(seven).not.toContain("129 ₽");
});
