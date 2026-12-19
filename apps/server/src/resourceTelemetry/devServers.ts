import type { HostDevServer } from "@t3tools/contracts";

const SERVES =
  /\/\.bin\/(?:(?:next|astro|nuxt|remix|react-router|expo|wrangler|storybook|gatsby) (?:dev|start|serve|develop)\b|vite(?= |$)(?! (?:build|optimize)\b)|(?:webpack-dev-server|http-server|serve)(?= |$))|^next-server\b|\bhttp\.server\b|\bmanage\.py runserver\b|\buvicorn /;

/** The folder that holds `node_modules`; a path can contain spaces, so cut at the last ` /`. */
const checkoutName = (command: string) => {
  const head = /^(.*?)\/node_modules\//.exec(command)?.[1];
  return (
    head
      ?.slice(head.lastIndexOf(" /") + 1)
      .split("/")
      .at(-1) || null
  );
};

/**
 * Dev servers in `ps -axo pid=,ppid=,command=` output, whoever started them. One command often
 * runs as a parent and workers, so a server under another server is not counted again.
 */
export function devServersFrom(ps: string): ReadonlyArray<HostDevServer> {
  const rows = new Map(
    [...ps.matchAll(/^ *(\d+) +(\d+) (.*)$/gm)].map(
      ([, pid, parent, command]) =>
        [Number(pid), { parent: Number(parent), command: command!.trim() }] as const,
    ),
  );
  const serves = (pid: number) => SERVES.test(rows.get(pid)?.command ?? "");
  const hasServerAbove = (pid: number) => {
    const seen = new Set<number>();
    for (let up = rows.get(pid)?.parent; up && !seen.has(up); up = rows.get(up)?.parent) {
      if (serves(up)) return true;
      seen.add(up);
    }
    return false;
  };
  return [...rows].flatMap(([pid, { command }]) => {
    if (!serves(pid) || hasServerAbove(pid)) return [];
    const port = Number(/(?:--port|-p)[ =](\d+)/.exec(command)?.[1]);
    return [{ name: checkoutName(command) ?? command.split(" ")[0]!, port: port || null }];
  });
}
