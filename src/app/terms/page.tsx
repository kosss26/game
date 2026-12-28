import { LegalDocPage } from "@/components/legal/LegalDocPage";
import { getLegalPricing } from "@/lib/legal/prices";
import { renderTermsMd } from "@/lib/legal/texts";

export const metadata = { title: "Пользовательское соглашение — Полночь" };
// Цены берутся из настроек студии при каждом запросе.
export const dynamic = "force-dynamic";

export default async function Page() {
  const pricing = await getLegalPricing();
  return <LegalDocPage doc="terms" markdown={renderTermsMd(pricing)} />;
}
