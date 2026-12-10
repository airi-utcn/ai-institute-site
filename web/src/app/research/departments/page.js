import { canonical } from "@/lib/metadata";
export const metadata = {
  title: "Research Departments",
  description: "Research departments and units within the Artificial Intelligence Research Institute at UTCN.",
  alternates: canonical('/research/departments'),
};

import { cookies } from "next/headers";
import DepartmentsClient from "./DepartmentsClient";
import {
  getDepartments,
  getProjects,
  getStaff,
  getSingleType,
  transformDepartmentData,
  transformProjectData,
  transformStaffData,
} from "@/lib/strapi";

export default async function ResearchPage() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "en";

  const [staffData, departmentData, projectsData, pageData] = await Promise.all([
    getStaff(),
    getDepartments({ slim: true, locale }),
    getProjects({ locale }),
    getSingleType("departments-page", locale),
  ]);

  // The directory only counts members and projects per department.
  const staff = transformStaffData(staffData).map(({ department, departmentInfo }) => ({
    department,
    departmentInfo: departmentInfo?.slug ? { slug: departmentInfo.slug } : null,
  }));
  const departments = transformDepartmentData(departmentData);
  const projects = transformProjectData(projectsData).map(({ domain }) => ({ domain }));

  return (
    <DepartmentsClient
      staffData={staff}
      departments={departments}
      projects={projects}
      pageData={pageData}
    />
  );
}
