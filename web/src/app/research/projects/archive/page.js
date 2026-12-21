import { pageMetadata } from "@/lib/metadata";
export const metadata = pageMetadata({
  title: "Archived Projects",
  description: "Browse past research projects and funded initiatives at the Artificial Intelligence Research Institute.",
  path: '/research/projects/archive',
});

import ProjectsClient from "../projectClient";
import { getProjects, getSingleType, transformProjectData } from "@/lib/strapi";
import { getLocale } from "@/lib/locale";

export default async function ProjectArchivePage() {
  const locale = await getLocale();

  const [strapiProjects, pageData] = await Promise.all([
    getProjects({ locale }),
    getSingleType("projects-page", locale),
  ]);

  const projects = transformProjectData(strapiProjects).filter(p => p.isArchived && !p.isIndustryEngagement);

  return <ProjectsClient projects={projects} pageData={pageData} isArchive={true} />;
}
