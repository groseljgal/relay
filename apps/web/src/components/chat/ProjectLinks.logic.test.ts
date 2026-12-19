import { describe, expect, it } from "vite-plus/test";

import {
  parseLinkUrl,
  parseToolUrl,
  projectLinksKey,
  resolveProjectTools,
} from "./ProjectLinks.logic";

describe("project tools", () => {
  const identity = { canonicalKey: "github.com/acme/app" };
  const urls = (...args: Parameters<typeof resolveProjectTools>) =>
    Object.fromEntries(resolveProjectTools(...args).map(({ name, url }) => [name, url]));

  it("always offers the same four, on this project's own pages where they are known", () => {
    expect(Object.keys(urls(null, undefined))).toEqual(["GitHub", "Vercel", "Supabase", "Figma"]);
    expect(urls(identity, [{ url: "https://vercel.com/acme/app" }])).toMatchObject({
      GitHub: "https://github.com/acme/app",
      Vercel: "https://vercel.com/acme/app",
      Figma: "https://www.figma.com/files",
    });
    expect(urls({ canonicalKey: "gitlab.com/acme/app" }, undefined).GitHub).toBe(
      "https://github.com/",
    );
  });

  it("ignores a saved link that belongs to none of them", () => {
    expect(urls(null, [{ url: "javascript:alert(1)" }, { url: "https://linear.app" }])).toEqual(
      urls(null, undefined),
    );
  });

  it("completes a typed address and turns away what is not one", () => {
    expect(parseLinkUrl(" vercel.com/acme ")).toBe("https://vercel.com/acme");
    expect(parseLinkUrl("localhost:3000")).toBe("http://localhost:3000/");
    for (const typed of ["", "notes", "two words.com", "javascript:alert(1)", "file:///etc/hosts"])
      expect(parseLinkUrl(typed)).toBeNull();
    expect(parseToolUrl("Figma", "figma.com/design/1")).toBe("https://figma.com/design/1");
    expect(parseToolUrl("Figma", "https://figma.com.example.org/1")).toBeNull();
  });

  it("keys links by repository, or by folder without one", () => {
    expect(projectLinksKey({ workspaceRoot: "/work/app", repositoryIdentity: identity })).toBe(
      "github.com/acme/app",
    );
    expect(projectLinksKey({ workspaceRoot: "/work/notes" })).toBe("/work/notes");
  });
});
