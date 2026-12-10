import { getPreviewSession } from '@/lib/preview-session';
import { getKnowledgeGraphSource } from '@/lib/strapi';
import { buildKnowledgeGraph } from './model';

const SNAPSHOT_TTL_MS = 5 * 60 * 1000;

let cache = {
  graph: null,
  expiresAt: 0,
};
let inFlight = null;
// Bumped whenever the snapshot is invalidated. A build that started before the
// bump must not populate the cache afterwards, otherwise a revalidation that
// lands mid-build would be undone when that build finishes.
let generation = 0;

async function buildSnapshot() {
  const source = await getKnowledgeGraphSource();
  return buildKnowledgeGraph(source);
}

/**
 * Return the cached graph projection, rebuilding it at most once per TTL.
 *
 * Preview sessions must never see a shared/public snapshot: they bypass the
 * cache and include drafts through the normal Strapi request path. This mirrors
 * the `/api/search-index` behavior.
 */
export async function getKnowledgeGraphSnapshot() {
  const previewSession = await getPreviewSession();

  if (!previewSession && cache.graph && Date.now() < cache.expiresAt) {
    return { graph: cache.graph, preview: false };
  }

  if (previewSession) {
    return { graph: await buildSnapshot(), preview: true };
  }

  // Collapse concurrent cold requests into one Strapi crawl + graph build.
  if (!inFlight) {
    const builtFor = generation;
    let pending;
    pending = buildSnapshot()
      .then((graph) => ({ graph, builtFor }))
      .finally(() => {
        // A later invalidation may already have replaced this slot; only clear
        // it if it still belongs to this build.
        if (inFlight === pending) inFlight = null;
      });
    inFlight = pending;
  }

  const { graph, builtFor } = await inFlight;

  // Do not cache a transient empty/failed build, and drop the result if the
  // graph was invalidated while this build was running.
  if (builtFor === generation && graph.nodes?.length) {
    cache = {
      graph,
      expiresAt: Date.now() + SNAPSHOT_TTL_MS,
    };
  }

  return { graph, preview: false };
}

export function clearKnowledgeGraphSnapshot() {
  cache = { graph: null, expiresAt: 0 };
  inFlight = null;
  generation += 1;
}
