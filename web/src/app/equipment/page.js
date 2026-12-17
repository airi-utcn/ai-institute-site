import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import EquipmentClient from "./EquipmentClient";
import { getLocale } from "@/lib/locale";

export const metadata = pageMetadata({
  title: "Equipment",
  description: "Browse available equipment and submit reservation requests at AIRi @ UTCN.",
  path: '/equipment',
});

export default async function EquipmentPage() {
  const locale = await getLocale();
  const equipmentPage = await getSingleType("equipment-page", locale);

  return <EquipmentClient notice={equipmentPage?.notice || ""} locale={locale} />;
}
