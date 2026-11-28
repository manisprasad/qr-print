import { redirect, notFound } from "next/navigation";

import PrintWorkspace from "@/components/admin/PrintWorkspace";
import { isAdmin } from "@/lib/auth";
import { getOrderByCode } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function PrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ autoprint?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const { code } = await params;
  const query = await searchParams;
  const order = await getOrderByCode(code.toUpperCase());
  if (!order) notFound();

  return <PrintWorkspace order={order} autoPrint={query.autoprint === "1"} />;
}
