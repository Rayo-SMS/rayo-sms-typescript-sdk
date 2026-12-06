/**
 * Generates src/generated/openapi.ts from the API's published OpenAPI spec.
 *
 * Usage: npm run generate:types -- <path-or-https-url-of-openapi.yaml>
 *        (or set OPENAPI_SPEC instead of passing an argument)
 *
 * Every brand publishes the same API under its own name and domains, and this SDK works with all of
 * them. So before generating, the script removes what is specific to the brand whose spec it reads:
 * code samples, the info and servers sections, descriptions that name the brand, and parameters
 * whose name carries a brand domain (the callback signature header). It then fails if the output
 * still names the brand, so a new brand-specific text in the spec cannot slip into the SDK.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import openapiTS, { astToString } from "openapi-typescript";
import { parse } from "yaml";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = Record<string, Json>;

const OUTPUT = fileURLToPath(new URL("../src/generated/openapi.ts", import.meta.url));

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function loadSpec(source: string): Promise<JsonObject> {
  let text: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source) && !source.startsWith("https://")) {
    throw new Error(`${source}: give a local path or an https URL`);
  }
  if (source.startsWith("https://")) {
    const response = await fetch(source);
    if (!response.ok)
      throw new Error(`Could not download ${source}: HTTP ${String(response.status)}`);
    text = await response.text();
  } else {
    text = await readFile(source, "utf8");
  }
  const spec = parse(text) as Json;
  if (!isObject(spec)) throw new Error(`${source} is not an OpenAPI document`);
  return spec;
}

/**
 * The brand's name, from the spec's title, and its domains, from the servers section: each server
 * host's last two labels (`api.example.com` gives `example.com`), which the brand's other hosts
 * share. Each domain also counts with dashes for dots, as in the signature header
 * `X-app-example-com-Signature`. Hosts the spec merely links to, such as developer.mozilla.org, are
 * not the brand's and are left alone.
 */
function brandMarkers(spec: JsonObject): string[] {
  const info = isObject(spec.info) ? spec.info : {};
  const markers = new Set<string>();
  if (typeof info.title === "string") markers.add(info.title.replace(/\s+API$/, "").trim());
  const servers = Array.isArray(spec.servers) ? spec.servers : [];
  for (const server of servers) {
    if (!isObject(server) || typeof server.url !== "string") continue;
    const domain = new URL(server.url).hostname.split(".").slice(-2).join(".");
    markers.add(domain);
    markers.add(domain.replaceAll(".", "-"));
  }
  if (markers.size === 0)
    throw new Error("The spec has neither a title nor servers to find the brand in");
  return [...markers].filter((marker) => marker.length > 0);
}

function mentionsBrand(value: string, markers: string[]): boolean {
  const lower = value.toLowerCase();
  return markers.some((marker) => lower.includes(marker.toLowerCase()));
}

function isBrandParameter(value: Json | undefined, markers: string[]): boolean {
  return isObject(value) && typeof value.name === "string" && mentionsBrand(value.name, markers);
}

/**
 * Removes brand-specific content in place: code samples, descriptions and summaries that name the
 * brand, parameters whose name does, and array items that refer to the component parameters in
 * `removedRefs`, which the caller has already removed.
 */
function neutralise(node: Json, markers: string[], removedRefs: Set<string>): void {
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i--) {
      const item = node[i];
      if (isBrandParameter(item, markers)) node.splice(i, 1);
      else if (isObject(item) && typeof item.$ref === "string" && removedRefs.has(item.$ref)) {
        node.splice(i, 1);
      } else if (item !== undefined) neutralise(item, markers, removedRefs);
    }
    return;
  }
  if (!isObject(node)) return;
  delete node["x-codeSamples"];
  if (typeof node.description === "string" && mentionsBrand(node.description, markers)) {
    delete node.description;
  }
  if (typeof node.summary === "string" && mentionsBrand(node.summary, markers)) delete node.summary;
  for (const child of Object.values(node)) neutralise(child, markers, removedRefs);
}

async function main(): Promise<void> {
  const source = process.argv[2] ?? process.env.OPENAPI_SPEC;
  if (!source) {
    throw new Error(
      "Pass the OpenAPI spec as an argument or in OPENAPI_SPEC (a path or an https URL)",
    );
  }
  const spec = await loadSpec(source);
  const markers = brandMarkers(spec);

  const info = isObject(spec.info) ? spec.info : {};
  spec.info = { title: "SMS Gateway API", version: info.version ?? "1" };
  delete spec.servers;
  delete spec.tags;
  delete spec.externalDocs;

  const removedRefs = new Set<string>();
  const components = isObject(spec.components) ? spec.components : {};
  if (isObject(components.parameters)) {
    const kept: JsonObject = {};
    for (const [name, parameter] of Object.entries(components.parameters)) {
      if (isBrandParameter(parameter, markers)) removedRefs.add(`#/components/parameters/${name}`);
      else kept[name] = parameter;
    }
    components.parameters = kept;
  }
  neutralise(spec, markers, removedRefs);

  const header = [
    "/**",
    " * Generated by scripts/generate-types.ts from the API's OpenAPI spec. Do not edit by hand:",
    " * run `npm run generate:types -- <spec>` instead.",
    " */",
    "",
  ].join("\n");
  const output =
    header + astToString(await openapiTS(spec as never, { defaultNonNullable: false }));

  const leaks = markers.filter((marker) => mentionsBrand(output, [marker]));
  if (leaks.length > 0) {
    throw new Error(
      `The generated types still name the brand (${leaks.join(", ")}): extend the clean-up`,
    );
  }

  await writeFile(OUTPUT, output);
  console.log(`Generated ${OUTPUT}`);
}

await main();
