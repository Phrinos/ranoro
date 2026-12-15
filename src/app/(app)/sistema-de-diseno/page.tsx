import type { Metadata } from "next";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { DesignSystemGuide } from "./components/design-system-guide";

export const metadata: Metadata = {
  title: "Sistema de diseño",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function SistemaDeDisenoPage() {
  return (
    <RequirePermission permission="admin:settings">
      <DesignSystemGuide />
    </RequirePermission>
  );
}
