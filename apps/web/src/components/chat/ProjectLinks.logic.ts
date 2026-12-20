import type { ProjectId, ProjectLink, RepositoryIdentity, ThreadId } from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";

/** Links are saved per repository, so a worktree or a second checkout shares them. */
export const projectLinksKey = (project: {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: Pick<RepositoryIdentity, "canonicalKey"> | null | undefined;
}) => project.repositoryIdentity?.canonicalKey ?? project.workspaceRoot;

/**
 * Where the thread that leads the project is saved. It is found by the project it belongs to: the
 * key it was saved under is the folder, and becomes the repository once the folder gets a remote.
 */
export function findProjectLeads<Thread extends { readonly projectId: ProjectId }>(
  leads: Readonly<Record<string, ThreadId>>,
  projectIds: ReadonlyArray<ProjectId>,
  threadOf: (id: ThreadId) => Thread | null | undefined,
): ReadonlyArray<{ readonly key: string; readonly thread: Thread }> {
  return Object.entries(leads).flatMap(([key, id]) => {
    const thread = threadOf(id);
    return thread && projectIds.includes(thread.projectId) ? [{ key, thread }] : [];
  });
}

const webUrl = (raw: string) => {
  if (!URL.canParse(raw)) return null;
  const url = new URL(raw);
  return url.protocol === "https:" || url.protocol === "http:" ? url : null;
};

/** What was typed, as a link to open: `vercel.com/acme` gets https, `localhost:3000` gets http. */
export function parseLinkUrl(typed: string): string | null {
  const raw = typed.trim();
  if (raw === "" || /\s/.test(raw)) return null;
  // `localhost:3000` parses as a URL with the scheme "localhost", so look for the slashes.
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) return webUrl(raw)?.href ?? null;
  const url = webUrl(`https://${raw}`);
  if (!url) return null;
  if (isLoopbackHost(url.hostname)) return webUrl(`http://${raw}`)?.href ?? null;
  // Also turns away `javascript:alert(1)`, whose "port" is not a number, and single words.
  return url.hostname.includes(".") ? url.href : null;
}

/** The services every project starts with, and where each opens until the project has a page. */
const KNOWN = [
  { name: "GitHub", host: "github.com", home: "https://github.com/" },
  { name: "Vercel", host: "vercel.com", home: "https://vercel.com/dashboard" },
  { name: "Supabase", host: "supabase.com", home: "https://supabase.com/dashboard/projects" },
  { name: "Figma", host: "figma.com", home: "https://www.figma.com/files" },
] as const;
export type KnownService = (typeof KNOWN)[number]["name"];

export interface ProjectService {
  /** Names the same service in every project, so changing project changes the page, not the service. */
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly known: KnownService | null;
  /** The project has its own page here, set by hand, learned, or known from its repository. */
  readonly connected: boolean;
}

const hostOf = (url: string) => webUrl(url)?.hostname.replace(/^www\./, "") ?? null;
const knownAt = (url: string) => KNOWN.find(({ host }) => host === hostOf(url));

export function resolveProjectServices(
  identity: Pick<RepositoryIdentity, "canonicalKey" | "webUrl"> | null | undefined,
  saved: ReadonlyArray<ProjectLink> | undefined = [],
): ReadonlyArray<ProjectService> {
  const repository = identity?.canonicalKey.startsWith("github.com/")
    ? (webUrl(identity.webUrl ?? "")?.href ?? `https://${identity.canonicalKey}`)
    : undefined;
  const taken = new Set<ProjectLink>();
  const known = KNOWN.flatMap(({ name, host, home }): ProjectService[] => {
    const link = saved.find(({ url }) => hostOf(url) === host);
    if (link) taken.add(link);
    if (link?.hidden) return [];
    const url = link?.url ?? (name === "GitHub" ? repository : undefined);
    return [
      {
        id: name,
        name: link?.name ?? name,
        url: url ?? home,
        known: name,
        connected: url !== undefined,
      },
    ];
  });
  const added = saved.flatMap((link): ProjectService[] => {
    const host = hostOf(link.url);
    if (taken.has(link) || link.hidden || host === null) return [];
    const name = link.name ?? host;
    return [
      {
        id: `added:${name}`,
        name,
        url: link.url,
        known: knownAt(link.url)?.name ?? null,
        connected: true,
      },
    ];
  });
  return [...known, ...added];
}

/** The saved links after a service was added, changed or, with no `next`, taken off. */
export function saveProjectService(
  saved: ReadonlyArray<ProjectLink> | undefined = [],
  service: ProjectService | null,
  next: { readonly name: string; readonly url: string } | null,
): ReadonlyArray<ProjectLink> {
  const host = service?.known ? KNOWN.find(({ name }) => name === service.known)?.host : null;
  const at = saved.findIndex((link) =>
    service === null
      ? false
      : service.id === service.known
        ? hostOf(link.url) === host
        : link.url === service.url && (link.name ?? hostOf(link.url)) === service.name,
  );
  const link: ProjectLink | null =
    next === null
      ? service?.id === service?.known && service
        ? { url: KNOWN.find(({ name }) => name === service.known)!.home, hidden: true }
        : null
      : knownAt(next.url)?.name === next.name
        ? { url: next.url }
        : { url: next.url, name: next.name };
  const links = link === null ? [] : [link];
  return at === -1
    ? [...saved, ...links]
    : [...saved.slice(0, at), ...links, ...saved.slice(at + 1)];
}

// Pages of Vercel itself, which look like `team/project` in the address.
const VERCEL_OWN =
  /^(?:account|api|blog|changelog|contact|customers|dashboard|docs|domains|enterprise|guides|home|integrations|kb|legal|login|marketplace|new|oauth|partners|pricing|products|resources|security|signup|solutions|sso|teams|templates)$/;
const VERCEL_TEAM_PAGE =
  /^(?:~|activity|ai|analytics|deployments|logs|observability|settings|storage|stores|usage)$/;

/**
 * The project's page a visit shows, or null. Opening the project once on Vercel, Supabase or Figma
 * is how Relay learns where it lives; GitHub is known from the repository.
 */
export function learnServicePage(service: KnownService, visited: string): string | null {
  const url = webUrl(visited);
  if (url === null || knownAt(visited)?.name !== service) return null;
  const [first = "", second = "", third = ""] = url.pathname.split("/").filter(Boolean);
  switch (service) {
    case "Vercel":
      return first !== "" &&
        second !== "" &&
        !VERCEL_OWN.test(first) &&
        !VERCEL_TEAM_PAGE.test(second)
        ? `https://vercel.com/${first}/${second}`
        : null;
    case "Supabase":
      return first === "dashboard" && second === "project" && /^[a-z]{20}$/.test(third)
        ? `https://supabase.com/dashboard/project/${third}`
        : null;
    case "Figma":
      return /^(?:design|file|board|slides)$/.test(first) && second !== ""
        ? `https://www.figma.com${url.pathname}`
        : null;
    case "GitHub":
      return null;
  }
}

/**
 * Where a service starts loading. GitHub answers a signed-out visitor of a private repository with
 * "404", so its pages go through the sign-in, which sends someone already signed in straight on.
 */
export function serviceEntryUrl(page: string): string {
  const url = webUrl(page);
  if (url === null || hostOf(page) !== "github.com" || /^\/(?:login\b|$)/.test(url.pathname))
    return page;
  return `https://github.com/login?return_to=${encodeURIComponent(url.pathname + url.search)}`;
}
