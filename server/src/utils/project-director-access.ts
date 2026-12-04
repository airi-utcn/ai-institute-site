import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';

const ROLE_CODE = 'airi-project-director';
const CONDITION_NAME = 'assigned-project-content';
const PROJECT = 'api::project.project';
const RESULT = 'api::result.result';
const TEAM = 'api::team.team';

const readOnlyRelations = {
  [PROJECT]: ['teams', 'results'],
  [RESULT]: ['laboratories'],
  [TEAM]: ['department', 'laboratory'],
} as const;

type ScopedModel = keyof typeof readOnlyRelations;
type Director = { id: number; roles?: { code: string }[] };
type LinkedVersion = { id: number; documentId: string; projects: { documentId: string }[] };
type DocumentWrite = { documentId: string; id?: number; entries?: { id: number }[] };

const relatedModels = [RESULT, TEAM] as const;
const scopedModels = [PROJECT, ...relatedModels];
const explorer = 'plugin::content-manager.explorer.';

const referenceFields = {
  'api::person.person': ['firstName', 'lastName', 'fullName'],
  'api::research-theme.research-theme': ['name'],
  'api::department.department': ['name'],
  'api::laboratory.laboratory': ['name'],
  'api::partner.partner': ['name'],
  'api::publication.publication': ['title'],
  'api::resource.resource': ['title'],
  'api::news-article.news-article': ['title'],
  'api::event.event': ['title'],
} as const;

function readAssignments(value: string): Map<number, Set<string>> {
  try {
    const parsed: unknown = JSON.parse(value || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error();
    }

    return new Map(Object.entries(parsed).map(([id, projects]) => {
      if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))
        || !Array.isArray(projects)
        || projects.some((project) => typeof project !== 'string' || !/^[a-z0-9]+$/i.test(project))) {
        throw new Error();
      }
      return [Number(id), new Set<string>(projects)];
    }));
  } catch {
    throw new Error('PROJECT_DIRECTOR_ASSIGNMENTS must map Strapi admin user IDs to arrays of project document IDs.');
  }
}

function assignedProjects(assignments: Map<number, Set<string>>, user?: Director) {
  return (user?.roles?.some((role) => role.code === ROLE_CODE) && assignments.get(user.id))
    || new Set<string>();
}

function hasOnlyAssignedProjects(versions: LinkedVersion[], projects: Set<string>) {
  const links = versions.flatMap((version) => version.projects);
  return links.length > 0 && links.every((project) => projects.has(project.documentId));
}

function findLinkedVersions(strapi: Core.Strapi, model: typeof relatedModels[number], documentIds: string[]) {
  return strapi.db.query(model).findMany({
    where: { documentId: { $in: documentIds } },
    select: ['id', 'documentId'],
    populate: { projects: { select: ['documentId'] } },
  }) as Promise<LinkedVersion[]>;
}

async function linkedDocumentIds(
  strapi: Core.Strapi,
  model: typeof relatedModels[number],
  projects: Set<string>,
) {
  if (projects.size === 0) return [];

  const candidates = await strapi.db.query(model).findMany({
    where: { projects: { documentId: { $in: [...projects] } } },
    select: ['documentId'],
  });
  const documentIds = [...new Set<string>(candidates.map(({ documentId }) => documentId))];
  if (documentIds.length === 0) return [];

  // A document can have different project links on its drafts, publications and translations.
  const versionsByDocument = new Map<string, LinkedVersion[]>();
  for (const version of await findLinkedVersions(strapi, model, documentIds)) {
    const versions = versionsByDocument.get(version.documentId) ?? [];
    versions.push(version);
    versionsByDocument.set(version.documentId, versions);
  }
  return documentIds.filter((id) => hasOnlyAssignedProjects(versionsByDocument.get(id) ?? [], projects));
}

export function registerProjectDirectorAccess(strapi: Core.Strapi) {
  const assignments = readAssignments(strapi.config.get('server.projectDirectorAssignments', ''));
  const requestScopes = new WeakMap<object, Map<string, Promise<string[]>>>();

  // Content Manager evaluates the same condition for several actions per request.
  async function condition(user: Director & { permission: { subject: ScopedModel; action: string } }) {
    const model = user.permission.subject;
    if (!scopedModels.includes(model)) return false;
    const projects = assignedProjects(assignments, user);
    if (user.permission.action === `${explorer}create`) return projects.size > 0;
    const request = strapi.requestContext.get();
    // A combined create-and-publish request has no document ID when Strapi
    // builds the ability. The write middleware checks that document's links.
    const publishingNewDocument = request?.state.route?.handler === 'collection-types.publish'
      && !request.params.id && request.params.model === model;
    if (model !== PROJECT && user.permission.action === `${explorer}publish` && publishingNewDocument) {
      return projects.size > 0;
    }
    let documentIds: string[];

    if (model === PROJECT || projects.size === 0) {
      documentIds = [...projects];
    } else {
      const key = `${user.id}:${model}`;
      const scopes = request ? requestScopes.get(request) ?? new Map<string, Promise<string[]>>() : undefined;
      let scope = scopes?.get(key);
      if (!scope) {
        scope = linkedDocumentIds(strapi, model, projects);
        scopes?.set(key, scope);
        if (request) requestScopes.set(request, scopes);
      }
      documentIds = await scope;
    }
    return { documentId: { $in: documentIds } };
  }

  strapi.documents.use(async (context, next) => {
    const { uid, action, params } = context;
    if (!scopedModels.includes(uid as ScopedModel)) return next();
    const state = strapi.requestContext.get()?.state;
    const user: Director | undefined = state?.user;
    if (state?.route?.info?.type !== 'admin' || !user?.roles?.some((role) => role.code === ROLE_CODE)) {
      return next();
    }

    const model = uid as ScopedModel;
    const projects = assignedProjects(assignments, user);
    const documentId = 'documentId' in params && typeof params.documentId === 'string'
      ? params.documentId
      : undefined;

    // This Content Manager endpoint loads its validation rows directly from the Document Service.
    if (action === 'findMany' && state.route.handler === 'collection-types.bulkFindForValidation') {
      const ids = model === PROJECT ? [...projects] : await linkedDocumentIds(strapi, model, projects);
      params.filters = { $and: [params.filters ?? {}, { documentId: { $in: ids } }] };
      return next();
    }
    if (!['create', 'clone', 'update', 'publish', 'unpublish', 'discardDraft', 'delete'].includes(action)) {
      return next();
    }

    const deny = () => new errors.ForbiddenError('This action requires access to every associated project.');
    // Update the owning side of these relations from Team or Result instead.
    const data = 'data' in params ? params.data : undefined;
    if (data && readOnlyRelations[model].some((field) => Object.prototype.hasOwnProperty.call(data, field))) {
      throw deny();
    }

    if (model === PROJECT) {
      if (!documentId || !projects.has(documentId) || action === 'delete' || action === 'clone') throw deny();
      return next();
    }

    if (projects.size === 0) throw deny();
    return strapi.db.transaction(async () => {
      if (documentId) {
        const versions = await findLinkedVersions(strapi, model, [documentId]);
        if (!hasOnlyAssignedProjects(versions, projects)) throw deny();
      }

      // Inspect the persisted relation after Strapi has normalized connect/set/disconnect
      // and synchronized locales. Throwing here rolls back the write.
      const result = await next();
      const write = result as DocumentWrite | undefined;
      const writtenId = write?.documentId ?? documentId;
      if (!writtenId) throw deny();
      const versions = await findLinkedVersions(strapi, model, [writtenId]);
      const changedIds = new Set(write?.entries?.map(({ id }) => id) ?? [write?.id]);
      const detached = versions.some(({ id, projects: links }) => changedIds.has(id) && links.length === 0);
      if ((versions.length && !hasOnlyAssignedProjects(versions, projects)) || detached) throw deny();
      return result;
    });
  });

  return async () => {
    const permissionService = strapi.service('admin::permission');
    await permissionService.conditionProvider.register({
      name: CONDITION_NAME,
      displayName: 'Assigned project content',
      handler: condition,
    });

    const roleService = strapi.service('admin::role');
    const existing = await roleService.findOne({ code: ROLE_CODE });
    // Provision the role on demand. Keep enforcing it if the assignments are later removed.
    if (!existing && assignments.size === 0) return;

    const { actionProvider } = permissionService;
    const actions = actionProvider.values().filter(({ actionId }) => actionId.startsWith(explorer));
    const permissionTemplates = strapi.service('admin::content-type').getPermissionsWithNestedFields(actions);
    const i18n = strapi.plugin('i18n');
    const role = existing ?? await roleService.create({
      code: ROLE_CODE,
      name: 'Project Director',
      description: 'Manages assigned projects and their teams and results.',
    });

    async function syncPermissions() {
      const locales = (await i18n.service('locales').find()).map(({ code }) => code);
      const permissions = permissionTemplates.flatMap((permission) => {
        const { action, subject, properties } = permission;
        const verb = action.slice(explorer.length);
        const localized = i18n.service('content-types').isLocalizedContentType(strapi.getModel(subject));
        const localeProperties = localized ? { locales } : {};

        if (scopedModels.includes(subject)) {
          const basicActions = ['read', 'update', 'publish'];
          const relatedActions = ['create', 'delete'];
          if (!basicActions.includes(verb) && !(subject !== PROJECT && relatedActions.includes(verb))) return [];
          const fields = properties.fields?.filter((field: string) =>
            verb === 'read' || !readOnlyRelations[subject].includes(field));
          return [{
            ...permission,
            properties: { ...properties, ...localeProperties, fields },
            conditions: [`api::${CONDITION_NAME}`],
          }];
        }
        if (verb === 'read' && Object.prototype.hasOwnProperty.call(referenceFields, subject)) {
          return [{ ...permission, properties: { ...localeProperties, fields: referenceFields[subject] } }];
        }
        return [];
      });
      await strapi.db.transaction(() => roleService.assignPermissions(role.id, [
        ...permissions,
        { action: 'plugin::i18n.locale.read' },
        { action: 'plugin::upload.read' },
        { action: 'plugin::upload.assets.create' },
      ]));
    }

    await syncPermissions();
    strapi.db.lifecycles.subscribe({
      models: ['plugin::i18n.locale'],
      afterCreate: syncPermissions,
      afterDelete: syncPermissions,
    });
  };
}
