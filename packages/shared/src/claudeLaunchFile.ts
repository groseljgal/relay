import {
  CLAUDE_LAUNCH_FILE_NAME,
  ClaudeLaunchConfiguration,
  ClaudeLaunchFile,
  type OfferedProjectScript,
  T3_PROJECT_FILE_NAME,
  type T3ProjectFileScript,
} from "@t3tools/contracts";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { fromLenientJson } from "./schemaJson.ts";

const decodeFile = Schema.decodeExit(fromLenientJson(ClaudeLaunchFile));
const decodeConfiguration = Schema.decodeUnknownOption(ClaudeLaunchConfiguration);

const quoteWord = (word: string) =>
  /^[\w./:@%+=,-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

function previewUrl({ url, port }: ClaudeLaunchConfiguration): string | undefined {
  if (url !== undefined && /^https?:\/\//i.test(url) && URL.canParse(url)) return url;
  return port === undefined ? undefined : `http://localhost:${port}`;
}

/** The shell command that starts a server; null when there is none to start. */
// ponytail: POSIX shells only; PowerShell would need `$env:NAME=` instead of `NAME=value command`.
function launchCommand(configuration: ClaudeLaunchConfiguration): string | null {
  const { runtimeExecutable, program, port } = configuration;
  const words =
    runtimeExecutable !== undefined
      ? [runtimeExecutable, ...(configuration.runtimeArgs ?? [])]
      : program !== undefined
        ? ["node", program, ...(configuration.args ?? [])]
        : null;
  if (words === null) return null;
  // Claude passes the port to the server this way, and servers that read it would start elsewhere.
  const env = Object.entries({
    ...(port === undefined ? {} : { PORT: String(port) }),
    ...configuration.env,
  });
  const folder = (configuration.cwd ?? "")
    .trim()
    .replace(/^\$\{workspaceFolder\}\/*/, "")
    .replace(/^(?:\.\/+)+|^\.$/, "");
  const parts = [...words, ...env.flat(), folder];
  // A line break typed into a terminal would run the first half as its own command.
  if (parts.some((part) => /\p{Cc}/u.test(part))) return null;
  if (env.some(([name]) => !/^[A-Za-z_]\w*$/.test(name))) return null;
  return [
    ...(folder === "" ? [] : ["cd", "--", quoteWord(folder), "&&"]),
    ...env.map(([name, value]) => `${name}=${value === "" ? "" : quoteWord(value)}`),
    ...words.map(quoteWord),
  ].join(" ");
}

/** Project actions for the dev servers in `.claude/launch.json`; none when it cannot be read. */
export function claudeLaunchScripts(contents: string): ReadonlyArray<T3ProjectFileScript> {
  const file = decodeFile(contents);
  if (Exit.isFailure(file)) return [];
  return file.value.configurations.flatMap((entry) => {
    const configuration = Option.getOrNull(decodeConfiguration(entry));
    const command = configuration === null ? null : launchCommand(configuration);
    if (configuration === null || command === null) return [];
    const url = previewUrl(configuration);
    return [
      {
        name: configuration.name,
        command,
        // A server ends with its thread, as in Claude's app, and gets a terminal of its own, so
        // `cd` always starts at the checkout.
        stopOnSettle: true,
        ...(url === undefined ? {} : { previewUrl: url, autoOpenPreview: true }),
      },
    ];
  });
}

/** Everything a checkout offers for import. A name in both files is `t3.json`'s. */
export function offeredProjectScripts(
  t3Scripts: ReadonlyArray<T3ProjectFileScript>,
  launchScripts: ReadonlyArray<T3ProjectFileScript>,
): ReadonlyArray<OfferedProjectScript> {
  const taken = new Set(t3Scripts.map((script) => script.name.toLowerCase()));
  return [
    ...t3Scripts.map((script) => ({ ...script, source: T3_PROJECT_FILE_NAME }) as const),
    ...launchScripts
      .filter((script) => !taken.has(script.name.toLowerCase()))
      .map((script) => ({ ...script, source: CLAUDE_LAUNCH_FILE_NAME }) as const),
  ];
}
