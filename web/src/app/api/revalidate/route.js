import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { clearKnowledgeGraphSnapshot } from "@/lib/knowledge-graph/snapshot";

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const GLOBAL_PATHS = [
  "/",
  "/research/departments",
  "/research/themes",
  "/research/projects",
  "/research/laboratories",
  "/research/results",
  "/research/publications",
  "/engagement",
  "/people",
  "/news&events/news",
  "/news&events/events",
  "/news&events/seminars",
  "/news&events/awards",
  "/news&events/careers",
  "/news&events/open-project-calls",
  "/about",
  "/contact",
  "/resources",
  "/media",
  "/timeline",
  "/equipment",
  "/search",
];

const MODEL_PATH_MAP = {
  "api::person.person": [
    "/people",
    "/research/departments",
  ],
  // To add here more, to be updated on webook receive. 
  "api::project.project": ["/research/projects", "/research/departments", "/research/results", "/engagement/industry"],
  "api::result.result": ["/research/results"],
  "api::department.department": ["/research/departments"],
  "api::research-theme.research-theme": ["/research/themes"],
  "api::news-article.news-article": ["/news&events/news"],
  "api::event.event": [
    "/news&events/events",
    "/news&events/events/[slug]",
    "/news&events/seminars",
    "/research/projects/[slug]",
  ],
  "api::seminar.seminar": ["/news&events/seminars"],
  "api::publication.publication": ["/research/publications", "/research/departments"],

  // Single types. Their copy is used by one or more routes, so each change
  // needs to invalidate those routes as well.
  "api::global.global": GLOBAL_PATHS,
  "api::home-page.home-page": ["/"],
  "api::about-page.about-page": ["/about"],
  "api::contact-page.contact-page": ["/contact"],
  "api::engagement-page.engagement-page": ["/engagement"],
  "api::people-page.people-page": ["/people"],
  "api::research-page.research-page": [
    "/research/departments",
    "/research/themes",
    "/research/projects",
    "/research/laboratories",
    "/research/publications",
  ],
  "api::news-page.news-page": ["/news&events/news"],
  "api::events-page.events-page": ["/news&events/events"],
  "api::seminars-page.seminars-page": ["/news&events/seminars"],
  "api::awards-page.awards-page": ["/news&events/awards"],
  "api::careers-page.careers-page": ["/news&events/careers"],
  "api::open-calls-page.open-calls-page": ["/news&events/open-project-calls"],
  "api::resources-page.resources-page": ["/resources"],
  "api::media-page.media-page": ["/media"],
  "api::timeline-page.timeline-page": ["/timeline"],
  "api::departments-page.departments-page": ["/research/departments"],
  "api::laboratories-page.laboratories-page": ["/research/laboratories"],
  "api::projects-page.projects-page": ["/research/projects"],
  "api::search-page.search-page": [
    "/search",
    "/search/classic",
    "/search/chatbot",
    "/search/knowledge-graph",
  ],
  "api::equipment-page.equipment-page": ["/equipment"],
};

const DEFAULT_PATHS = ["/"];

// Collection endpoints are plural in the REST API, so the Strapi UID cannot
// always be turned into the fetch tag by string manipulation alone.
const MODEL_TAG_MAP = {
  "api::person.person": ["strapi:people"],
  "api::project.project": ["strapi:projects"],
  "api::result.result": ["strapi:results"],
  "api::department.department": ["strapi:departments"],
  "api::research-theme.research-theme": ["strapi:research-themes"],
  "api::news-article.news-article": ["strapi:news-articles"],
  "api::event.event": ["strapi:events"],
  "api::seminar.seminar": ["strapi:seminars"],
  "api::publication.publication": ["strapi:publications"],
  "api::partner.partner": ["strapi:partners"],
  "api::team.team": ["strapi:teams"],
  "api::laboratory.laboratory": ["strapi:laboratories"],
  "api::resource.resource": ["strapi:resources"],
  "api::graph-macro.graph-macro": ["strapi:graph-macros"],
  "api::graph-link.graph-link": ["strapi:graph-links"],
};

export async function GET(req) {
  const url = new URL(req.url);
  return new Response(
    JSON.stringify({
      ok: false,
      error: "Use POST",
      hint: "Send POST with the x-revalidate-secret header. The ?secret= query parameter is no longer accepted by default.",
      example: `curl -X POST -H "x-revalidate-secret: $REVALIDATION_SECRET" ${url.origin}${url.pathname}`,
    }),
    {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );
}

function isSafePath(value) {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("..") &&
    !value.includes("\\") &&
    !value.includes("?") &&
    !value.includes("#")
  );
}

function getPayloadModel(payload) {
  if (!payload || typeof payload !== "object") return null;
  const model = payload.uid || payload.data?.uid || payload.model || payload.data?.model;
  return typeof model === "string" ? model : null;
}

function derivePathsFromPayload(payload) {
  const model = getPayloadModel(payload);
  return Object.hasOwn(MODEL_PATH_MAP, model) ? MODEL_PATH_MAP[model] : [];
}

function deriveTagsFromPayload(payload) {
  const model = getPayloadModel(payload);
  if (!model) return [];

  const mappedTags = MODEL_TAG_MAP[model];
  if (mappedTags) return mappedTags;

  // Single types keep their REST endpoint name in the UID's second segment
  // (api::home-page.home-page -> /home-page).
  const name = model.startsWith("api::") ? model.split(".")[1] : null;
  return name ? [`strapi:${name}`] : [];
}

async function revalidateItems({ paths = [], tags = [] }) {
  const dedupedPaths = Array.from(new Set(paths.filter(Boolean)));
  const dedupedTags = Array.from(new Set(tags.filter(Boolean)));

  for (const p of dedupedPaths) {
    revalidatePath(p, p.includes("[") ? "page" : undefined);
  }

  for (const t of dedupedTags) {
    revalidateTag(t, "max");
  }

  return { paths: dedupedPaths, tags: dedupedTags };
}

export async function POST(req) {
  try {
    const ALLOWED_SECRET = process.env.REVALIDATION_SECRET;
    if (!ALLOWED_SECRET) {
      console.error("Revalidate: REVALIDATION_SECRET not set");
      return new Response(JSON.stringify({ error: "REVALIDATION_SECRET not set" }), { status: 500 });
    }

    const url = new URL(req.url);
    const headerSecret = req.headers.get("x-revalidate-secret") || "";
    const querySecret = url.searchParams.get("secret") || "";
    // Query strings end up in proxy logs and browser history. Keep the escape
    // hatch only for an old webhook that has not been migrated yet.
    const allowQuerySecret = process.env.REVALIDATION_ALLOW_QUERY_SECRET === "true";
    const secret = headerSecret || (allowQuerySecret ? querySecret : "");

    if (!safeEqual(secret, ALLOWED_SECRET)) {
      console.warn("Revalidate: unauthorized", {
        path: url.pathname,
        hasSecretParam: url.searchParams.has("secret"),
        hasHeader: !!headerSecret,
      });
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (!headerSecret && querySecret) {
      console.warn(
        "Revalidate: accepted a ?secret= query parameter. Move it to the x-revalidate-secret header."
      );
    }

    console.info("Revalidate: accepted", { path: url.pathname });

    const rawBody = await req.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) ? rawBody : {};
    const explicitPaths = (
      Array.isArray(body.paths) ? body.paths : body.path ? [body.path] : []
    ).filter(isSafePath);
    const explicitTags = (
      Array.isArray(body.tags) ? body.tags : body.tags ? [body.tags] : []
    ).filter((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 200);

    const inferredPaths = derivePathsFromPayload(body) || [];
    const inferredTags = deriveTagsFromPayload(body) || [];
    const targets = explicitPaths.length || inferredPaths.length ? [...explicitPaths, ...inferredPaths] : DEFAULT_PATHS;

    const { paths, tags } = await revalidateItems({
      paths: targets,
      tags: [...explicitTags, ...inferredTags],
    });

    // The graph lives in a module-level snapshot that `revalidatePath` cannot
    // reach. Drop it after any content change so the next request rebuilds it
    // from the freshly published records instead of serving stale topology for
    // up to the snapshot TTL.
    clearKnowledgeGraphSnapshot();

    return new Response(
      JSON.stringify({ revalidated: true, paths, tags, inferred: inferredPaths, inferredTags }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Revalidate webhook error", error);
    return new Response(JSON.stringify({ error: error?.message || "Revalidate failed" }), { status: 500 });
  }
}
