import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export function fileContentSha256(contents: string): string {
  return bytesToHex(sha256(utf8ToBytes(contents)));
}

function fileContentRevision(contents: string): string {
  return `${contents.length}:${fileContentSha256(contents)}`;
}

export function projectFileCacheKey(cwd: string, relativePath: string, contents: string): string {
  return `${cwd}:${relativePath}:${fileContentRevision(contents)}`;
}
