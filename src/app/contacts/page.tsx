import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const metadata = { title: "Контакты и поддержка — Полночь" };
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc="contacts" />;
}
