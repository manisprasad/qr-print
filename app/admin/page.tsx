import { redirect } from "next/navigation";

import Dashboard from "@/components/admin/Dashboard";
import { isAdmin } from "@/lib/auth";
import { getAllOrders, getShopSettings } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!(await isAdmin())) redirect("/admin/login");
  const [orders, settings] = await Promise.all([getAllOrders(), getShopSettings()]);
  return <Dashboard initialOrders={orders} initialSettings={settings} />;
}
