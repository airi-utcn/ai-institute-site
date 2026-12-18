import { pageMetadata } from "@/lib/metadata";
import { getSingleType } from "@/lib/strapi";
import ContactClient from "./ContactClient";
import { getLocale } from "@/lib/locale";

export async function generateMetadata() {
  const locale = await getLocale();
  const contact = await getSingleType("contact-page", locale);

  return pageMetadata({
    title: contact?.headerTitle || "Contact",
    description: contact?.headerSubtitle || "Get in touch with the Artificial Intelligence Research Institute at the Technical University of Cluj-Napoca.",
    path: '/contact',
    locale,
  });
}

export default async function ContactPage() {
  const locale = await getLocale();
  const contact = await getSingleType("contact-page", locale);

  return <ContactClient contactData={contact} />;
}
