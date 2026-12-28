import { LegalDocPage } from "@/components/legal/LegalDocPage";
import { getLegalPricing } from "@/lib/legal/prices";
import { renderOfertaMd } from "@/lib/legal/texts";

export const metadata = { title: "Публичная оферта — Полночь" };
// Цены берутся из настроек студии при каждом запросе.
export const dynamic = "force-dynamic";

export default async function Page() {
  const pricing = await getLegalPricing();
  return <LegalDocPage doc="oferta" markdown={renderOfertaMd(pricing)} />;
}
