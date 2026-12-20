import type { RepositoryIdentity, ServerSettings } from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";

/** Links are saved per repository, so a worktree or a second checkout shares them. */
export const projectLinksKey = (project: {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: Pick<RepositoryIdentity, "canonicalKey"> | null | undefined;
}) => project.repositoryIdentity?.canonicalKey ?? project.workspaceRoot;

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

/** The sites a project lives on, in the order they are shown, and where each opens until it is set. */
const TOOLS = [
  { name: "GitHub", host: "github.com", home: "https://github.com/" },
  { name: "Vercel", host: "vercel.com", home: "https://vercel.com/dashboard" },
  { name: "Supabase", host: "supabase.com", home: "https://supabase.com/dashboard/projects" },
  { name: "Figma", host: "figma.com", home: "https://www.figma.com/files" },
] as const;
export type ProjectToolName = (typeof TOOLS)[number]["name"];
export const PROJECT_TOOL_NAMES: ReadonlyArray<ProjectToolName> = TOOLS.map(({ name }) => name);
export interface ProjectTool {
  readonly name: ProjectToolName;
  readonly url: string;
}

const isOn = (url: string, host: string) => webUrl(url)?.hostname.replace(/^www\./, "") === host;

/** The project's page on each tool. GitHub is known from the repository. */
export function resolveProjectTools(
  identity: Pick<RepositoryIdentity, "canonicalKey" | "webUrl"> | null | undefined,
  saved: ServerSettings["projectLinks"][string] | undefined,
): ReadonlyArray<ProjectTool> {
  const repository = identity?.canonicalKey.startsWith("github.com/")
    ? (webUrl(identity.webUrl ?? "")?.href ?? `https://${identity.canonicalKey}`)
    : undefined;
  return TOOLS.map(({ name, host, home }) => ({
    name,
    url:
      saved?.find((link) => isOn(link.url, host))?.url ??
      (name === "GitHub" ? repository : undefined) ??
      home,
  }));
}

/** An address that belongs to the tool, or null: a Figma button never opens another site. */
export function parseToolUrl(name: ProjectToolName, typed: string): string | null {
  const url = parseLinkUrl(typed);
  const host = TOOLS.find((tool) => tool.name === name)?.host;
  return url !== null && host !== undefined && isOn(url, host) ? url : null;
}
