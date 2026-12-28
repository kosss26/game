import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const metadata = { title: "Публичная оферта — Полночь" };
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc="oferta" />;
}
