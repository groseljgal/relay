import { describe, expect, it } from "vite-plus/test";

import { ProjectId, ThreadId } from "@t3tools/contracts";

import {
  findProjectLeads,
  learnServicePage,
  parseLinkUrl,
  projectLinksKey,
  resolveProjectServices,
  saveProjectService,
  serviceEntryUrl,
} from "./ProjectLinks.logic";

describe("project services", () => {
  const identity = { canonicalKey: "github.com/acme/app" };
  const byName = (...args: Parameters<typeof resolveProjectServices>) =>
    Object.fromEntries(resolveProjectServices(...args).map(({ name, url }) => [name, url]));

  it("starts with the same four, on this project's own pages where they are known", () => {
    expect(Object.keys(byName(null))).toEqual(["GitHub", "Vercel", "Supabase", "Figma"]);
    expect(byName(identity, [{ url: "https://vercel.com/acme/app" }])).toMatchObject({
      GitHub: "https://github.com/acme/app",
      Vercel: "https://vercel.com/acme/app",
      Figma: "https://www.figma.com/files",
    });
    expect(byName({ canonicalKey: "gitlab.com/acme/app" }).GitHub).toBe("https://github.com/");
  });

  it("changes a page, adds a service of the user's own, and takes either off again", () => {
    const at = (saved: ReturnType<typeof saveProjectService>, name: string) =>
      resolveProjectServices(null, saved).find((service) => service.name === name)!;
    let saved = saveProjectService([], at([], "Vercel"), {
      name: "Vercel",
      url: "https://vercel.com/acme/app",
    });
    saved = saveProjectService(saved, null, { name: "Issues", url: "https://linear.app/acme" });
    saved = saveProjectService(saved, at(saved, "Vercel"), {
      name: "Vercel",
      url: "https://vercel.com/acme/site",
    });
    expect(byName(null, saved)).toMatchObject({
      Vercel: "https://vercel.com/acme/site",
      Issues: "https://linear.app/acme",
    });
    saved = saveProjectService(saved, at(saved, "Vercel"), null);
    saved = saveProjectService(saved, at(saved, "Issues"), null);
    expect(Object.keys(byName(null, saved))).toEqual(["GitHub", "Supabase", "Figma"]);
  });

  it("ignores a saved link that is not a web page", () => {
    expect(byName(null, [{ url: "javascript:alert(1)" }])).toEqual(byName(null));
  });

  it("learns a project's page from a visit to it, not from the service's own pages", () => {
    expect(learnServicePage("Vercel", "https://vercel.com/acme/app/deployments?x=1")).toBe(
      "https://vercel.com/acme/app",
    );
    expect(
      learnServicePage(
        "Supabase",
        "https://supabase.com/dashboard/project/abcdefghijklmnopqrst/sql",
      ),
    ).toBe("https://supabase.com/dashboard/project/abcdefghijklmnopqrst");
    expect(learnServicePage("Figma", "https://www.figma.com/design/K3y/App?node-id=1")).toBe(
      "https://www.figma.com/design/K3y/App",
    );
    for (const [service, url] of [
      ["Vercel", "https://vercel.com/docs/functions"],
      ["Vercel", "https://vercel.com/acme/~/settings"],
      ["Vercel", "https://vercel.com/acme"],
      ["Vercel", "https://github.com/login/oauth"],
      ["Supabase", "https://supabase.com/dashboard/projects"],
      ["Figma", "https://www.figma.com/files/recent"],
    ] as const)
      expect(learnServicePage(service, url)).toBeNull();
  });

  it("opens a repository through GitHub's sign-in, so a private one is never a 404", () => {
    expect(serviceEntryUrl("https://github.com/acme/app?tab=readme")).toBe(
      "https://github.com/login?return_to=%2Facme%2Fapp%3Ftab%3Dreadme",
    );
    for (const url of ["https://github.com/", "https://github.com/login", "https://vercel.com/a"])
      expect(serviceEntryUrl(url)).toBe(url);
  });

  it("completes a typed address and turns away what is not one", () => {
    expect(parseLinkUrl("vercel.com/acme")).toBe("https://vercel.com/acme");
    expect(parseLinkUrl("localhost:3000/admin")).toBe("http://localhost:3000/admin");
    for (const typed of ["", "vercel", "two words.com", "javascript:alert(1)", "file:///etc"])
      expect(parseLinkUrl(typed)).toBeNull();
  });

  it("finds the orchestrator of a folder that got a remote since, and no other project's", () => {
    const thread = (id: string, projectId: string) => ({
      id: ThreadId.make(id),
      projectId: ProjectId.make(projectId),
    });
    const threads = [thread("mine", "app"), thread("other", "site")];
    const leads = {
      "/code/app": threads[0]!.id,
      "/code/site": threads[1]!.id,
      "/gone": ThreadId.make("gone"),
    };
    expect(
      findProjectLeads(leads, [ProjectId.make("app")], (id) =>
        threads.find((candidate) => candidate.id === id),
      ).map(({ key, thread: { id } }) => [key, id]),
    ).toEqual([["/code/app", "mine"]]);
  });

  it("keys links by repository, or by folder without one", () => {
    expect(projectLinksKey({ workspaceRoot: "/work/app", repositoryIdentity: identity })).toBe(
      "github.com/acme/app",
    );
    expect(projectLinksKey({ workspaceRoot: "/work/notes" })).toBe("/work/notes");
  });
});
