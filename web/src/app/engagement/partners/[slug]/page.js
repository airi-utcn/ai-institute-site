import { pageMetadata } from "@/lib/metadata";
import FallbackDisclaimer from "@/components/FallbackDisclaimer";
import { notFound } from 'next/navigation';
import { getPartnerBySlug, getPartners, transformPartnerData } from '@/lib/strapi';
import PartnerDetailsClient from './PartnerDetailsClient';
import { getLocale } from "@/lib/locale";

export async function generateStaticParams() {
  try {
    const partners = transformPartnerData(await getPartners());
    return partners
      .filter((partner) => partner.slug)
      .map((partner) => ({ slug: partner.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const locale = await getLocale();
  const partnerRow = await getPartnerBySlug(slug, locale);
  const partner = transformPartnerData(partnerRow ? [partnerRow] : [])[0];

  if (!partner) {
    return { title: 'Partner' };
  }

  return pageMetadata({
    title: `${partner.name} | Partner`,
    description: partner.description || 'Partner profile and related projects.',
    path: `/engagement/partners/${encodeURIComponent(slug)}`,
    image: partner.logo,
    imageAlt: partner.name,
    locale,
  });
}

export default async function PartnerPage({ params }) {
  const { slug } = await params;
  const locale = await getLocale();
  const partnerRow = await getPartnerBySlug(slug, locale);

  if (!partnerRow) {
    notFound();
  }

  const partner = transformPartnerData([partnerRow])[0];

  if (!partner) {
    notFound();
  }

  return (
    <>
      <FallbackDisclaimer isFallback={partner._isFallback} />
      <PartnerDetailsClient partner={partner} />
    </>
  );
}
