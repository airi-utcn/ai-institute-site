import { errors } from '@strapi/utils';

const EVENT_UID = 'api::event.event';
const PROJECT_MEETING = 'project_meeting';
const DIRECTOR_ROLE = 'Project Director';
const READ_ACTIONS = new Set(['findOne', 'findFirst', 'findMany', 'count']);

function getDirectorAssignments(strapi: any) {
  const assignments = new Map<number, Set<string>>();
  try {
    const configured = JSON.parse(process.env.PROJECT_DIRECTOR_PROJECTS || '{}');
    for (const [userId, projects] of Object.entries(configured)) {
      if (/^[1-9]\d*$/.test(userId) && Array.isArray(projects)) {
        assignments.set(Number(userId), new Set(projects.filter((id) => typeof id === 'string' && id)));
      }
    }
  } catch {
    strapi.log.error('PROJECT_DIRECTOR_PROJECTS must be a JSON object mapping admin user IDs to project document IDs.');
  }
  return assignments;
}

function getDirector(strapi: any) {
  const auth = strapi.requestContext.get()?.state?.auth;
  if (auth?.strategy?.name !== 'admin') return null;
  const user = auth.credentials;
  const roles = user?.roles || [];
  if (roles.some((role: any) => role.code === 'strapi-super-admin')) return null;
  return roles.some((role: any) => role.name === DIRECTOR_ROLE) ? user : null;
}

export function registerProjectMeetingWorkflow(strapi: any) {
  const assignments = getDirectorAssignments(strapi);
  const eventQuery = () => strapi.db.query(EVENT_UID);

  strapi.documents.use(async (ctx: any, next: () => Promise<any>) => {
    if (ctx.uid !== EVENT_UID || READ_ACTIONS.has(ctx.action)) return next();

    const director = getDirector(strapi);
    const { data, documentId, status } = ctx.params;
    const publish = ctx.action === 'publish' || status === 'published';
    if (!director && !publish) return next();

    if (director && (publish || !['create', 'update'].includes(ctx.action))) {
      throw new errors.ForbiddenError('Project directors can save meeting drafts. An editor publishes them.');
    }

    return strapi.db.transaction(async () => {
      if (director && ctx.action === 'update') {
        const locale = ctx.params.locale ?? await strapi.plugin('i18n').service('locales').getDefaultLocale();
        const previous = await eventQuery().findOne({
          where: { documentId, locale, publishedAt: null },
          select: ['id', 'category'],
          populate: { createdBy: { select: ['id'] } },
        });
        if (previous?.category !== PROJECT_MEETING || previous.createdBy?.id !== director.id) {
          throw new errors.ForbiddenError('Project directors can update their own meeting drafts.');
        }
      }

      if (director && data?.category !== undefined && data.category !== PROJECT_MEETING) {
        throw new errors.ForbiddenError('Project directors can save project meetings.');
      }

      // Check the resolved relations inside the same transaction. This covers
      // Strapi's connect, disconnect and set forms without interpreting them.
      const result = await next();
      const entries = ctx.action === 'publish' ? result.entries : [result];
      for (const entry of entries) {
        if (!entry?.id) continue;
        const saved = await eventQuery().findOne({
          where: { id: entry.id },
          select: ['id', 'category'],
          populate: { projects: { select: ['documentId', 'publishedAt'] } },
        });

        if (director) {
          const allowed = assignments.get(Number(director.id));
          const valid = saved?.category === PROJECT_MEETING
            && saved.projects.length > 0
            && saved.projects.every((project: any) => allowed?.has(project.documentId));
          if (!valid) {
            throw new errors.ForbiddenError('Select the project or projects you direct for this meeting.');
          }
        }

        if (publish && saved?.category === PROJECT_MEETING
          && !saved.projects.some((project: any) => project.publishedAt)) {
          throw new errors.ValidationError('Link a published project before publishing the meeting.');
        }
      }
      return result;
    });
  });
}
