import UploadFlow from "@/components/customer/UploadFlow";
import { getShopSettings } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  return <UploadFlow shop={await getShopSettings()} />;
}
