import type { Metadata } from "next";
import { AdminClient } from "@/components/uplayer/admin-client";

export const metadata: Metadata = {
  title: "UPlayer — админ-панель",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminClient />;
}
