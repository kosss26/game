import { permanentRedirect } from "next/navigation";

/** Old combined page. Kept as a permanent redirect so bot /terms and old links keep working. */
export default function LegalPage() {
  permanentRedirect("/docs");
}
