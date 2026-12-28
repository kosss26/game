import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const metadata = { title: "Согласие на обработку персональных данных — Полночь" };
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc="consent" />;
}
