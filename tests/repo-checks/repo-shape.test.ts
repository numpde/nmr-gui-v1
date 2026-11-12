// Repo-checks are executable ownership contracts for this repository shape.
// They intentionally avoid broad generic linting and only protect boundaries
// decided in the design notes.
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = "/repo";

function repoPath(...parts: string[]): string {
  return path.join(repoRoot, ...parts);
}

function listDir(relativePath: string): string[] {
  return readdirSync(repoPath(relativePath)).sort();
}

function readRepoFile(relativePath: string): string {
  return readFileSync(repoPath(relativePath), "utf8");
}

// The entrypoint has one explicit include form; this reader expands only that
// composition so the existing recipe and guard assertions inspect their owners.
const makeModuleInclude = /^include \$\(NMR_GUI_MAKE_ROOT\)(docker\/operations\/make\/[a-z-]+\.mk)$/gm;

function makeModulePaths(entrypoint: string): string[] {
  const modules = Array.from(entrypoint.matchAll(makeModuleInclude), (match) =>
    match[0].slice("include $(NMR_GUI_MAKE_ROOT)".length)
  );
  const directives = entrypoint.split("\n").filter((line) =>
    /^[\t ]*(?:-?include|sinclude)\b/.test(line)
  );
  if (modules.length !== directives.length) {
    throw new Error("Make includes must use the explicit root module form.");
  }
  return modules;
}

function makeSourcePaths(): string[] {
  return ["Makefile", ...makeModulePaths(readRepoFile("Makefile"))];
}

function readMakefile(): string {
  const entrypoint = readRepoFile("Makefile");
  makeModulePaths(entrypoint);
  return entrypoint.replace(
    makeModuleInclude, (_line, modulePath: string) => readRepoFile(modulePath)
  );
}

function walk(relativePath = ""): string[] {
  const absolutePath = repoPath(relativePath);
  if (!existsSync(absolutePath)) {
    return [];
  }

  const entries = readdirSync(absolutePath, { withFileTypes: true });
  const paths: string[] = [];
  for (const entry of entries) {
    const childPath = path.join(relativePath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git") {
        continue;
      }
      paths.push(childPath, ...walk(childPath));
    } else {
      paths.push(childPath);
    }
  }
  return paths.sort();
}

function expectMissing(relativePath: string): void {
  expect(
    existsSync(repoPath(relativePath)),
    `${relativePath} must not exist`
  ).toBe(false);
}

function activeYamlLines(content: string): string[] {
  return content
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
}

function hasYamlKey(content: string, key: string): boolean {
  return activeYamlLines(content).some((line) =>
    new RegExp(`^\\s*${key}:`).test(line)
  );
}

function yamlScalarValue(content: string, key: string): string | undefined {
  const match = activeYamlLines(content)
    .map((line) => line.match(new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`)))
    .find((lineMatch) => lineMatch !== null);
  return match?.[1];
}

function yamlDirectKeyIndent(content: string): number | undefined {
  const firstLine = activeYamlLines(content)[0];
  return firstLine === undefined
    ? undefined
    : (firstLine.match(/^(\s*)/)?.[1]?.length ?? 0) + 2;
}

function hasDirectYamlKey(content: string, key: string): boolean {
  const indent = yamlDirectKeyIndent(content);
  if (indent === undefined) {
    return false;
  }
  return activeYamlLines(content).some((line) =>
    new RegExp(`^\\s{${indent}}${key}:`).test(line)
  );
}

function yamlDirectScalarValue(content: string, key: string): string | undefined {
  const indent = yamlDirectKeyIndent(content);
  if (indent === undefined) {
    return undefined;
  }
  const match = activeYamlLines(content)
    .map((line) =>
      line.match(new RegExp(`^\\s{${indent}}${key}:\\s*(.+?)\\s*$`))
    )
    .find((lineMatch) => lineMatch !== null);
  return match?.[1];
}

function yamlListItems(content: string, key: string): string[] {
  const lines = activeYamlLines(content);
  const items: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined) {
      continue;
    }
    const match = line.match(new RegExp(`^(\\s*)${key}:\\s*$`));
    if (!match) {
      continue;
    }

    const keyIndentText = match[1];
    if (keyIndentText === undefined) {
      continue;
    }
    const keyIndent = keyIndentText.length;
    for (let childIndex = index + 1; childIndex < lines.length; childIndex += 1) {
      const childLine = lines[childIndex];
      if (childLine === undefined) {
        continue;
      }
      const childIndent = childLine.match(/^(\s*)/)?.[1]?.length ?? 0;
      if (childIndent <= keyIndent) {
        break;
      }

      const item = childLine.match(/^\s*-\s+(.+?)\s*$/)?.[1];
      if (item) {
        items.push(item);
      }
    }
  }
  return items;
}

function yamlBlock(content: string, key: string): string {
  const lines = activeYamlLines(content);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined) {
      continue;
    }

    const match = line.match(new RegExp(`^(\\s*)${key}:\\s*(?:.*)$`));
    if (!match) {
      continue;
    }

    const keyIndent = match[1]?.length ?? 0;
    const block = [line];
    for (let childIndex = index + 1; childIndex < lines.length; childIndex += 1) {
      const childLine = lines[childIndex];
      if (childLine === undefined) {
        continue;
      }
      const childIndent = childLine.match(/^(\s*)/)?.[1]?.length ?? 0;
      if (childIndent <= keyIndent) {
        break;
      }
      block.push(childLine);
    }
    return block.join("\n");
  }

  return "";
}

function yamlChildKeys(content: string, key: string): string[] {
  const block = yamlBlock(content, key);
  const lines = block.split("\n");
  const keyLine = lines[0];
  if (keyLine === undefined) {
    return [];
  }

  const keyIndent = keyLine.match(/^(\s*)/)?.[1]?.length ?? 0;
  const childIndent = keyIndent + 2;
  return lines
    .slice(1)
    .map((line) =>
      line.match(new RegExp(`^\\s{${childIndent}}([^\\s:#][^:]*):`))?.[1]
    )
    .filter((childKey): childKey is string => childKey !== undefined);
}

function yamlChildScalarEntries(content: string, key: string): [string, string][] {
  const block = yamlBlock(content, key);
  const lines = block.split("\n");
  const keyLine = lines[0];
  if (keyLine === undefined) {
    return [];
  }

  const keyIndent = keyLine.match(/^(\s*)/)?.[1]?.length ?? 0;
  const childIndent = keyIndent + 2;
  return lines
    .slice(1)
    .map((line) =>
      line.match(new RegExp(`^\\s{${childIndent}}([^\\s:#][^:]*):\\s+(.+?)\\s*$`))
    )
    .filter((match): match is RegExpMatchArray => match !== null)
    .map((match) => [match[1] ?? "", match[2] ?? ""]);
}

function expectUniqueKeys(entries: [string, string][], context: string): void {
  const keys = entries.map(([key]) => key);
  expect(new Set(keys).size, context).toBe(keys.length);
}

function expectUniqueValues(values: string[], context: string): void {
  expect(new Set(values).size, context).toBe(values.length);
}

function yamlScalarValueText(content: string, key: string): string | undefined {
  const value = yamlScalarValue(content, key);
  return value === undefined ? undefined : stripWholeScalarQuotes(value);
}

type ComposeBindMount = Readonly<{
  source: string;
  target: string;
  readOnly: boolean;
  createHostPath: string | undefined;
}>;

function composeBindMounts(service: string): ComposeBindMount[] {
  const volumes = yamlBlock(service, "volumes");
  if (volumes === "") return [];
  const lines = activeYamlLines(volumes);
  const volumesLine = lines[0];
  if (volumesLine === undefined) return [];
  const itemIndent = (volumesLine.match(/^(\s*)/)?.[1]?.length ?? 0) + 2;
  const mounts: ComposeBindMount[] = [];

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (
      line === undefined ||
      line.match(new RegExp(`^\\s{${itemIndent}}- type: bind\\s*$`)) === null
    ) {
      continue;
    }
    const item = [line.replace("- type: bind", "type: bind")];
    for (let childIndex = index + 1; childIndex < lines.length; childIndex += 1) {
      const child = lines[childIndex];
      if (child === undefined) continue;
      const childIndent = child.match(/^(\s*)/)?.[1]?.length ?? 0;
      if (childIndent <= itemIndent) break;
      item.push(child);
    }
    const itemBlock = item.join("\n");
    const source = yamlScalarValueText(itemBlock, "source");
    const target = yamlScalarValueText(itemBlock, "target");
    if (source === undefined || target === undefined) {
      throw new Error("Long-form bind mount must publish source and target.");
    }
    mounts.push({
      source,
      target,
      readOnly: yamlScalarValueText(itemBlock, "read_only") === "true",
      createHostPath: yamlScalarValueText(itemBlock, "create_host_path")
    });
  }
  return mounts;
}

function expectReadOnlyComposeBind(
  service: string,
  source: string,
  target: string
): void {
  expect(composeBindMounts(service)).toContainEqual({
    source,
    target,
    readOnly: true,
    createHostPath: "false"
  });
}

function stripWholeScalarQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function composeServiceNames(content: string): string[] {
  return yamlChildKeys(content, "services");
}

function composeServiceBlock(content: string, serviceName: string): string {
  return yamlBlock(yamlBlock(content, "services"), serviceName);
}

function hasInlineYamlList(content: string, key: string): boolean {
  return activeYamlLines(content).some((line) =>
    new RegExp(`^\\s*${key}:\\s*\\[`).test(line)
  );
}

function makeRecipeBlocksForTarget(makefile: string, target: string): string[][] {
  const lines = makefile.split("\n");
  const recipeBlocks: string[][] = [];
  let activeBlock: string[] | undefined;

  for (const line of lines) {
    const rule = line.match(/^([^#\t ][^:]*):/);
    if (rule !== null) {
      const ownsTarget = rule[1]?.trim().split(/\s+/).includes(target) ?? false;
      activeBlock = ownsTarget ? [] : undefined;
      if (activeBlock !== undefined) {
        recipeBlocks.push(activeBlock);
      }
      continue;
    }
    if (activeBlock !== undefined && line.startsWith("\t")) {
      activeBlock.push(line);
    } else if (
      activeBlock !== undefined &&
      line.trim() !== "" &&
      !line.trimStart().startsWith("#")
    ) {
      activeBlock = undefined;
    }
  }
  return recipeBlocks;
}

function makeRecipeLinesForTarget(makefile: string, target: string): string[] {
  const recipeOwners = makeRecipeBlocksForTarget(makefile, target).filter(
    (lines) => lines.length > 0
  );
  if (recipeOwners.length > 1) {
    throw new Error(`Make target ${target} has more than one recipe owner.`);
  }
  return recipeOwners[0] ?? [];
}

function makeLogicalRecipeForTarget(makefile: string, target: string): string {
  return makeRecipeLinesForTarget(makefile, target)
    .join("\n")
    .replace(/\\\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function makePrerequisiteWordsForTarget(
  makefile: string,
  target: string
): string[] {
  const logicalMakefile = makefile.replace(/\\\n[\t ]*/g, " ");
  const prerequisites: string[] = [];
  for (const line of logicalMakefile.split("\n")) {
    const rule = line.match(/^([^#\t ][^:]*):\s*(.*?)\s*$/);
    if (
      rule === null ||
      !(rule[1]?.trim().split(/\s+/).includes(target) ?? false)
    ) {
      continue;
    }
    const rightHandSide = rule[2] ?? "";
    if (/^[A-Za-z_][A-Za-z0-9_]*\s*(?::=|\+=|\?=|=)/.test(rightHandSide)) {
      continue;
    }
    prerequisites.push(
      ...rightHandSide.split(/\s+/).filter((word) => word !== "" && word !== "|")
    );
  }
  return prerequisites;
}

function makeDefineBody(makefile: string, name: string): string {
  const bodies = Array.from(
    makefile.matchAll(
      new RegExp(`^define ${name}\\n([\\s\\S]*?)^endef$`, "gm")
    ),
    (match) => match[1] ?? ""
  );
  if (bodies.length !== 1) {
    throw new Error(`Makefile must define ${name} exactly once.`);
  }
  return bodies[0] ?? "";
}

const dockerContextBoundaries = [
  "RUN_BOUNDED_INTEGRATION",
  "RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK"
];
const dockerContextSelection =
  '$(LOCAL_DOCKER_LOCK) $(if $(NMR_GUI_DOCKER_ENDPOINT_ID),,--context "$${DOCKER_CONTEXT:-}")';

function expectOuterDockerContextSelection(makefile: string): void {
  const executableMake = makefile.split("\n")
    .filter((line) => !line.trimStart().startsWith("#")).join("\n");
  const references = (source: string) => source.match(/\bDOCKER_CONTEXT\b/g) ?? [];
  expect(executableMake.match(/^unexport DOCKER_CONTEXT$/gm)).toHaveLength(1);
  const helpRecipe = makeRecipeLinesForTarget(executableMake, "help").join("\n");
  expect(helpRecipe).toContain("'  Docker commands require DOCKER_CONTEXT=<local-context>.'");
  expect(references(helpRecipe)).toHaveLength(1);
  for (const boundary of dockerContextBoundaries) {
    const body = makeDefineBody(executableMake, boundary);
    expect(body.split(dockerContextSelection)).toHaveLength(2);
    expect(references(body)).toHaveLength(1);
  }
  expect(references(executableMake)).toHaveLength(4);
}

function makePhonyTargets(makefile: string): Set<string> {
  const logicalMakefile = makefile.replace(/\\\n[\t ]*/g, " ");
  return new Set(
    Array.from(logicalMakefile.matchAll(/^\.PHONY:\s*(.*)$/gm))
      .flatMap((match) => match[1]?.trim().split(/\s+/) ?? [])
      .filter(Boolean)
  );
}

function makeSimpleVariables(makefile: string): Map<string, string> {
  const variables = new Map<string, string>();
  for (const line of makefile.split("\n")) {
    const match = line.match(
      /^(?:override\s+)?([A-Z0-9_]+)\s*(?::=|=)\s*(\S.*?)\s*$/
    );
    if (match?.[1] !== undefined && match[2] !== undefined) {
      variables.set(match[1], match[2]);
    }
  }
  return variables;
}

function makeVariableWords(makefile: string, variableName: string): string[] {
  const lines = makefile.split("\n");
  const words: string[] = [];
  let inVariable = false;
  for (const line of lines) {
    const firstLineMatch = line.match(
      new RegExp(`^${variableName}\\s*(?::=|=)\\s*(.*?)\\s*(\\\\)?$`)
    );
    if (firstLineMatch !== null) {
      inVariable = firstLineMatch[2] !== undefined;
      words.push(...makeWords(firstLineMatch[1] ?? ""));
      if (!inVariable) {
        break;
      }
      continue;
    }
    if (!inVariable) {
      continue;
    }
    const continuationMatch = line.match(/^\s+(.*?)\s*(\\)?$/);
    if (continuationMatch === null) {
      break;
    }
    words.push(...makeWords(continuationMatch[1] ?? ""));
    inVariable = continuationMatch[2] !== undefined;
    if (!inVariable) {
      break;
    }
  }
  return words;
}

function yamlShellScriptLines(content: string, key: string): string[] {
  const blockLines = yamlBlock(content, key).split("\n");
  const literalLineIndex = blockLines.findIndex((line) => /^\s*-\s+\|\s*$/.test(line));
  if (literalLineIndex < 0) {
    return [];
  }

  return blockLines
    .slice(literalLineIndex + 1)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function makeWords(value: string): string[] {
  return value
    .replace(/\\$/, "")
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

function expectNpmDepsCommandContract(
  serviceName: string,
  scriptLines: string[],
  expectedScriptLines: string[]
): void {
  const tempWorkdir = "/tmp/app-work";
  const npmCommandLines = scriptLines.filter((line) =>
    line.startsWith("npm ")
  );
  const npmIndex = scriptLines.indexOf(npmCommandLines[0] ?? "");
  const outputCopyWords = scriptLines.at(-1)?.split(/\s+/) ?? [];
  const expectedOutputDestination = outputCopyWords.at(-1);

  expect(scriptLines, `${serviceName} reviewed shell script`).toEqual(
    expectedScriptLines
  );
  expect(scriptLines[0], `${serviceName} must create a temp workdir`).toBe(
    `mkdir -p ${tempWorkdir}`
  );
  const inputCopyIndex = scriptLines.findIndex((line) => {
    const words = line.split(/\s+/);
    return words[0] === "cp" && words.includes("-a") && words[words.length - 2] === "/input/." &&
      words[words.length - 1] === `${tempWorkdir}/`;
  });
  const cdIndex = scriptLines.findIndex((line) => line === `cd ${tempWorkdir}`);
  const actualOutputCopyIndex = scriptLines.findIndex((line) => {
    const words = line.split(/\s+/);
    const destination = words[words.length - 1] ?? "";
    return words[0] === "cp" && destination === expectedOutputDestination;
  });

  expect(inputCopyIndex, `${serviceName} must copy /input into the temp workdir`).toBe(1);
  expect(cdIndex, `${serviceName} must run npm from the temp workdir`).toBeGreaterThan(inputCopyIndex);
  expect(npmCommandLines, `${serviceName} npm command count`).toHaveLength(1);
  expect(npmIndex, `${serviceName} must run exactly one reviewed npm command`).toBeGreaterThan(cdIndex);
  expect(npmCommandLines[0], `${serviceName} npm command`).toContain("--ignore-scripts");
  expect(actualOutputCopyIndex, `${serviceName} must copy reviewed artifacts to /out`).toBeGreaterThan(npmIndex);

  expect(expectedOutputDestination, `${serviceName} output destination`).toMatch(
    /^\/out(?:\/|$)/
  );
}

function expectMakeComposeLane(
  makefile: string,
  variableName: string,
  projectVariable: string,
  composeFiles: string[]
): void {
  expect(makeVariableWords(makefile, variableName), variableName).toEqual([
    "$(DOCKER_COMPOSE)",
    "-p",
    projectVariable,
    ...composeFiles.flatMap((composeFile) => ["-f", composeFile])
  ]);
}

function dockerfileArgNames(content: string): Set<string> {
  const args = new Set<string>();
  for (const line of content.split("\n")) {
    const match = line.match(/^ARG\s+(\w+)(?:=.+)?$/);
    if (match?.[1] !== undefined) {
      args.add(match[1]);
    }
  }
  return args;
}

type BaseImageArgMapping = {
  composeArgName: string;
  makeVariableName: string;
};

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

type PackageLock = {
  packages?: Record<string, { resolved?: string; integrity?: string }>;
};

function isNonRegistryPackageSpec(spec: string): boolean {
  return /^(?:git(?:\+|:\/\/)|github:|gitlab:|bitbucket:|gist:|file:|link:|workspace:|https?:\/\/|ssh:\/\/)/i.test(
    spec
  ) || /^[^@\s]+@[^:\s]+:[^:\s]+(?:#.+)?$/.test(spec) ||
    /^(?:\.{1,2}\/|~\/|\/)/.test(spec) ||
    /(?:^|\/)[^/@\s]+\/[^/\s]+(?:#.+)?$/.test(spec) ||
    /\.(?:tgz|tar|tar\.gz)(?:[?#].*)?$/i.test(spec);
}

function isExactSemverLiteral(spec: string): boolean {
  const match = spec.match(
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
  );
  if (!match) {
    return false;
  }
  const prerelease = match[1];
  if (prerelease === undefined) {
    return true;
  }
  return prerelease
    .split(".")
    .every((identifier) => !/^\d+$/.test(identifier) || /^(?:0|[1-9]\d*)$/.test(identifier));
}

function sourceFiles(): string[] {
  return walk("app/src").filter((relativePath) =>
    /\.(ts|tsx)$/.test(relativePath)
  );
}

function importSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const importPattern =
    /(?:import\s+(?:type\s+)?[^'"]*?\s+from\s+|import\s+|import\s*\()\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      specifiers.push(specifier);
    }
  }
  return specifiers;
}

function resolvedSourceImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) {
    return null;
  }
  return path.normalize(path.join(path.dirname(fromFile), specifier));
}

function topLevelProjectEntries(): string[] {
  return listDir(".").filter(
    (entry) => ![".agents", ".codex", ".git"].includes(entry)
  );
}

function reviewedTopLevelEntries(): string[] {
  return readRepoFile("tests/repo-checks/reviewed-top-level.txt")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

describe("repository shape", () => {
  it("checks every explicitly included Make module from the root entrypoint", () => {
    const rootMakefile = readRepoFile("Makefile");
    expect(rootMakefile).toContain(
      "override NMR_GUI_MAKE_ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))"
    );
    const modulePaths = makeSourcePaths().slice(1);
    expect(modulePaths.length).toBeGreaterThan(0);
    expect(new Set(modulePaths).size).toBe(modulePaths.length);
    expect([...modulePaths].sort()).toEqual(walk("docker/operations/make"));
    for (const directive of [
      " include hidden.mk", "\tinclude hidden.mk", "-include hidden.mk", "sinclude hidden.mk"
    ]) {
      expect(() => makeModulePaths(rootMakefile + "\n" + directive)).toThrow(
        "Make includes must use the explicit root module form."
      );
    }
    for (const modulePath of modulePaths) {
      expect(readRepoFile(modulePath)).not.toMatch(/^[\t ]*(?:-?include|sinclude)\b/m);
    }
  });

  it("keeps the top-level project tree reviewed", () => {
    const allowedTopLevelEntries = reviewedTopLevelEntries();
    expectUniqueValues(allowedTopLevelEntries, "reviewed top-level entries");

    for (const entry of topLevelProjectEntries()) {
      expect(allowedTopLevelEntries, `${entry} must be reviewed`).toContain(entry);
    }

    if (existsSync(repoPath("config"))) {
      expect(listDir("config")).toEqual(["runtime"]);
    }
    if (existsSync(repoPath(".github"))) {
      expect(listDir(".github")).toEqual(["workflows"]);
    }
  });

  it("publishes the exact GUI edge-integration receipt", () => {
    expect(listDir("integration")).toEqual(["nmr_edge.v1.json"]);
    const receipt = JSON.parse(readRepoFile("integration/nmr_edge.v1.json"));
    const acceptedEnvironment = [
      "DOCKER_CONTEXT",
      "NMR_API_ORIGIN",
      "NMR_GUI_EDGE_NETWORK",
      "NMR_TOPOLOGY"
    ];
    expect(receipt).toEqual({
      role: "gui",
      schema: "urn:nmr:edge-integration:v1",
      topologies: {
        "dev-local": {
          accepted_environment: acceptedEnvironment,
          check_effects: "read-only",
          check_target: "integration/dev-local/check",
          edge_network: "nmr_gui_edge_dev_local",
          gui_upstream: "http://nmr-gui-dev-local:5177",
          topology_header: "X-Nmr-Gui-Topology",
          up_target: "integration/dev-local/up"
        },
        dev: {
          accepted_environment: acceptedEnvironment,
          check_effects: "read-only",
          check_target: "integration/dev/check",
          edge_network: "nmr_gui_edge_dev",
          gui_upstream: "http://nmr-gui-dev:5177",
          topology_header: "X-Nmr-Gui-Topology",
          up_target: "integration/dev/up"
        },
        web: {
          accepted_environment: acceptedEnvironment,
          check_effects: "read-only",
          check_target: "integration/web/check",
          edge_network: "nmr_gui_edge_web",
          gui_upstream: "http://nmr-gui-web:8080",
          topology_header: "X-Nmr-Gui-Topology",
          up_target: "integration/web/up"
        }
      }
    });
    for (const topology of Object.values(receipt.topologies)) {
      expect(topology).not.toHaveProperty("status_target");
      expect(topology).not.toHaveProperty("down_target");
    }
  });

  it("keeps JavaScript ownership under app", () => {
    expectMissing("package.json");
    expectMissing("package-lock.json");
    expectMissing("tsconfig.json");
    expectMissing("tsconfig.unit.json");
    expectMissing("tsconfig.repo-checks.json");
    expectMissing("vite.config.ts");
    expectMissing("vitest.config.ts");
    expectMissing("playwright.config.ts");
    expectMissing("yarn.lock");
    expectMissing("pnpm-lock.yaml");
    expectMissing("bun.lock");
    expectMissing("bun.lockb");

    expect(statSync(repoPath("app", "package.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "package-lock.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "tsconfig.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "tsconfig.unit.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "tsconfig.repo-checks.json")).isFile()).toBe(
      true
    );
    expect(statSync(repoPath("app", "vite.config.ts")).isFile()).toBe(true);
  });

  it("keeps Docker implementation under the decided roots", () => {
    expect(listDir("docker")).toEqual(["compose", "containers", "operations"]);
    expect(listDir("docker/compose")).toEqual([
      "api-contract.generate.yml",
      "browser.shared.yml",
      "dev-local.up.yml",
      "dev.base.yml",
      "dev.solo.up.yml",
      "dev.up.yml",
      "npm-deps.build-from-package-lock.yml",
      "npm-deps.shared-egress.yml",
      "npm-deps.update-package-lock.yml",
      "shared-edge.yml",
      "tests.depiction-reference-update.yml",
      "tests.depiction.yml",
      "tests.prod-shaped.yml",
      "tests.repo-checks.yml",
      "tests.signed-invitation-browser.yml",
      "tests.signed-job-browser.yml",
      "tests.signed-job-lifecycle.yml",
      "tests.signed-upload-browser.yml",
      "tests.unit.yml",
      "vite.shared.yml",
      "web.base.yml",
      "web.build-from-source.yml",
      "web.up.yml"
    ]);
    expect(listDir("docker/containers")).toEqual([
      "browser-tests",
      "depiction-web",
      "https-egress-proxy",
      "npm-deps",
      "shared",
      "web"
    ]);
    expect(listDir("docker/containers/browser-tests")).toEqual(["Dockerfile"]);
    expect(listDir("docker/containers/depiction-web")).toEqual(["Dockerfile"]);
    expect(listDir("docker/containers/https-egress-proxy")).toEqual([
      ".dockerignore",
      "Dockerfile",
      "https_egress_proxy.py"
    ]);
    expect(readRepoFile("docker/containers/https-egress-proxy/.dockerignore"))
      .toContain("__pycache__/\n*.py[cod]\n");
    expect(listDir("docker/operations")).toEqual([
      "assert-compose-project-retired.sh",
      "host-output-identity.py",
      "image-tag-publication.sh",
      "image_cleanup.py",
      "integration_state.py",
      "make",
      "molecule-reference-receipt.sh",
      "npm-deps-build-fingerprint.sh",
      "npm-deps-build-inputs.txt",
      "owned-compose.sh",
      "publish-admitted-web-image.sh",
      "publish-api-contract-artifacts.sh",
      "publish-npm-deps-image.sh",
      "remove-unused-admitted-web-image.sh",
      "requirements.host.lock",
      "run-owned-container.sh",
      "signed-job-lifecycle-gateway.conf",
      "supervise-compose-service.py",
      "with-local-docker-lock.py"
    ]);

    const tagPublication = readRepoFile(
      "docker/operations/image-tag-publication.sh"
    );
    expect(tagPublication).toContain("docker image tag");
    for (const publisher of [
      "docker/operations/publish-admitted-web-image.sh",
      "docker/operations/publish-npm-deps-image.sh"
    ]) {
      const source = readRepoFile(publisher);
      expect(source).toContain("image-tag-publication.sh");
      expect(source).not.toContain("docker image tag");
    }
  });

  it("keeps the test taxonomy materialized only by real tests", () => {
    expect(listDir("tests")).toEqual([
      "e2e",
      "image-difference.ts",
      "integration",
      "repo-checks",
      "system",
      "unit"
    ]);
    expect(listDir("tests/unit")).toContain("normative");
    expectMissing("tests/helpers");

    const allowedTestDirectories = [
      "tests/e2e",
      "tests/e2e/fixtures",
      "tests/e2e/fixtures/molecule-structure",
      "tests/e2e/fixtures/molecule-structure/references",
      "tests/integration",
      "tests/repo-checks",
      "tests/system",
      "tests/system/fixtures",
      "tests/system/fixtures/nmr-api",
      "tests/unit",
      "tests/unit/adversarial",
      "tests/unit/helpers",
      "tests/unit/fixtures",
      "tests/unit/fixtures/upload-zip",
      "tests/unit/known_risks",
      "tests/unit/normative"
    ];

    for (const relativePath of walk("tests")) {
      if (statSync(repoPath(relativePath)).isDirectory()) {
        expect(
          allowedTestDirectories.includes(relativePath) ||
            relativePath.startsWith(
              "tests/e2e/fixtures/molecule-structure/references/"
            ),
          `${relativePath} must be an allowed materialized test directory`
        ).toBe(true);
        expect(
          walk(relativePath).some((childPath) =>
            statSync(repoPath(childPath)).isFile()
          ),
          `${relativePath} must contain real test/helper files`
        ).toBe(true);
      }
    }
  });

  it("keeps app source free of colocated tests", () => {
    for (const relativePath of walk("app/src")) {
      expect(relativePath).not.toMatch(/\.(test|spec)\.[cm]?[jt]sx?$/);
    }
  });

  it("keeps excluded status glyphs out of app source", () => {
    const excludedGlyphs = ["✅", "❌", "⏳", "⏸", "⌛"];
    const violations = sourceFiles().flatMap((relativePath) => {
      const source = readRepoFile(relativePath);
      return excludedGlyphs
        .filter((glyph) => source.includes(glyph))
        .map((glyph) => `${relativePath}: ${glyph}`);
    });

    expect(violations).toEqual([]);
  });

  it("keeps request diagnostics out of the browser console", () => {
    const consoleCallers = sourceFiles().filter((relativePath) =>
      /\bconsole\.(?:debug|error|info|log|warn)\s*\(/.test(
        readRepoFile(relativePath)
      )
    );
    expect(consoleCallers).toEqual([
      "app/src/startup.ts"
    ]);
    for (const consoleOwner of consoleCallers) {
      expect(readRepoFile(consoleOwner).match(
        /\bconsole\.(?:debug|error|info|log|warn)\s*\(/g
      )).toEqual(["console.error("]);
    }
  });

  it("keeps direct IndexedDB access at the remembered-credential boundary", () => {
    const storageOwners = sourceFiles().filter((relativePath) =>
      /\bindexedDB\b/.test(readRepoFile(relativePath))
    );

    expect(storageOwners).toEqual([
      "app/src/auth/remembered-signing-credential.ts"
    ]);
  });

  it("keeps direct localStorage access at display-preference boundaries", () => {
    const storageOwners = sourceFiles().filter((relativePath) =>
      /\blocalStorage\b/.test(readRepoFile(relativePath))
    );

    expect(storageOwners).toEqual([
      "app/src/ui/preference-storage.ts"
    ]);
  });

  it("keeps raw JSON parsing at reviewed non-authoritative boundaries", () => {
    const directJsonParseOwners = sourceFiles().filter((relativePath) =>
      /\bJSON\.parse\s*\(/.test(readRepoFile(relativePath))
    );

    expect(directJsonParseOwners).toEqual([
      "app/src/protocol/strict-json.ts"
    ]);
  });

  it("keeps app source ownership under reviewed top-level folders", () => {
    const allowedSourceRoots = [
      "api",
      "assets",
      "auth",
      "browser",
      "config",
      "diagnostics",
      "features",
      "generated",
      "protocol",
      "styles",
      "ui"
    ];

    for (const relativePath of walk("app/src")) {
      const sourcePath = path.relative("app/src", relativePath);
      if (sourcePath === "") {
        continue;
      }
      const [rootEntry = ""] = sourcePath.split(path.sep);
      if (statSync(repoPath(relativePath)).isDirectory()) {
        expect(
          allowedSourceRoots,
          `${relativePath} must be a reviewed source root`
        ).toContain(rootEntry);
      } else if (sourcePath.includes(path.sep)) {
        expect(
          allowedSourceRoots,
          `${relativePath} must live under a reviewed source root`
        ).toContain(rootEntry);
      } else {
        expect([
          "about.ts",
          "column-bootstrap.tsx",
          "main.tsx",
          "result-viewer-bootstrap.tsx",
          "startup-guard.js",
          "startup.ts",
          "vite-env.d.ts"
        ]).toContain(
          sourcePath
        );
      }
    }
  });

  it("keeps obvious app import direction boundaries", () => {
    const admittedApiAuthEdges = new Set([
      "app/src/api/signed-fetch-transport->app/src/auth/rfc9421-signing"
    ]);
    const observedApiAuthEdges = new Set<string>();
    for (const relativePath of sourceFiles()) {
      const source = readRepoFile(relativePath);
      const resolvedImports = importSpecifiers(source)
        .map((specifier) => resolvedSourceImport(relativePath, specifier))
        .filter((specifier) => specifier !== null);

      if (relativePath.startsWith("app/src/api/")) {
        expect(resolvedImports).not.toContainEqual(
          expect.stringMatching(/^app\/src\/(?:features|ui)\//)
        );
        for (const imported of resolvedImports.filter((candidate) =>
          candidate.startsWith("app/src/auth/")
        )) {
          const edge = `${relativePath.replace(/\.tsx?$/, "")}->${imported}`;
          expect(admittedApiAuthEdges).toContain(edge);
          observedApiAuthEdges.add(edge);
        }
      }
      if (relativePath.startsWith("app/src/auth/")) {
        expect(resolvedImports).not.toContainEqual(
          expect.stringMatching(/^app\/src\/(?:api|features|problem|ui)\//)
        );
      }
      if (relativePath.startsWith("app/src/browser/")) {
        expect(resolvedImports).not.toContainEqual(
          expect.stringMatching(
            /^app\/src\/(?:api|auth|features|generated|problem|ui)\//
          )
        );
      }
      if (relativePath.startsWith("app/src/protocol/")) {
        expect(resolvedImports).not.toContainEqual(
          expect.stringMatching(
            /^app\/src\/(?:api|auth|features|problem|ui)\//
          )
        );
      }
      if (!relativePath.startsWith("app/src/api/")) {
        expect(source).not.toMatch(/nmr_api_public\.v1\.json/);
      }
    }
    expect(
      sourceFiles().filter((relativePath) =>
        readRepoFile(relativePath).includes("nmr_api_public.v1.json")
      )
    ).toEqual([]);
    expect(
      walk("tests/unit")
        .filter((relativePath) => relativePath.endsWith(".ts"))
        .filter((relativePath) =>
          readRepoFile(relativePath).includes("nmr_api_public.v1.json")
        )
    ).toEqual(["tests/unit/helpers/public-contract-fixture.ts"]);
    expect(observedApiAuthEdges).toEqual(admittedApiAuthEdges);
  });

  it("keeps generated NMR API facts behind transport and signing boundaries", () => {
    for (const relativePath of sourceFiles().filter(
      (file) => !file.startsWith("app/src/generated/nmr-api/")
    )) {
      const generatedImports = importSpecifiers(readRepoFile(relativePath))
        .map((specifier) => resolvedSourceImport(relativePath, specifier))
        .filter((specifier) =>
          specifier?.startsWith("app/src/generated/nmr-api/") === true
        );
      if (generatedImports.length === 0) continue;

      expect(
        relativePath,
        `${relativePath} must consume generated API facts only at a boundary`
      ).toMatch(/^app\/src\/(?:api|auth)\//);
      if (relativePath.startsWith("app/src/auth/")) {
        const allowed = new Map([
          ["app/src/auth/nonce.ts", ["app/src/generated/nmr-api/root-contract"]],
          ["app/src/auth/rfc9421-signing.ts", ["app/src/generated/nmr-api/root-contract"]],
          ["app/src/auth/timestamp.ts", ["app/src/generated/nmr-api/root-contract"]],
          ["app/src/auth/user-signing-import-contract.ts", [
            "app/src/generated/nmr-api/user-signing-contract",
            "app/src/generated/nmr-api/user-signing-v1-contract"
          ]]
        ]);
        expect(generatedImports).toEqual(allowed.get(relativePath));
      }
      if (relativePath.startsWith("app/src/api/")) {
        expect(
          readRepoFile(relativePath),
          `${relativePath} must obtain versioned request and response validators from its exact generated operation`
        ).not.toMatch(
          /import\s*\{[^}]*\bvalidate[A-Za-z0-9_]+(?:Request|Response)V\d+\b[^}]*\}\s*from\s*["'][^"']*generated\/nmr-api\/(?:validators|validator-validate[A-Za-z0-9_]+(?:Request|Response)V\d+)\.js["']/s
        );
      }
    }
  });

  it("imports the browser Workspace service composition only at the production entrypoint", () => {
    const browserComposition =
      "app/src/features/workspace/browser-workspace-ports";
    const browserCompositionConsumers = sourceFiles().filter((relativePath) =>
      importSpecifiers(readRepoFile(relativePath)).some((specifier) =>
        resolvedSourceImport(relativePath, specifier) === browserComposition
      )
    );

    expect(browserCompositionConsumers).toEqual(["app/src/startup.ts"]);
  });

  it("publishes Make commands without fixing their explanatory prose", () => {
    const makefile = readMakefile();
    const documentedTargets = [
      "help",
      "docker/base-images/pull",
      "npm-deps/update-package-lock",
      "npm-deps/image/build-from-package-lock",
      "cleanup/images/preview",
      "cleanup/images/apply",
      "api-contract/update-from-api-repo",
      "api-contract/check-from-api-repo",
      "api-contract/generate",
      "api-contract/check-generated",
      "tests",
      "tests/unit",
      "tests/repo-checks",
      "tests/browser",
      "tests/depiction-references/update",
      "tests/integration-runtime",
      "tests/api-fixture/check",
      "runtime/compose/check",
      "dev/solo/up",
      "dev/solo/down",
      "dev/up",
      "dev/down",
      "web/image/build-from-source",
      "web/test/runtime",
      "web/up",
      "web/down"
    ];
    const phonyTargets = makePhonyTargets(makefile);
    for (const target of documentedTargets) {
      expect(makeRecipeBlocksForTarget(makefile, target).length,
        `missing Make target: ${target}`).toBeGreaterThan(0);
      expect(phonyTargets, `Make target is not phony: ${target}`).toContain(target);
    }
    // Command discovery is stable operator behavior; the explanatory text is
    // intentionally free to improve without turning copy edits into failures.
    const helpRecipe = makeRecipeLinesForTarget(makefile, "help").join("\n");
    for (const target of documentedTargets.filter((target) => target !== "help")) {
      expect(helpRecipe, `Make help omits: ${target}`).toMatch(
        new RegExp(`make ${target.replaceAll("/", "\\/")}(?:\\s|')`)
      );
    }
    for (const operation of ["check", "up", "status", "down"]) {
      expect(helpRecipe).toContain(`make integration/{topology}/${operation}`);
    }
  });

  it("keeps validation lanes container-owned and complete", () => {
    const makefile = readMakefile();

    // Ambient environment must not silently redefine repository defaults.
    expect(makefile).not.toMatch(/^\w[\w./-]*\s*\?=/m);
    expect(makePrerequisiteWordsForTarget(makefile, "tests")).toEqual([
      "tests/unit",
      "tests/repo-checks"
    ]);
    expect(makePrerequisiteWordsForTarget(makefile, "tests/repo-checks")).toEqual([
      "guard-reviewed-top-level",
      "runtime/compose/check",
      "api-contract/check-generated",
      "guard-npm-deps-build-fingerprint-valid"
    ]);

    for (const target of ["tests/unit", "tests/repo-checks"]) {
      const recipe = makeLogicalRecipeForTarget(makefile, target);
      expect(recipe).toContain("RUN_WITH_NPM_DEPS_IMAGE_LOCK");
      expect(recipe).not.toMatch(
        /^@?(npm|node|npx|yarn|pnpm|bun)\b/
      );
    }

    expect(makeRecipeLinesForTarget(makefile, "_tests/unit").join("\n")).toContain(
      "$(TESTS_UNIT_COMPOSE) run --rm --no-deps unit-tests"
    );
    expect(makeRecipeLinesForTarget(makefile, "tests/repo-checks").join("\n")).toContain(
      "python3 -I -B tests/integration/local_docker_lock.py -v"
    );
    const repoChecks = makeRecipeLinesForTarget(
      makefile,
      "_tests/repo-checks"
    ).join("\n");
    expect(repoChecks).toContain(
      "$(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps repo-checks"
    );
    expect(repoChecks).toContain(
      "$(TESTS_REPO_CHECKS_COMPOSE) run --rm --no-deps python-policy-tests"
    );

    expect(
      makePrerequisiteWordsForTarget(makefile, "api-contract/update-from-api-repo")
    ).toEqual([
      "guard-non-root-host-writes",
      "guard-npm-deps-build-fingerprint-valid",
      "guard-host-output-tools"
    ]);
    expect(
      makePrerequisiteWordsForTarget(makefile, "npm-deps/update-package-lock")
    ).toEqual([
      "guard-docker-base-images/npm-deps-present",
      "guard-non-root-host-writes",
      "guard-host-output-tools"
    ]);
    expect(
      makePrerequisiteWordsForTarget(
        makefile,
        "npm-deps/image/build-from-package-lock"
      )
    ).toEqual([
      "guard-npm-deps-build-fingerprint-valid",
      "guard-docker-base-images/npm-deps-present",
      "guard-non-root-host-writes",
      "guard-host-output-tools"
    ]);
  });

  it("keeps the public integration interface on one-hop adapters", () => {
    const makefile = readMakefile();
    const phonyTargets = makePhonyTargets(makefile);
    const integrationTargets = Array.from(
      makefile.matchAll(/^(integration\/[^:\s]+):/gm),
      (match) => match[1]
    ).sort();
    const expectedTargets = ["dev-local", "dev", "web"]
      .flatMap((topology) => ["check", "down", "status", "up"]
        .map((operation) => `integration/${topology}/${operation}`))
      .sort();
    const expectedRecipes = new Map([
      ["integration/dev-local/check", "$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/dev-local/check,)"],
      ["integration/dev/check", "$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/dev/check,)"],
      ["integration/web/check", '$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_CHECK_TIMEOUT),_integration/web/check,,WEB_IMAGE="$(WEB_INTEGRATION_IMAGE)")'],
      ["integration/dev-local/status", "$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/dev-local/status,)"],
      ["integration/dev/status", "$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/dev/status,)"],
      ["integration/web/status", '$(call RUN_BOUNDED_INTEGRATION,$(INTEGRATION_STATUS_TIMEOUT),_integration/web/status,,WEB_IMAGE="$(WEB_INTEGRATION_IMAGE)")'],
      ["integration/dev-local/up", "$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-local-runtime,_integration/dev-local/up-with-npm-lock)"],
      ["integration/dev/up", "$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,dev-runtime,_integration/dev/up-with-npm-lock)"],
      ["integration/web/up", "$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,web-runtime,_integration/web/up-with-image-lock)"]
    ]);

    expect(integrationTargets).toEqual(expectedTargets);
    for (const target of expectedTargets) {
      expect(phonyTargets, `${target} must be phony`).toContain(target);
      const actualRecipe = makeLogicalRecipeForTarget(makefile, target);
      if (target.endsWith("/down")) {
        const topology = target.split("/")[1];
        expect(actualRecipe).toMatch(new RegExp(
          `^\\$\\(call RUN_BOUNDED_INTEGRATION,\\$\\(INTEGRATION_DOWN_TIMEOUT\\),_integration/${topology}/down-with-runtime-lock,[^;\\n]*\\)$`
        ));
      } else {
        expect(actualRecipe).toBe(expectedRecipes.get(target));
      }
    }

    expect(makeVariableWords(makefile, "INTEGRATION_CHECK_TARGETS")).toEqual([
      "_integration/dev-local/check",
      "_integration/dev/check",
      "_integration/web/check"
    ]);
    expect(makefile).not.toMatch(/^\$\(INTEGRATION_CHECK_TARGETS\):[^\n]*api-contract\/check-from-api-repo/m);
    for (const target of makeVariableWords(makefile, "INTEGRATION_CHECK_TARGETS")) {
      expect(makePrerequisiteWordsForTarget(makefile, target))
        .not.toContain("api-contract/check-from-api-repo");
      expect(makeRecipeLinesForTarget(makefile, target).join("\n").match(
        /\$\(call CHECK_INTEGRATION_ADMISSION,/g
      )).toHaveLength(1);
    }

  });

  it("delegates public lifecycle and image mutations through one outer authority", () => {
    const makefile = readMakefile();
    const adapters = new Map([
      [
        "npm-deps/update-package-lock",
        "@$(LOCAL_DOCKER_LOCK) npm-deps-worktree -- $(MAKE) --no-print-directory _npm-deps/update-package-lock"
      ],
      [
        "npm-deps/image/build-from-package-lock",
        "$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_npm-deps/image/build-from-package-lock)"
      ],
      [
        "npm-deps/image/ensure-built-from-package-lock",
        "$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_npm-deps/image/ensure-built-from-package-lock)"
      ],
      ["cleanup/images/preview", "$(call RUN_WITH_WEB_IMAGE_LOCK,_$@)"],
      ["_cleanup/images/preview", "$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_$@)"],
      ["dev/solo/up", "$(call RUN_WITH_RUNTIME_LOCK,dev-solo-runtime,_dev/solo/run)"],
      ["dev/solo/down", "$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_dev/solo/down)"],
      ["dev/up", "$(call RUN_WITH_RUNTIME_LOCK,dev-runtime,_dev/run)"],
      ["dev/down", "$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_dev/down)"],
      ["web/image/build-from-source", "$(call RUN_WITH_WEB_IMAGE_LOCK,_web/image/build-from-source)"],

      ["web/test/runtime", "$(call RUN_WITH_WEB_IMAGE_LOCK,_web/test/runtime)"],
      ["tests/browser", "$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/browser)"],
      [
        "tests/depiction-references/update",
        "$(call RUN_WITH_WEB_IMAGE_LOCK,_tests/depiction-references/update)"
      ],
      ["web/up", "$(call RUN_WITH_RUNTIME_LOCK,web-runtime,_web/run)"],
      ["web/down", "$(call RUN_WITH_LOCAL_DOCKER_ENDPOINT,_web/down)"]
    ]);

    for (const [target, expectedRecipe] of adapters) {
      const recipe = makeLogicalRecipeForTarget(makefile, target);
      expect(recipe, `${target} must remain an exact outer adapter`).toBe(
        expectedRecipe
      );
    }
  });

  it("keeps Docker context selection at the outer integration boundary", () => {
    const makefile = readMakefile();
    expectOuterDockerContextSelection(makefile);
  });

  it("rejects Docker context reads outside their exact owners", () => {
    const makefile = readMakefile();
    const mutations = [
      makefile.replace("unexport DOCKER_CONTEXT", ""),
      makefile.replace("DOCKER_CONTEXT=<local-context>", "$${DOCKER_CONTEXT:-}"),
      makefile.replace('DOCKER_CONTEXT=<local-context>', 'CONTEXT=<local-context>') +
        '\nrogue:\n\t@echo $${DOCKER_CONTEXT:-}\n',
      makefile + '\nrogue:\n\t@echo $${DOCKER_CONTEXT:-}\n',
      makefile + `\nrogue:\n\t${dockerContextSelection}\n`,
      makefile + '\ndefine ROGUE\n$${DOCKER_CONTEXT:-}\nendef\n'
    ];
    for (const boundary of dockerContextBoundaries) {
      const body = makeDefineBody(makefile, boundary);
      for (const replacement of [
        "",
        dockerContextSelection + dockerContextSelection,
        dockerContextSelection + ' $${DOCKER_CONTEXT:-}',
        dockerContextSelection.replace("DOCKER_CONTEXT:-", "DOCKER_CONTEXT:-default")
      ]) {
        mutations.push(makefile.replace(body, body.replace(dockerContextSelection, replacement)));
      }
    }
    for (const mutation of mutations) {
      expect(() => expectOuterDockerContextSelection(mutation)).toThrow();
    }
  });

  it("keeps admitted and ordinary web builds on one implementation", () => {
    const makefile = readMakefile();
    const publicBuild = makeRecipeLinesForTarget(
      makefile,
      "web/image/build-from-source"
    ).join("\n");
    const ordinaryBuild = makeRecipeLinesForTarget(
      makefile,
      "__web/image/build-from-source"
    ).join("\n");
    const admittedBuild = makeRecipeLinesForTarget(
      makefile,
      "__integration/web/image/build-from-source"
    ).join("\n");

    expect(makefile.match(/^define BUILD_WEB_IMAGE$/gm)).toHaveLength(1);
    expect(makefile.match(/\$\(call BUILD_WEB_IMAGE,/g)).toHaveLength(2);
    const buildImplementation = makeDefineBody(makefile, "BUILD_WEB_IMAGE");
    expect(buildImplementation).toContain('WEB_BUILD_CONTEXT="$(1)"');
    expect(buildImplementation).toContain(
      '-f "$(1)/docker/compose/web.build-from-source.yml" build web'
    );
    expect(publicBuild).not.toContain("BUILD_WEB_IMAGE");
    expect(ordinaryBuild).toContain(
      "$(call BUILD_WEB_IMAGE,$(CURDIR),$(WEB_IMAGE),$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(NPM_DEPS_IMAGE))"
    );
    expect(admittedBuild).toContain("git status --porcelain --untracked-files=all");
    expect(admittedBuild).toContain("git archive --format=tar");
    expect(admittedBuild).toContain(
      "$(call BUILD_WEB_IMAGE,$$snapshot_root,$$candidate_image,$$admitted_revision,$$admitted_image,$(NPM_DEPS_IMAGE))"
    );
    expect(admittedBuild).toContain("publish-admitted-web-image.sh");
    expect(admittedBuild).not.toContain("$(call BUILD_WEB_IMAGE,$(CURDIR)");
    const archiveIndex = admittedBuild.indexOf("git archive --format=tar");
    const buildIndex = admittedBuild.indexOf("$(call BUILD_WEB_IMAGE,");
    const publishIndex = admittedBuild.indexOf("publish-admitted-web-image.sh");
    const initialCleanIndex = admittedBuild.indexOf(
      "git status --porcelain --untracked-files=all"
    );
    const finalCleanIndex = admittedBuild.lastIndexOf(
      "git status --porcelain --untracked-files=all"
    );
    const initialHeadIndex = admittedBuild.indexOf("git rev-parse --verify HEAD");
    const finalHeadIndex = admittedBuild.lastIndexOf("git rev-parse --verify HEAD");
    expect(initialCleanIndex).toBeLessThan(archiveIndex);
    expect(initialHeadIndex).toBeLessThan(archiveIndex);
    expect(archiveIndex).toBeLessThan(buildIndex);
    expect(buildIndex).toBeLessThan(finalCleanIndex);
    expect(buildIndex).toBeLessThan(finalHeadIndex);
    expect(finalCleanIndex).toBeLessThan(publishIndex);
    expect(finalHeadIndex).toBeLessThan(publishIndex);
  });

  it("keeps dependency publication connected and lockfile replacement atomic", () => {
    const makefile = readMakefile();
    const lockfileUpdate = makeRecipeLinesForTarget(
      makefile,
      "__npm-deps/update-package-lock"
    ).join("\n");
    const npmDepsBuild = makeDefineBody(
      makefile,
      "NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE"
    );
    const publisher = "docker/operations/publish-npm-deps-image.sh";

    const temporaryIndex = lockfileUpdate.indexOf(
      '$(call ALLOCATE_OWNED_TEMP,publish_tmp,app/.package-lock.json.XXXXXX)'
    );
    const installIndex = lockfileUpdate.indexOf(
      'install -m 0644 "$$output_dir/package-lock.json" "$$publish_tmp"'
    );
    const publishIndex = lockfileUpdate.indexOf(
      'mv "$$publish_tmp" app/package-lock.json'
    );
    expect(temporaryIndex).toBeGreaterThanOrEqual(0);
    expect(temporaryIndex).toBeLessThan(installIndex);
    expect(installIndex).toBeLessThan(publishIndex);
    expect(lockfileUpdate).not.toContain(
      'cp "$$output_dir/package-lock.json" app/package-lock.json'
    );

    expect(makefile).toContain(
      `override NPM_DEPS_IMAGE_PUBLISHER := ${publisher}`
    );
    expect(statSync(repoPath(publisher)).mode & 0o111).not.toBe(0);
    expect(npmDepsBuild).toContain('cp "$(NPM_DEPS_IMAGE_PUBLISHER)"');
    expect(npmDepsBuild).toContain(
      '"$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)"'
    );
    const imageBuildIndex = npmDepsBuild.indexOf("build npm-deps");
    const publisherInvocationIndex = npmDepsBuild.lastIndexOf(
      '"$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)"'
    );
    expect(imageBuildIndex).toBeGreaterThanOrEqual(0);
    expect(imageBuildIndex).toBeLessThan(publisherInvocationIndex);

    expect(makeRecipeLinesForTarget(
      makefile,
      "_npm-deps/image/build-from-package-lock"
    ).join("\n")).toContain("$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)");
    expect(makeRecipeLinesForTarget(
      makefile,
      "_npm-deps/image/ensure-built-from-package-lock"
    ).join("\n")).toContain("$(ENSURE_NPM_DEPS_IMAGE)");
    const ensure = makeDefineBody(makefile, "ENSURE_NPM_DEPS_IMAGE");
    expect(ensure).toContain("$(call READ_NPM_DEPS_IMAGE_LABEL,)");
    expect(ensure).toContain("$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)");
    expect(ensure).not.toContain(
      "$(MAKE) npm-deps/image/build-from-package-lock"
    );

    const captureInputIndex = lockfileUpdate.indexOf(
      'package_before="$$(git hash-object app/package.json)"'
    );
    const refreshIndex = lockfileUpdate.indexOf(
      "$(NPM_DEPS_UPDATE_COMPOSE) run --build --rm npm-deps-update-package-lock"
    );
    const currentInputIndex = lockfileUpdate.indexOf(
      'package_current="$$(git hash-object app/package.json)"'
    );
    const refusalIndex = lockfileUpdate.indexOf(
      'if [ "$$package_current" != "$$package_before" ] ||'
    );
    expect(captureInputIndex).toBeGreaterThanOrEqual(0);
    expect(captureInputIndex).toBeLessThan(refreshIndex);
    expect(refreshIndex).toBeLessThan(currentInputIndex);
    expect(currentInputIndex).toBeLessThan(refusalIndex);
    expect(refusalIndex).toBeLessThan(publishIndex);
  });

  it("keeps TypeScript type-checking scoped to each lane", () => {
    const packageJson = readRepoFile("app/package.json");
    const appTsconfig = readRepoFile("app/tsconfig.json");
    const unitTsconfig = readRepoFile("app/tsconfig.unit.json");
    const repoChecksTsconfig = readRepoFile("app/tsconfig.repo-checks.json");
    const unitCompose = readRepoFile("docker/compose/tests.unit.yml");
    const repoChecksCompose = readRepoFile("docker/compose/tests.repo-checks.yml");

    expect(packageJson).toContain("tsc --noEmit --project tsconfig.unit.json");
    expect(packageJson).toContain(
      "tsc --noEmit --project tsconfig.repo-checks.json"
    );
    expect(appTsconfig).not.toContain('"tests/**/*.ts"');
    expect(appTsconfig).not.toContain('"tests/**/*.tsx"');
    expect(unitTsconfig).toContain('"tests/unit/**/*.ts"');
    expect(unitTsconfig).toContain('"tests/unit/**/*.tsx"');
    expect(repoChecksTsconfig).toContain('"tests/repo-checks/**/*.ts"');
    expect(repoChecksTsconfig).not.toContain('"tests/unit/**/*.ts"');
    expectReadOnlyComposeBind(
      composeServiceBlock(unitCompose, "unit-tests"),
      "../../app/tsconfig.unit.json",
      "/app/tsconfig.unit.json"
    );
    expectReadOnlyComposeBind(
      composeServiceBlock(repoChecksCompose, "repo-checks"),
      "../../app/tsconfig.repo-checks.json",
      "/app/tsconfig.repo-checks.json"
    );
  });

  it("keeps CI as a pinned read-only caller of the complete Make validation lanes", () => {
    expect(listDir(".github/workflows")).toEqual(["ci.yml"]);
    const workflow = readRepoFile(".github/workflows/ci.yml");

    expect(yamlScalarValue(workflow, "name")).toBe("CI");
    expect(activeYamlLines(workflow).filter((line) => /^\s*permissions:/.test(line))).toEqual([
      "permissions:"
    ]);
    expect(workflow).toContain("permissions:\n  contents: read\n");
    expect(workflow).not.toMatch(/\bcontents:\s*write\b/);

    const usesLines = activeYamlLines(workflow).filter((line) =>
      /^\s*uses:/.test(line)
    );
    expect(usesLines).toEqual([
      "        uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5",
      "        uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5",
      "        uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5"
    ]);
    for (const line of usesLines) {
      const actionRef = line.match(/@(.+)$/)?.[1] ?? "";
      expect(actionRef).toMatch(/^[a-f0-9]{40}$/);
    }

    const runLines = activeYamlLines(workflow).filter((line) =>
      /^\s*run:\s*\S/.test(line)
    );
    expect(runLines).toEqual([
      "        run: make docker/base-images/pull",
      "        run: make tests",
      "        run: make web/test/runtime",
      "        run: make tests/browser",
      "        run: make tests/integration-runtime",
      "        run: make docker/base-images/pull",
      "        run: make tests/signed-upload-lifecycle",
      "        run: make docker/base-images/pull",
      "        run: make tests/signed-job-lifecycle"
    ]);
    expect(workflow).not.toContain("secrets.");
    expect(workflow).not.toContain("numpde/nmr-api-v1");
    expect(workflow).not.toContain("NMR_API_TEST_REVISION");
    expect(workflow.match(/persist-credentials: false/g)).toHaveLength(2);
    expect(workflow).not.toContain("actions/setup-node");
  });

  it("does not commit generated dependency or build artifacts", () => {
    for (const relativePath of [
      "node_modules",
      "app/node_modules",
      "dist",
      "app/dist",
      "app/.vite",
      "app/coverage",
      "runtime-config.js",
      "app/public/runtime-config.js",
      "app/dist/runtime-config.js",
      "runtime-config.json",
      "app/public/runtime-config.json",
      "app/dist/runtime-config.json",
      ".env"
    ]) {
      expectMissing(relativePath);
    }

    for (const relativePath of walk("config/runtime")) {
      expect(relativePath).not.toMatch(/\.env$/);
    }
  });

  it("keeps local artifact ignores explicit", () => {
    const gitignore = readRepoFile(".gitignore");
    for (const ignoredPath of [
      "app/node_modules/",
      "app/dist/",
      "app/.vite/",
      "app/coverage/",
      ".make/",
      "config/runtime/*.env",
      "!config/runtime/*.env.example",
      "__pycache__/",
      "*.py[cod]"
    ]) {
      expect(gitignore).toContain(ignoredPath);
    }
  });

  it("loads generated runtime config before the app module", () => {
    const indexHtml = readRepoFile("app/index.html");
    const runtimeConfigScript = '<script src="/runtime-config.js"></script>';
    const appScript = '<script type="module" src="/src/main.tsx"></script>';
    expect(indexHtml.indexOf(runtimeConfigScript)).toBeGreaterThanOrEqual(0);
    expect(indexHtml.indexOf(appScript)).toBeGreaterThan(
      indexHtml.indexOf(runtimeConfigScript)
    );
  });

  it("keeps browser runtime assets local to the app bundle", () => {
    const allowedHttpLiterals = new Map([
      ["app/src/features/workspace/Workspace.tsx", ['startsWith("http://")']],
      [
        "app/src/auth/user-signing-import-contract.ts",
        ['"https://json-schema.org/draft/2020-12/schema"']
      ]
    ]);
    const runtimeAssetFiles = [
      "app/index.html",
      // Generated schema assertions can contain URL syntax as data (for
      // example, a required https scheme); they do not select browser assets.
      ...sourceFiles().filter((file) => !file.startsWith("app/src/generated/nmr-api/"))
    ];
    for (const relativePath of runtimeAssetFiles) {
      const source = readRepoFile(relativePath);
      const sourceWithoutAllowedLiterals = (
        allowedHttpLiterals.get(relativePath) ?? []
      ).reduce(
        (currentSource, literal) => currentSource.replaceAll(literal, ""),
        source
      );
      expect(
        sourceWithoutAllowedLiterals,
        `${relativePath} must not contain remote browser runtime URL literals`
      ).not.toMatch(/https?:\/\//i);
    }
  });

  it("keeps repo-checks on explicit read-only project mounts", () => {
    const makefile = readMakefile();
    const repoChecksCompose = readRepoFile("docker/compose/tests.repo-checks.yml");
    const repoChecksService = composeServiceBlock(repoChecksCompose, "repo-checks");
    const mounts = composeBindMounts(repoChecksService);
    const topLevelEntries = reviewedTopLevelEntries();
    expect(makefile).toContain("guard-reviewed-top-level:");
    expect(makefile).toContain("tests/repo-checks/reviewed-top-level.txt");
    expect(repoChecksCompose).not.toContain("../..:/repo:ro");

    for (const entry of topLevelEntries) {
      expect(mounts).toContainEqual({
        source: `../../${entry}`,
        target: `/repo/${entry}`,
        readOnly: true,
        createHostPath: "false"
      });
    }
  });

  it("maps host-owned output identities before starting writers", () => {
    const makefile = readMakefile();
    const lanes: Array<[string, string, string]> = [
      ["__npm-deps/update-package-lock", "$$output_dir", "run --build --rm npm-deps-update-package-lock"],
      ["_api-contract/generate", "$(CURDIR)/app/src/generated/nmr-api", "run --rm --no-deps api-contract-generate"],
      ["__api-contract/update-from-api-repo", "$$candidate_generated", "run --rm --no-deps api-contract-generate"],
      ["_tests/depiction-references/update", "$(CURDIR)/tests/e2e/fixtures/molecule-structure/references", "run --rm --no-deps browser-reference-update"]
    ];
    for (const [target, output, writer] of lanes) {
      const recipe = makeRecipeLinesForTarget(makefile, target).join("\n");
      const selection = recipe.indexOf(`$(call SELECT_HOST_OUTPUT_IDENTITY,${output})`);
      expect(selection, target).toBeGreaterThanOrEqual(0);
      expect(recipe.indexOf(`LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid"`, selection), target).toBeGreaterThan(selection);
      expect(recipe.indexOf(writer, selection), target).toBeGreaterThan(selection);
    }
    const staging = makeDefineBody(makefile, "NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE");
    expect(staging.indexOf("$(call SELECT_HOST_OUTPUT_IDENTITY,$$build_context)"))
      .toBeLessThan(staging.indexOf("run --build --rm npm-deps-stage-node-modules"));
    expect(makeDefineBody(makefile, "NPM_DEPS_BUILD_COMPOSE_ENV"))
      .toContain('LOCAL_UID="$$container_uid" LOCAL_GID="$$container_gid"');
  });

  it("arms cleanup before allocating Make workspaces", () => {
    const makefile = readMakefile();
    expect(makefile.match(/\bmktemp\b/g)).toEqual(["mktemp"]);
    const definitions = Array.from(makefile.matchAll(/^define ([A-Z_]+)$/gm), (match) => match[1] ?? "");
    const blocks = [
      ...definitions.map((name) => [name, makeDefineBody(makefile, name)] as const),
      ...Array.from(makePhonyTargets(makefile))
        .filter((name) => /^[A-Za-z0-9_./-]+$/.test(name))
        .map((name) => [name, makeRecipeLinesForTarget(makefile, name).join("\n")] as const)
    ];
    for (const [name, block] of blocks) {
      const allocation = block.indexOf("$(call ALLOCATE_OWNED_TEMP,");
      if (allocation < 0) continue;
      const cleanup = block.indexOf("trap cleanup EXIT");
      const signals = block.indexOf("$(ARM_TEMP_ALLOCATION_SIGNALS)");
      expect(cleanup, name).toBeGreaterThanOrEqual(0);
      expect(signals, name).toBeGreaterThan(cleanup);
      expect(allocation, name).toBeGreaterThan(signals);
    }
  });

  it("routes direct one-off Docker runs through their cleanup owner", () => {
    const makefile = readMakefile();
    expect(makefile).toContain("override DOCKER_COMPOSE := bash docker/operations/owned-compose.sh");
    expect(makefile.match(/\bdocker run\b/g)).toEqual(["docker run"]);
    expect(makefile).toContain("docker run --detach");
    expect(makefile.match(/bash docker\/operations\/run-owned-container\.sh/g)).toHaveLength(2);
  });

  it("keeps compose files inside the reviewed lane inventory", () => {
    const allowedWritableBindByCompose = new Map([
      [
        "docker/compose/api-contract.generate.yml",
        "${API_CONTRACT_GENERATED_DIR:?missing_API_CONTRACT_GENERATED_DIR}:/app/src/generated/nmr-api"
      ],
      [
        "docker/compose/npm-deps.update-package-lock.yml",
        "${NPM_DEPS_OUTPUT_DIR:?missing_NPM_DEPS_OUTPUT_DIR}:/out"
      ],
      [
        "docker/compose/npm-deps.build-from-package-lock.yml",
        "${NPM_DEPS_BUILD_CONTEXT:?missing_NPM_DEPS_BUILD_CONTEXT}:/out"
      ],
      [
        "docker/compose/tests.depiction-reference-update.yml",
        "../../tests/e2e/fixtures/molecule-structure/references:/work/tests/e2e/fixtures/molecule-structure/references"
      ]
    ]);
    for (const relativePath of walk("docker/compose")) {
      if (!relativePath.endsWith(".yml")) {
        continue;
      }
      const compose = readRepoFile(relativePath);
      if (relativePath === "docker/compose/shared-edge.yml") {
        expect(compose).toContain('name: "${NMR_GUI_EDGE_NETWORK}"');
      } else if (relativePath === "docker/compose/tests.signed-job-lifecycle.yml") {
        expect(compose).toContain(
          'name: "${NMR_SIGNED_JOB_LIFECYCLE_NETWORK:?missing_NMR_SIGNED_JOB_LIFECYCLE_NETWORK}"'
        );
        expect(compose).toContain("    external: true");
      } else {
        expect(hasYamlKey(compose, "name")).toBe(false);
      }
      expect(hasYamlKey(compose, "container_name")).toBe(false);
      expect(hasYamlKey(compose, "devices")).toBe(false);
      expect(hasYamlKey(compose, "env_file")).toBe(false);
      expect(hasInlineYamlList(compose, "ports")).toBe(false);
      expect(hasInlineYamlList(compose, "volumes")).toBe(false);
      expect(
        activeYamlLines(compose).some((line) => line.includes("/var/run/docker.sock"))
      ).toBe(false);

      const writableBinds: string[] = [];
      for (const serviceName of composeServiceNames(compose)) {
        const service = composeServiceBlock(compose, serviceName);
        const networkMode = yamlDirectScalarValue(service, "network_mode");
        if (networkMode !== undefined) {
          expect(networkMode, `${relativePath} ${serviceName}`).not.toMatch(
            /^"?host"?$/
          );
        }
        if (hasDirectYamlKey(service, "command")) {
          const extension = yamlBlock(service, "extends");
          const extendedFile = yamlScalarValueText(extension, "file");
          const extendedServiceName = yamlScalarValueText(extension, "service");
          const inheritedReadOnly =
            extendedFile === undefined || extendedServiceName === undefined
              ? undefined
              : yamlDirectScalarValue(
                  composeServiceBlock(
                    readRepoFile(path.join(path.dirname(relativePath), extendedFile)),
                    extendedServiceName
                  ),
                  "read_only"
                );
          expect(
            yamlDirectScalarValue(service, "read_only") ?? inheritedReadOnly,
            `${relativePath} ${serviceName} command services must be read-only`
          ).toBe("true");
        }
        const volumeItems = yamlListItems(service, "volumes");
        expect(
          volumeItems.every((item) => item.startsWith("type: ")),
          `${relativePath} ${serviceName} volumes must use long syntax`
        ).toBe(true);
        for (const mount of composeBindMounts(service)) {
          const identity = `${mount.source}:${mount.target}`;
          expect(
            mount.createHostPath,
            `${relativePath} ${serviceName} ${identity}`
          ).toBe("false");
          if (mount.readOnly) continue;
          writableBinds.push(identity);
        }
      }
      const expectedWritableBind = allowedWritableBindByCompose.get(relativePath);
      expect(writableBinds, `${relativePath} writable mounts must be explicit`)
        .toEqual(expectedWritableBind === undefined ? [] : [expectedWritableBind]);

      for (const port of yamlListItems(compose, "ports")) {
        expect(port, `${relativePath} ports must bind loopback`).toMatch(
          /^["']?127\.0\.0\.1:/
        );
      }
    }
  });

  it("keeps Compose defaults confined to reviewed optional inputs", () => {
    const defaults: Array<{ path: string; expression: string }> = [];
    for (const relativePath of walk("docker/compose")) {
      if (!relativePath.endsWith(".yml")) continue;
      const source = readRepoFile(relativePath);
      for (const match of source.matchAll(
        /\$\{[A-Z][A-Z0-9_]*(?::-|-)[^}]*\}/g
      )) {
        defaults.push({ path: relativePath, expression: match[0] });
      }
    }

    expect(defaults).toEqual([
      {
        path: "docker/compose/dev.base.yml",
        expression: "${NMR_API_ORIGIN:-}"
      },
      {
        path: "docker/compose/dev.solo.up.yml",
        expression: "${NMR_GUI_DEV_HOST_PORT:-5177}"
      },
      {
        path: "docker/compose/web.base.yml",
        expression: "${NMR_API_ORIGIN:-}"
      }
    ]);
  });

  it("keeps upstream base image refs digest-pinned in Make", () => {
    const makeVariables = makeSimpleVariables(readMakefile());
    const baseImageVariableNames = [
      "DOCKER_BASE_IMAGE_NGINX",
      "DOCKER_BASE_IMAGE_NODE",
      "DOCKER_BASE_IMAGE_PYTHON_PROXY",
      "DOCKER_BASE_IMAGE_PLAYWRIGHT"
    ];

    for (const variableName of baseImageVariableNames) {
      expect(
        makeVariables.has(variableName),
        `${variableName} must be a Make-owned base image ref`
      ).toBe(true);
    }

    for (const variableName of baseImageVariableNames) {
      expect(
        makeVariables.get(variableName),
        `${variableName} must be a full digest-pinned image ref`
      ).toMatch(/^[\w./-]+:[\w.-]+@sha256:[a-f0-9]{64}$/);
    }
  });

  it("derives the dependency image identity from every governed input", () => {
    const helper = repoPath("docker/operations/npm-deps-build-fingerprint.sh");
    const governedInputs = readRepoFile("docker/operations/npm-deps-build-inputs.txt")
      .trim()
      .split("\n");
    const nodeImage = "node:test@sha256:baseline";
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-npm-deps-fingerprint-"));
    const copyInputs = (name: string): string => {
      const root = path.join(tempDir, name);
      execFileSync(helper, ["capture", repoRoot, root]);
      return root;
    };
    const fingerprint = (root: string, image = nodeImage): string =>
      execFileSync(helper, ["fingerprint", root, image], { encoding: "utf8" }).trim();

    try {
      const baselineRoot = copyInputs("baseline");
      const relocatedRoot = copyInputs("relocated");
      const baseline = fingerprint(baselineRoot);
      expect(fingerprint(relocatedRoot)).toBe(baseline);

      for (const [index, input] of governedInputs
        .filter((path) => !path.endsWith("npm-deps-build-inputs.txt"))
        .entries()) {
        const changedRoot = copyInputs(`changed-${index}`);
        appendFileSync(path.join(changedRoot, input), "\n# fingerprint probe\n");
        expect(fingerprint(changedRoot), input).not.toBe(baseline);
      }
      const extendedSource = copyInputs("extended-source");
      const extraInput = "app/fingerprint-probe.txt";
      writeFileSync(path.join(extendedSource, extraInput), "declared input\n");
      appendFileSync(
        path.join(extendedSource, "docker/operations/npm-deps-build-inputs.txt"),
        extraInput
      );
      const extendedCapture = path.join(tempDir, "extended-capture");
      execFileSync(helper, ["capture", extendedSource, extendedCapture]);
      expect(readFileSync(path.join(extendedCapture, extraInput), "utf8")).toBe(
        "declared input\n"
      );
      const extendedFingerprint = fingerprint(extendedCapture);
      appendFileSync(path.join(extendedCapture, extraInput), "changed\n");
      expect(fingerprint(extendedCapture)).not.toBe(extendedFingerprint);
      expect(fingerprint(baselineRoot, `${nodeImage}-changed`)).not.toBe(baseline);

      const incompleteRoot = copyInputs("incomplete");
      rmSync(path.join(incompleteRoot, governedInputs[0]!));
      const missingInput = spawnSync(helper, ["fingerprint", incompleteRoot, nodeImage], {
        encoding: "utf8"
      });
      expect(missingInput.status).not.toBe(0);
      expect(missingInput.stdout).toBe("");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("keeps Dockerfiles on Make-owned base image args", () => {
    const makeVariables = makeSimpleVariables(readMakefile());
    const expectedArgsByDockerfile = new Map<string, BaseImageArgMapping[]>([
      [
        "docker/containers/browser-tests/Dockerfile",
        [
          {
            composeArgName: "PLAYWRIGHT_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_PLAYWRIGHT"
          }
        ]
      ],
      [
        "docker/containers/depiction-web/Dockerfile",
        [
          {
            composeArgName: "NPM_DEPS_IMAGE",
            makeVariableName: "NPM_DEPS_IMAGE"
          },
          {
            composeArgName: "WEB_IMAGE",
            makeVariableName: "WEB_IMAGE"
          }
        ]
      ],
      [
        "docker/containers/https-egress-proxy/Dockerfile",
        [
          {
            composeArgName: "PYTHON_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_PYTHON_PROXY"
          }
        ]
      ],
      [
        "docker/containers/npm-deps/Dockerfile",
        [
          {
            composeArgName: "NODE_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NODE"
          }
        ]
      ],
      [
        "docker/containers/web/Dockerfile",
        [
          {
            composeArgName: "NODE_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NODE"
          },
          {
            composeArgName: "NGINX_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NGINX"
          }
        ]
      ]
    ]);

    for (const relativePath of walk("docker/containers")) {
      if (!relativePath.endsWith("Dockerfile")) {
        continue;
      }
      const expectedArgs = expectedArgsByDockerfile.get(relativePath);
      expect(
        expectedArgs,
        `${relativePath} must have reviewed base image args`
      ).toBeDefined();

      const dockerfile = readRepoFile(relativePath);
      expect(
        dockerfile,
        `${relativePath} must not depend on Dockerfile parser directives during ordinary lanes`
      ).not.toMatch(/^#\s*(?:syntax|check)\s*=/m);
      const fromLines = dockerfile
        .split("\n")
        .filter((line) => line.trimStart().startsWith("FROM "));
      expect(fromLines.length).toBeGreaterThan(0);
      const argNames = dockerfileArgNames(dockerfile);

      for (const { composeArgName, makeVariableName } of expectedArgs ?? []) {
        expect(
          makeVariables.has(makeVariableName),
          `${relativePath} maps to known Make variable ${makeVariableName}`
        ).toBe(true);
        expect(
          [...argNames],
          `${relativePath} must declare ${composeArgName}`
        ).toContain(composeArgName);
        expect(
          dockerfile,
          `${relativePath} must not default ${composeArgName}`
        ).toMatch(new RegExp(`^ARG\\s+${composeArgName}$`, "m"));
        expect(
          dockerfile,
          `${relativePath} must use ${composeArgName} for its FROM line`
        ).toMatch(
          new RegExp(`^FROM \\$\\{${composeArgName}\\}(?:\\s+AS\\s+\\S+)?$`, "m")
        );
      }

      for (const fromLine of fromLines) {
        expect(fromLine).toMatch(/^FROM \$\{\w+\}(?:\s+AS\s+\S+)?$/);
        expect(fromLine).not.toMatch(/:latest\b/);
      }

      for (const baseImageRef of makeVariables.values()) {
        if (baseImageRef.includes("@sha256:")) {
          expect(
            dockerfile,
            `${relativePath} must not duplicate Make-owned base image ref ${baseImageRef}`
          ).not.toContain(baseImageRef);
        }
      }
    }
  });

  it("keeps dependency build context narrow", () => {
    const dockerignoreLines = readRepoFile(".dockerignore")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    expect(dockerignoreLines).toEqual([
      "*",
      "!app/",
      "!app/depiction-fixture/",
      "!app/depiction-fixture/**",
      "!app/*.html",
      "!app/package.json",
      "!app/tsconfig.json",
      "!app/vite.config.ts",
      "!app/src/",
      "!app/src/**",
      "!docker/",
      "!docker/containers/",
      "!docker/containers/depiction-web/",
      "!docker/containers/depiction-web/Dockerfile",
      "!docker/containers/shared/",
      "!docker/containers/shared/check-gui-health.sh",
      "!docker/containers/shared/validate-runtime-origin.sh",
      "!docker/containers/shared/write-runtime-config.sh",
      "!docker/containers/web/",
      "!docker/containers/web/Dockerfile",
      "!docker/containers/web/nginx.conf",
      "!docker/containers/web/runtime-config-entrypoint.sh"
    ]);
  });

  it("keeps npm dependency fetches proxied and final deps image builds offline", () => {
    const sharedEgressCompose = readRepoFile(
      "docker/compose/npm-deps.shared-egress.yml"
    );
    const dependencyBuildCompose = readRepoFile(
      "docker/compose/npm-deps.build-from-package-lock.yml"
    );
    const lockfileUpdateCompose = readRepoFile(
      "docker/compose/npm-deps.update-package-lock.yml"
    );
    const npmDepsDockerfile = readRepoFile("docker/containers/npm-deps/Dockerfile");
    const makefile = readMakefile();
    const expectedSharedNpmEgressEnvironment = {
      ALL_PROXY: "http://npm-deps-egress-proxy:8080",
      HOME: "/tmp/npm-home",
      HTTP_PROXY: "http://npm-deps-egress-proxy:8080",
      HTTPS_PROXY: "http://npm-deps-egress-proxy:8080",
      NODE_OPTIONS: "--dns-result-order=ipv4first --no-network-family-autoselection",
      NO_PROXY: "localhost,127.0.0.1,::1,npm-deps-egress-proxy",
      all_proxy: "http://npm-deps-egress-proxy:8080",
      http_proxy: "http://npm-deps-egress-proxy:8080",
      https_proxy: "http://npm-deps-egress-proxy:8080",
      no_proxy: "localhost,127.0.0.1,::1,npm-deps-egress-proxy",
      npm_config_audit: "\"false\"",
      npm_config_cache: "/tmp/npm-cache",
      npm_config_fund: "\"false\"",
      npm_config_https_proxy: "http://npm-deps-egress-proxy:8080",
      npm_config_ignore_scripts: "\"true\"",
      npm_config_proxy: "http://npm-deps-egress-proxy:8080",
      npm_config_registry: "https://registry.npmjs.org/"
    };
    const egressProxyService = composeServiceBlock(
      sharedEgressCompose,
      "npm-deps-egress-proxy"
    );
    const sharedEgressClientService = composeServiceBlock(
      sharedEgressCompose,
      "npm-deps-egress-client"
    );
    const servicesOnEgress = composeServiceNames(sharedEgressCompose).filter(
      (serviceName) => {
        const service = composeServiceBlock(sharedEgressCompose, serviceName);
        return yamlListItems(service, "networks").includes("npm_deps_egress") ||
          yamlChildKeys(service, "networks").includes("npm_deps_egress");
      }
    );

    expect(sharedEgressCompose).toContain("npm-deps-egress-proxy:");
    expect(sharedEgressCompose).toContain("context: ../containers/https-egress-proxy");
    expect(sharedEgressCompose).toContain("npm_deps_internal:\n    internal: true");
    expect(sharedEgressCompose).toContain("npm_deps_egress:\n    labels:");
    expect(sharedEgressCompose.match(/io\.github\.numpde\.nmr-gui\.runtime-working-dir:/g)).toHaveLength(2);
    expect(servicesOnEgress).toEqual(["npm-deps-egress-proxy"]);
    expectUniqueValues(
      yamlChildKeys(egressProxyService, "npm-deps-egress-proxy"),
      "npm-deps-egress-proxy service keys"
    );
    expect(yamlScalarValue(egressProxyService, "user")).toBe("\"65532:65532\"");
    expect(yamlScalarValue(egressProxyService, "read_only")).toBe("true");
    expect(yamlListItems(egressProxyService, "security_opt")).toEqual([
      "no-new-privileges:true"
    ]);
    expect(yamlListItems(egressProxyService, "cap_drop")).toEqual(["ALL"]);
    expect(yamlScalarValue(egressProxyService, "pids_limit")).toBe("64");
    expect(yamlScalarValue(egressProxyService, "cpus")).toBe("0.5");
    expect(yamlScalarValue(egressProxyService, "mem_limit")).toBe("128m");
    expect(yamlListItems(egressProxyService, "tmpfs")).toEqual([
      "/tmp:rw,nosuid,nodev,noexec,size=16m"
    ]);
    expect(yamlChildKeys(egressProxyService, "networks")).toEqual([
      "npm_deps_internal",
      "npm_deps_egress"
    ]);
    expect(sharedEgressCompose).not.toContain("external: true");
    expect(sharedEgressCompose).not.toContain("NPM_DEPS_HTTPS_PROXY");
    expect(sharedEgressCompose).toContain("NODE_OPTIONS: --dns-result-order=ipv4first --no-network-family-autoselection");
    expect(sharedEgressCompose).toContain("depends_on:\n      npm-deps-egress-proxy:");
    expect(sharedEgressCompose).toContain("condition: service_healthy");
    expect(yamlListItems(sharedEgressClientService, "networks")).toEqual([
      "npm_deps_internal"
    ]);
    // This service is an extends-only policy template. Keep package execution,
    // mounts, and outputs in concrete lanes, and make direct runs read-only.
    expect(yamlScalarValueText(sharedEgressClientService, "init")).toBe("true");
    expect(yamlScalarValueText(sharedEgressClientService, "user")).toBe("65532:65532");
    expect(yamlScalarValueText(sharedEgressClientService, "read_only")).toBe("true");
    expect(yamlListItems(sharedEgressClientService, "security_opt")).toEqual([
      "no-new-privileges:true"
    ]);
    expect(yamlListItems(sharedEgressClientService, "cap_drop")).toEqual(["ALL"]);
    expect(yamlScalarValueText(sharedEgressClientService, "pids_limit")).toBe("128");
    expect(yamlScalarValueText(sharedEgressClientService, "cpus")).toBe("1.0");
    expect(yamlScalarValueText(sharedEgressClientService, "mem_limit")).toBe("512m");
    expect(yamlBlock(sharedEgressClientService, "command")).toBe("");
    expect(yamlBlock(sharedEgressClientService, "entrypoint")).toBe("");
    expect(yamlBlock(sharedEgressClientService, "volumes")).toBe("");

    const stageNodeModulesService = composeServiceBlock(
      dependencyBuildCompose,
      "npm-deps-stage-node-modules"
    );
    const updatePackageLockService = composeServiceBlock(
      lockfileUpdateCompose,
      "npm-deps-update-package-lock"
    );
    const finalNpmDepsService = composeServiceBlock(dependencyBuildCompose, "npm-deps");

    expect(stageNodeModulesService).not.toBe("");
    expect(updatePackageLockService).not.toBe("");
    for (const [serviceName, service] of [
      ["npm-deps-stage-node-modules", stageNodeModulesService],
      ["npm-deps-update-package-lock", updatePackageLockService]
    ] as const) {
      const extendsBlock = yamlBlock(service, "extends");
      expect(yamlScalarValueText(extendsBlock, "file"), serviceName).toBe(
        "npm-deps.shared-egress.yml"
      );
      expect(yamlScalarValueText(extendsBlock, "service"), serviceName).toBe(
        "npm-deps-egress-client"
      );
    }
    expect(dependencyBuildCompose).not.toContain("npm-deps-egress-proxy:");
    expect(lockfileUpdateCompose).not.toContain("npm-deps-egress-proxy:");
    expect(dependencyBuildCompose).not.toContain("npm_deps_egress");
    expect(lockfileUpdateCompose).not.toContain("npm_deps_egress");
    expect(composeBindMounts(stageNodeModulesService)).toEqual([
      {
        source: "${NPM_DEPS_INPUT_DIR:?missing_NPM_DEPS_INPUT_DIR}",
        target: "/input",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "${NPM_DEPS_BUILD_CONTEXT:?missing_NPM_DEPS_BUILD_CONTEXT}",
        target: "/out",
        readOnly: false,
        createHostPath: "false"
      }
    ]);
    expect(composeBindMounts(updatePackageLockService)).toEqual([
      {
        source: "${NPM_DEPS_INPUT_DIR:?missing_NPM_DEPS_INPUT_DIR}",
        target: "/input",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "${NPM_DEPS_OUTPUT_DIR:?missing_NPM_DEPS_OUTPUT_DIR}",
        target: "/out",
        readOnly: false,
        createHostPath: "false"
      }
    ]);
    const wholeCheckoutMountSource =
      /^(?:\.\/?$|\.\.\/\.\.(?:\/|$)|app(?:\/|$)|\/repo(?:\/|$)|\/home\/ra\/repos\/nmr-gui-v1(?:\/|$))/;
    for (const [serviceName, service] of [
      ["npm-deps-stage-node-modules", stageNodeModulesService],
      ["npm-deps-update-package-lock", updatePackageLockService]
    ] as const) {
      for (const mount of composeBindMounts(service)) {
        expect(mount.source, `${serviceName} must not mount the checkout`).not.toMatch(
          wholeCheckoutMountSource
        );
      }
    }
    for (const [serviceName, service, extraEnvironment] of [
      ["npm-deps-stage-node-modules", stageNodeModulesService, {}],
      [
        "npm-deps-update-package-lock",
        updatePackageLockService,
        { npm_config_package_lock: "\"true\"" }
      ]
    ] as const) {
      const expectedEnvironment = {
        ...expectedSharedNpmEgressEnvironment,
        ...extraEnvironment
      };
      const environmentEntries = [
        ...yamlChildScalarEntries(sharedEgressClientService, "environment"),
        ...yamlChildScalarEntries(service, "environment")
      ];
      expectUniqueKeys(environmentEntries, `${serviceName} environment keys`);
      expect(Object.fromEntries(environmentEntries), serviceName).toEqual(
        expectedEnvironment
      );

      expect(yamlListItems(service, "command"), serviceName).toEqual([
        "sh",
        "-eu",
        "-c",
        "|"
      ]);
    }
    expectNpmDepsCommandContract(
      "npm-deps-stage-node-modules",
      yamlShellScriptLines(stageNodeModulesService, "command"),
      [
        "mkdir -p /tmp/app-work",
        "cp -a /input/. /tmp/app-work/",
        "cd /tmp/app-work",
        "npm ci --ignore-scripts",
        "node dependency-patches/smiles-drawer-svg-csp.mjs",
        "cp -a package.json package-lock.json node_modules /out/"
      ]
    );
    expectNpmDepsCommandContract(
      "npm-deps-update-package-lock",
      yamlShellScriptLines(updatePackageLockService, "command"),
      [
        "mkdir -p /tmp/app-work",
        "cp -a /input/. /tmp/app-work/",
        "cd /tmp/app-work",
        "npm install --package-lock-only --ignore-scripts",
        "cp package-lock.json /out/package-lock.json"
      ]
    );
    expect(dependencyBuildCompose).toContain("user: \"${LOCAL_UID:?missing_LOCAL_UID}:${LOCAL_GID:?missing_LOCAL_GID}\"");
    expect(yamlBlock(finalNpmDepsService, "build")).toContain(
      "context: ${NPM_DEPS_BUILD_CONTEXT:?missing_NPM_DEPS_BUILD_CONTEXT}"
    );
    expect(yamlScalarValueText(yamlBlock(finalNpmDepsService, "build"), "dockerfile")).toBe("Dockerfile");
    expect(yamlScalarValue(yamlBlock(finalNpmDepsService, "build"), "network")).toBe(
      "none"
    );
    expect(
      yamlScalarValueText(
        yamlBlock(yamlBlock(finalNpmDepsService, "build"), "args"),
        "NPM_DEPS_BUILD_FINGERPRINT_LABEL"
      )
    ).toBe("${NPM_DEPS_BUILD_FINGERPRINT_LABEL:?missing_NPM_DEPS_BUILD_FINGERPRINT_LABEL}");
    expect(
      yamlScalarValueText(
        yamlBlock(yamlBlock(finalNpmDepsService, "build"), "args"),
        "NPM_DEPS_BUILD_FINGERPRINT"
      )
    ).toBe("${NPM_DEPS_BUILD_FINGERPRINT:?missing_NPM_DEPS_BUILD_FINGERPRINT}");
    expect(yamlScalarValueText(finalNpmDepsService, "user")).toBe("65532:65532");
    expect(yamlScalarValueText(finalNpmDepsService, "read_only")).toBe("true");
    expect(yamlScalarValueText(finalNpmDepsService, "network_mode")).toBe("none");

    expect(npmDepsDockerfile).toMatch(/^ARG NPM_DEPS_BUILD_FINGERPRINT_LABEL$/m);
    expect(npmDepsDockerfile).toMatch(/^ARG NPM_DEPS_BUILD_FINGERPRINT$/m);
    expect(npmDepsDockerfile).toMatch(
      /^LABEL \$\{NPM_DEPS_BUILD_FINGERPRINT_LABEL\}=\$\{NPM_DEPS_BUILD_FINGERPRINT\}$/m
    );
    expect(npmDepsDockerfile).toContain("COPY node_modules ./node_modules");
    expect(npmDepsDockerfile).not.toMatch(/\bRUN\s+npm\s+(?:ci|install)\b/);
    expect(npmDepsDockerfile).not.toContain("registry.npmjs.org");

    expect(makefile).not.toContain("NPM_DEPS_DOCKERFILE");
    expectMakeComposeLane(
      makefile,
      "NPM_DEPS_UPDATE_COMPOSE",
      "$(NPM_DEPS_UPDATE_PROJECT)",
      [
        "docker/compose/npm-deps.shared-egress.yml",
        "docker/compose/npm-deps.update-package-lock.yml"
      ]
    );
    expect(makefile).toContain("test -d \"$$build_context/node_modules\"");
    expect(makefile).not.toMatch(/down --remove-orphans[^\n]*\|\| true/);
    const npmBuildRecipe = makeDefineBody(
      makefile,
      "NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE"
    );
    const dockerfileCapture = npmBuildRecipe.indexOf(
      'cp "$$snapshot_root/docker/containers/npm-deps/Dockerfile" "$$build_context/Dockerfile"'
    );
    expect(dockerfileCapture).toBeGreaterThan(npmBuildRecipe.indexOf("run --build --rm npm-deps-stage-node-modules"));
    expect(dockerfileCapture).toBeLessThan(npmBuildRecipe.indexOf("build npm-deps;"));
    const lockfileUpdateCleanup = makeRecipeLinesForTarget(
      makefile,
      "__npm-deps/update-package-lock"
    ).join("\n");
    expect(lockfileUpdateCleanup).toMatch(
      /NPM_DEPS_UPDATE_COMPOSE\) down --remove-orphans[^\n]*then workspace_retired=0/
    );
    expect(npmBuildRecipe).toMatch(
      /NPM_DEPS_SNAPSHOT_COMPOSE\) down --remove-orphans[^\n]*then workspace_retired=0/
    );
    for (const cleanupOwner of [lockfileUpdateCleanup, npmBuildRecipe]) {
      expect(cleanupOwner).toContain("$(call ASSERT_PROJECT_OWNERSHIP,");
      expect(cleanupOwner).toContain("$(call ASSERT_PROJECT_RETIRED,");
      expect(cleanupOwner).toMatch(/"\$\$status" -eq 0[^\n]*"\$\$cleanup_status" -ne 0/);
    }
    expect(makefile).not.toContain("NPM_DEPS_HTTPS_PROXY");
  });

  it("keeps direct package metadata sources registry-compatible", () => {
    const packageJson = JSON.parse(readRepoFile("app/package.json")) as PackageJson;
    const directDependencySections = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies"
    ] as const;

    for (const sectionName of directDependencySections) {
      for (const [packageName, spec] of Object.entries(packageJson[sectionName] ?? {})) {
        expect(
          isNonRegistryPackageSpec(spec),
          `${sectionName}.${packageName} must use a registry-compatible spec`
        ).toBe(false);
      }
    }

    for (const sectionName of ["dependencies", "devDependencies"] as const) {
      for (const [packageName, spec] of Object.entries(packageJson[sectionName] ?? {})) {
        expect(
          isExactSemverLiteral(spec),
          `${sectionName}.${packageName} must use an exact semver version; ranges are rejected by the repeatability policy`
        ).toBe(true);
      }
    }
  });

  it("keeps lockfile package sources registry-backed and integrity-pinned", () => {
    const packageLock = JSON.parse(readRepoFile("app/package-lock.json")) as PackageLock;
    let checkedResolvedPackages = 0;

    for (const [packagePath, packageEntry] of Object.entries(packageLock.packages ?? {})) {
      if (!packagePath.startsWith("node_modules/") || packageEntry.resolved === undefined) {
        continue;
      }

      checkedResolvedPackages += 1;
      expect(
        packageEntry.resolved,
        `${packagePath}.resolved must come from the npm registry`
      ).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      expect(
        packageEntry.integrity,
        `${packagePath}.integrity must be present for resolved lockfile entries`
      ).toEqual(expect.any(String));
      expect(packageEntry.integrity?.length ?? 0).toBeGreaterThan(0);
    }

    expect(checkedResolvedPackages).toBeGreaterThan(0);
  });

  it("keeps the HTTPS egress proxy policy narrow", () => {
    const dockerfile = readRepoFile("docker/containers/https-egress-proxy/Dockerfile");

    expect(dockerfile).toContain("USER 65532:65532");
    expect(dockerfile).toContain(
      'ENTRYPOINT ["python3", "/usr/local/bin/https-egress-proxy"]'
    );
    expect(dockerfile).not.toMatch(/\b(?:apk|pip|npm|curl|wget)\b/);

    const repoChecksService = composeServiceBlock(
      readRepoFile("docker/compose/tests.repo-checks.yml"),
      "python-policy-tests"
    );
    expectReadOnlyComposeBind(
      repoChecksService,
      "../../docker/containers",
      "/repo/docker/containers"
    );
  });

  it("keeps runtime env examples lane-owned and documentation-only", () => {
    const runtimeExampleDir = listDir("config/runtime");
    expect(runtimeExampleDir).toEqual([
      "dev-solo.env.example",
      "edge.env.example"
    ]);
    const edgeEnvExample = readRepoFile("config/runtime/edge.env.example");
    const devSoloEnvExample = readRepoFile(
      "config/runtime/dev-solo.env.example"
    );

    for (const example of [edgeEnvExample, devSoloEnvExample]) {
      expect(example).toContain("NMR_API_ORIGIN=");
    }
    expect(edgeEnvExample).toContain("NMR_GUI_EDGE_NETWORK=");
    expect(edgeEnvExample).not.toContain("NMR_GUI_DEV_HOST_PORT=");
    expect(devSoloEnvExample).toContain("NMR_GUI_DEV_HOST_PORT=");
    expect(devSoloEnvExample).not.toContain("NMR_GUI_EDGE_NETWORK=");

    const executableSurface = [...makeSourcePaths(), ...walk("docker/compose")];
    for (const relativePath of executableSurface) {
      expect(
        readRepoFile(relativePath),
        `${relativePath} must not load files from config/runtime`
      ).not.toContain("config/runtime/");
    }
  });

  it("keeps dev runtime config explicit and splits edge from solo exposure", () => {
    const devBaseCompose = readRepoFile("docker/compose/dev.base.yml");
    const devSoloCompose = readRepoFile("docker/compose/dev.solo.up.yml");
    const sharedEdgeCompose = readRepoFile("docker/compose/shared-edge.yml");
    expect(devBaseCompose).toContain(
      'NMR_API_ORIGIN: "${NMR_API_ORIGIN:-}"'
    );
    expect(devBaseCompose).not.toContain("NMR_GUI_DEV_PORT");
    expect(devBaseCompose).not.toContain("NMR_GUI_DEV_HOST_PORT");
    expect(devBaseCompose).toContain(
      "/runtime/write-runtime-config.sh /app/public/runtime-config.js"
    );
    const devBaseService = composeServiceBlock(devBaseCompose, "dev");
    expectReadOnlyComposeBind(
      devBaseService,
      "../containers/shared/validate-runtime-origin.sh",
      "/runtime/validate-runtime-origin.sh"
    );
    expectReadOnlyComposeBind(
      devBaseService,
      "../containers/shared/write-runtime-config.sh",
      "/runtime/write-runtime-config.sh"
    );
    expect(devBaseCompose).not.toContain("write-runtime-config.mjs");
    expect(devBaseCompose).toContain("--port 5177 --strictPort");
    expect(devBaseCompose).not.toContain("ports:");
    expect(devBaseCompose).not.toContain("networks:");
    expect(devBaseCompose).not.toContain("NMR_GUI_EDGE_NETWORK");
    expect(readRepoFile("app/vite.config.ts")).toContain(
      '"X-Nmr-Gui-Topology": guiTopology'
    );
    expect(sharedEdgeCompose).not.toContain(":?");
    expect(devSoloCompose).toContain("io.github.numpde.nmr-gui.runtime-working-dir");
    expect(devSoloCompose).toContain("NMR_GUI_RUNTIME_WORKING_DIR");
  });

  it("keeps dev and depiction on one Vite source boundary", () => {
    const sharedService = composeServiceBlock(
      readRepoFile("docker/compose/vite.shared.yml"),
      "vite"
    );
    expect(composeBindMounts(sharedService)).toEqual([
      {
        source: "../../app/package.json",
        target: "/app/package.json",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "../../app/package-lock.json",
        target: "/app/package-lock.json",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "../../app/src",
        target: "/app/src",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "../../app/tsconfig.json",
        target: "/app/tsconfig.json",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "../../app/vite.config.ts",
        target: "/app/vite.config.ts",
        readOnly: true,
        createHostPath: "false"
      }
    ]);
    expect(yamlListItems(sharedService, "tmpfs")).toEqual([
      "/tmp:size=64m,mode=1777,noexec,nosuid,nodev",
      "/app/node_modules/.vite-temp:size=64m,uid=65532,gid=65532,mode=0700,noexec,nosuid,nodev"
    ]);
    expect(sharedService).not.toContain("NMR_API_ORIGIN");
    expect(sharedService).not.toContain("/api-contract");
    expect(sharedService).not.toContain("/runtime/");

    for (const composeFile of ["dev.base.yml", "tests.depiction.yml"]) {
      const service = composeServiceBlock(
        readRepoFile(`docker/compose/${composeFile}`),
        "dev"
      );
      const extension = yamlBlock(service, "extends");
      expect(yamlScalarValueText(extension, "file"), composeFile)
        .toBe("vite.shared.yml");
      expect(yamlScalarValueText(extension, "service"), composeFile)
        .toBe("vite");
    }
  });

  it("keeps web runtime config explicit and edge-routed", () => {
    const webCompose = readRepoFile("docker/compose/web.base.yml");
    expect(webCompose).toContain(
      'NMR_API_ORIGIN: "${NMR_API_ORIGIN:-}"'
    );
    expect(webCompose).not.toContain("NMR_GUI_WEB_HOST_PORT");

    const webBuildCompose = readRepoFile(
      "docker/compose/web.build-from-source.yml"
    );
    const webBuildService = composeServiceBlock(webBuildCompose, "web");
    expect(yamlScalarValue(yamlBlock(webBuildService, "build"), "network")).toBe(
      "none"
    );
    expect(webBuildCompose).toContain("image: ${WEB_IMAGE:?missing_WEB_IMAGE}");
    expect(webBuildCompose).toContain(
      "context: ${WEB_BUILD_CONTEXT:?missing_WEB_BUILD_CONTEXT}"
    );
    expect(webBuildCompose).toContain(
      "NPM_DEPS_IMAGE: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
    );
  });

  it("wires the shared GUI health admission into every runtime kind", () => {
    const probePath = "docker/containers/shared/check-gui-health.sh";
    expect(statSync(repoPath(probePath)).mode & 0o111).not.toBe(0);
    expectReadOnlyComposeBind(
      composeServiceBlock(readRepoFile("docker/compose/dev.base.yml"), "dev"),
      "../containers/shared/check-gui-health.sh",
      "/runtime/check-gui-health.sh"
    );
    expect(readRepoFile("docker/containers/web/Dockerfile")).toContain(
      `COPY ${probePath} /runtime/check-gui-health.sh`
    );
  });

  it("keeps production runtime assembly on shared config authorities", () => {
    const entrypoint = readRepoFile(
      "docker/containers/web/runtime-config-entrypoint.sh"
    );
    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    expect(webDockerfile).toContain(
      "COPY docker/containers/web/nginx.conf /runtime/nginx.conf.template"
    );
    expect(webDockerfile).toContain(
      "COPY docker/containers/shared/validate-runtime-origin.sh /runtime/validate-runtime-origin.sh"
    );
    expect(webDockerfile).toContain(
      "COPY docker/containers/shared/write-runtime-config.sh /runtime/write-runtime-config.sh"
    );
    expect(entrypoint).toContain(
      "/runtime/write-runtime-config.sh /tmp/runtime-config.js"
    );
    expect(entrypoint).not.toContain("window.__NMR_GUI_RUNTIME_CONFIG__");
  });

  it("exercises the shared runtime config writer contract", () => {
    const scriptPath = repoPath("docker/containers/shared/write-runtime-config.sh");
    const runtimeWriterEnv = {
      ...process.env,
      NMR_GUI_ADMITTED_REVISION: "unadmitted"
    };
    const validOrigins = [
      "https://api.example.test",
      "https://api.example.test:8443",
      "https://127.0.0.1:8000",
      "https://[::1]:8000"
    ];
    const invalidOrigins = [
      "ftp://api.example.test",
      "HTTPS://api.example.test",
      "https://API.example.test",
      "https://api.example.test/",
      "https://api.example.test.",
      "https://api.example.test/v1",
      "https://user:pass@api.example.test",
      "https://api.example.test:443",
      "https://api.example.test:08443",
      "https://api.example.test:70000",
      "https://127.1:8000",
      "https://127.00.0.1:8000",
      "https://256.0.0.1:8000",
      "https://api.123",
      "https://-api.example.test",
      "https://[2001:db8::1]:8000",
      "https://api.example.test\";alert(1)//"
    ];

    for (const origin of validOrigins) {
      const tempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
      const outputPath = path.join(tempDir, "runtime-config.js");
      try {
        execFileSync(scriptPath, [outputPath], {
          env: { ...runtimeWriterEnv, NMR_API_ORIGIN: origin }
        });
        expect(readFileSync(outputPath, "utf8")).toBe(
          `window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"${origin}","sourceCommit":null};\n`
        );
        expect(new URL(origin).origin).toBe(origin);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    }

    const devHttpTempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
    try {
      const outputPath = path.join(devHttpTempDir, "runtime-config.js");
      execFileSync(scriptPath, [outputPath], {
        env: { ...runtimeWriterEnv, NMR_API_ORIGIN: "http://127.0.0.1:8000" }
      });
      expect(readFileSync(outputPath, "utf8")).toBe(
        'window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"http://127.0.0.1:8000","sourceCommit":null};\n'
      );
    } finally {
      rmSync(devHttpTempDir, { recursive: true, force: true });
    }

    const prodHttpTempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
    try {
      const outputPath = path.join(prodHttpTempDir, "runtime-config.js");
      const result = spawnSync(scriptPath, [outputPath], {
        env: {
          ...runtimeWriterEnv,
          NMR_API_ORIGIN: "http://127.0.0.1:8000",
          NMR_API_ORIGIN_REQUIRE_HTTPS: "1"
        },
        encoding: "utf8"
      });
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe(
        "NMR_API_ORIGIN must be an HTTPS origin when HTTPS is required.\n"
      );
      expect(existsSync(outputPath)).toBe(false);
    } finally {
      rmSync(prodHttpTempDir, { recursive: true, force: true });
    }

    const prodNonCanonicalTempDir = mkdtempSync(
      path.join(os.tmpdir(), "nmr-runtime-config-")
    );
    try {
      const outputPath = path.join(prodNonCanonicalTempDir, "runtime-config.js");
      const result = spawnSync(scriptPath, [outputPath], {
        env: {
          ...runtimeWriterEnv,
          NMR_API_ORIGIN: "HTTPS://api.example.test",
          NMR_API_ORIGIN_REQUIRE_HTTPS: "1"
        },
        encoding: "utf8"
      });
      expect(result.status).toBe(2);
      expect(result.stderr).toBe(
        "NMR_API_ORIGIN must use a canonical HTTP(S) origin with lowercase DNS, IPv4, or [::1].\n"
      );
      expect(existsSync(outputPath)).toBe(false);
    } finally {
      rmSync(prodNonCanonicalTempDir, { recursive: true, force: true });
    }

    for (const origin of invalidOrigins) {
      const tempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
      const outputPath = path.join(tempDir, "runtime-config.js");
      try {
        expect(() =>
          execFileSync(scriptPath, [outputPath], {
            env: { ...runtimeWriterEnv, NMR_API_ORIGIN: origin },
            stdio: "pipe"
          })
        ).toThrow();
        expect(existsSync(outputPath)).toBe(false);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    }

    for (const sourceCommit of [
      "0123456789abcdef0123456789abcdef01234567",
      "0123456789abcdef".repeat(4)
    ]) {
      const tempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
      const outputPath = path.join(tempDir, "runtime-config.js");
      try {
        execFileSync(scriptPath, [outputPath], {
          env: {
            ...runtimeWriterEnv,
            NMR_API_ORIGIN: "https://api.example.test",
            NMR_GUI_ADMITTED_REVISION: sourceCommit
          }
        });
        expect(readFileSync(outputPath, "utf8")).toBe(
          `window.__NMR_GUI_RUNTIME_CONFIG__ = {"nmrApiOrigin":"https://api.example.test","sourceCommit":"${sourceCommit}"};\n`
        );
        expect(JSON.parse(readFileSync(path.join(tempDir, "runtime-config.json"), "utf8")))
          .toEqual({ nmrApiOrigin: "https://api.example.test", sourceCommit });
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    }

    for (const revision of [
      "",
      "0123456",
      "0123456789ABCDEF0123456789ABCDEF01234567"
    ]) {
      const tempDir = mkdtempSync(path.join(os.tmpdir(), "nmr-runtime-config-"));
      const outputPath = path.join(tempDir, "runtime-config.js");
      try {
        const result = spawnSync(scriptPath, [outputPath], {
          env: {
            ...runtimeWriterEnv,
            NMR_API_ORIGIN: "https://api.example.test",
            NMR_GUI_ADMITTED_REVISION: revision
          },
          encoding: "utf8"
        });
        expect(result.status).toBe(2);
        expect(result.stderr).toContain("Cannot write GUI runtime config");
        expect(existsSync(outputPath)).toBe(false);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    }
  });

  it("does not copy API contract snapshots under app", () => {
    expect(listDir("api-contract")).toEqual([
      "nmr_api_public.v1.json",
      "user_private_signing.v1.schema.json",
      "user_private_signing.v2.schema.json"
    ]);
    for (const relativePath of walk("app")) {
      expect(relativePath).not.toMatch(/nmr_api_public\.v1\.json$/);
      if (relativePath.endsWith(".json")) {
        const fileName = path.basename(relativePath);
        expect(fileName).not.toMatch(/(?:openapi|contract|schema)/i);
      }
    }
  });

  it("makes the contract snapshot available only to contract-aware validation lanes", () => {
    const unitCompose = readRepoFile("docker/compose/tests.unit.yml");
    const repoChecksCompose = readRepoFile("docker/compose/tests.repo-checks.yml");
    expectReadOnlyComposeBind(
      composeServiceBlock(unitCompose, "unit-tests"),
      "${API_CONTRACT_SOURCE_DIR:?missing_API_CONTRACT_SOURCE_DIR}",
      "/api-contract"
    );
    expectReadOnlyComposeBind(
      composeServiceBlock(repoChecksCompose, "repo-checks"),
      "../../api-contract",
      "/api-contract"
    );
  });

  it("generates client contracts in one offline narrow-write lane", () => {
    const compose = readRepoFile("docker/compose/api-contract.generate.yml");
    const generate = composeServiceBlock(compose, "api-contract-generate");
    const output = {
      source: "${API_CONTRACT_GENERATED_DIR:?missing_API_CONTRACT_GENERATED_DIR}",
      target: "/app/src/generated/nmr-api",
      createHostPath: "false"
    };

    expect(yamlDirectScalarValue(generate, "network_mode")).toBe('"none"');
    expect(yamlDirectScalarValue(generate, "read_only")).toBe("true");
    expect(generate).toContain("no-new-privileges:true");
    expect(generate).toContain("cap_drop:\n      - ALL");
    expectReadOnlyComposeBind(
      generate,
      "${API_CONTRACT_SOURCE_DIR:?missing_API_CONTRACT_SOURCE_DIR}",
      "/api-contract"
    );
    expectReadOnlyComposeBind(generate, "../../app/scripts", "/app/scripts");
    expect(composeBindMounts(generate)).toContainEqual({
      ...output,
      readOnly: false
    });
    expect(yamlDirectScalarValue(generate, "user")).toBe(
      '"${LOCAL_UID:?missing_LOCAL_UID}:${LOCAL_GID:?missing_LOCAL_GID}"'
    );
    expect(compose).not.toContain("api-contract-check-generated:");

    const makefile = readMakefile();
    expect(makeLogicalRecipeForTarget(makefile, "api-contract/generate"))
      .toContain("RUN_WITH_NPM_DEPS_IMAGE_LOCK");
    expect(makeLogicalRecipeForTarget(makefile, "api-contract/check-generated"))
      .toContain("RUN_WITH_NPM_DEPS_IMAGE_LOCK");
    expect(makeLogicalRecipeForTarget(makefile, "_api-contract/check-generated"))
      .toContain("api-contract-generate npm run check:api-contract-generated");
  });

  it("keeps raw API contracts and generators out of application runtime builds", () => {
    const packageJson = JSON.parse(readRepoFile("app/package.json")) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts).not.toHaveProperty("check:api-contract-admission");
    for (const scriptName of ["dev", "build"] as const) {
      expect(packageJson.scripts[scriptName]).not.toMatch(
        /api-contract|tests\/unit|vitest/
      );
    }

    const devCompose = readRepoFile("docker/compose/dev.base.yml");
    expect(composeServiceBlock(devCompose, "dev")).not.toMatch(
      /api-contract|app\/scripts|tests\/unit/
    );

    const dockerignore = readRepoFile(".dockerignore");
    expect(dockerignore).not.toMatch(/^!api-contract(?:\/|$)/m);
    expect(dockerignore).not.toMatch(/^!app\/scripts(?:\/|$)/m);
    expect(dockerignore).not.toMatch(/^!tests(?:\/|$)/m);

    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    expect(webDockerfile).not.toMatch(/api-contract|app\/scripts|COPY tests/);

    const makefile = readMakefile();
    for (const target of [
      "dev/up",
      "dev/solo/up",
      "integration/dev-local/up",
      "integration/dev/up",
      "integration/web/up",
      "web/image/build-from-source",
      "web/up"
    ]) {
      expect(
        makePrerequisiteWordsForTarget(makefile, target),
        `${target} must verify the generated contract before taking runtime locks`
      ).toContain("api-contract/check-generated");
    }
  });

  it("keeps container consumers on explicit identities and hardening", () => {
    const expected = [
      {
        composeFile: "docker/compose/browser.shared.yml",
        serviceName: "browser",
        user: "pwuser",
        home: "/tmp/home"
      },
      {
        composeFile: "docker/compose/vite.shared.yml",
        serviceName: "vite",
        user: "65532:65532",
        home: "/tmp/npm-home"
      },
      {
        composeFile: "docker/compose/tests.unit.yml",
        serviceName: "unit-tests",
        user: "65532:65532",
        home: "/tmp/npm-home"
      },
      {
        composeFile: "docker/compose/tests.repo-checks.yml",
        serviceName: "repo-checks",
        user: "65532:65532",
        home: "/tmp/npm-home"
      }
    ] as const;
    for (const entry of expected) {
      const { composeFile, serviceName, user } = entry;
      const service = composeServiceBlock(readRepoFile(composeFile), serviceName);
      expect(yamlScalarValueText(service, "read_only"), composeFile).toBe("true");
      expect(yamlScalarValueText(service, "user"), composeFile).toBe(user);
      expect(yamlListItems(service, "security_opt"), composeFile).toEqual([
        "no-new-privileges:true"
      ]);
      expect(yamlListItems(service, "cap_drop"), composeFile).toEqual(["ALL"]);
      if ("home" in entry) {
        expect(
          yamlScalarValueText(yamlBlock(service, "environment"), "HOME"),
          composeFile
        ).toBe(entry.home);
      }
    }
  });

  it("keeps browser proof entrypoints reachable and pinned", () => {
    const makefile = readMakefile();
    const browserProofs = makeLogicalRecipeForTarget(makefile, "_tests/browser");
    expect(browserProofs)
      .toContain("$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_tests/browser/production)");
    expect(browserProofs)
      .toContain("$(MAKE) --no-print-directory _tests/browser/depiction");
    expect(makeLogicalRecipeForTarget(
      makefile,
      "_tests/browser/production"
    )).toContain("run --rm --no-deps browser-tests");
    expect(makeLogicalRecipeForTarget(
      makefile,
      "_tests/browser/depiction"
    )).toContain("run --rm --no-deps browser-visual");
    expect(makeLogicalRecipeForTarget(
      makefile,
      "_tests/depiction-references/update"
    )).toContain("run --rm --no-deps browser-reference-update");
    expect(makeLogicalRecipeForTarget(
      makefile,
      "_tests/signed-job-lifecycle"
    )).toContain("tests/system/rehearse-signed-job-lifecycle.sh");
    const packageJson = JSON.parse(readRepoFile("app/package.json")) as {
      devDependencies: Record<string, string>;
    };
    const playwrightImage = makeSimpleVariables(makefile).get(
      "DOCKER_BASE_IMAGE_PLAYWRIGHT"
    );
    expect(playwrightImage).toContain(
      `playwright:v${packageJson.devDependencies.playwright}-noble@sha256:`
    );
  });

  it("keeps local service-image consumers from pulling at compose runtime", () => {
    const composeFiles = [
      "docker/compose/api-contract.generate.yml",
      "docker/compose/dev.base.yml",
      "docker/compose/dev.up.yml",
      "docker/compose/dev.solo.up.yml",
      "docker/compose/tests.unit.yml",
      "docker/compose/tests.repo-checks.yml",
      "docker/compose/tests.prod-shaped.yml",
      "docker/compose/browser.shared.yml",
      "docker/compose/tests.depiction.yml",
      "docker/compose/vite.shared.yml",
      "docker/compose/web.base.yml",
      "docker/compose/web.up.yml"
    ];

    for (const composeFile of composeFiles) {
      const compose = readRepoFile(composeFile);
      for (const serviceName of composeServiceNames(compose)) {
        const service = composeServiceBlock(compose, serviceName);
        if (
          service.includes("image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}") ||
          service.includes("image: ${WEB_IMAGE:?missing_WEB_IMAGE}") ||
          service.includes("image: ${BROWSER_TESTS_IMAGE:?missing_BROWSER_TESTS_IMAGE}") ||
          service.includes("image: ${DEPICTION_WEB_IMAGE:?missing_DEPICTION_WEB_IMAGE}")
        ) {
          expect(service, `${composeFile} ${serviceName}`).toContain(
            "pull_policy: never"
          );
        }
      }
    }
  });

  it("keeps repo-local final image tags owned by Make", () => {
    const makefile = readMakefile();
    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    const finalImageComposeRefs = new Map([
      [
        "docker/compose/browser.shared.yml",
        "image: ${BROWSER_TESTS_IMAGE:?missing_BROWSER_TESTS_IMAGE}"
      ],
      [
        "docker/compose/tests.depiction.yml",
        "image: ${DEPICTION_WEB_IMAGE:?missing_DEPICTION_WEB_IMAGE}"
      ],
      [
        "docker/compose/npm-deps.build-from-package-lock.yml",
        "image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
      ],
      [
        "docker/compose/tests.unit.yml",
        "image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
      ],
      [
        "docker/compose/tests.repo-checks.yml",
        "image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
      ],
      [
        "docker/compose/vite.shared.yml",
        "image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
      ],
      [
        "docker/compose/web.base.yml",
        "image: ${WEB_IMAGE:?missing_WEB_IMAGE}"
      ],
      [
        "docker/compose/web.build-from-source.yml",
        "image: ${WEB_IMAGE:?missing_WEB_IMAGE}"
      ]
    ]);

    for (const [composeFile, expectedImageRef] of finalImageComposeRefs) {
      const compose = readRepoFile(composeFile);
      expect(compose, composeFile).toContain(expectedImageRef);
      expect(compose, composeFile).not.toContain(
        "image: nmr-gui/npm-deps:built-from-package-lock"
      );
      expect(compose, composeFile).not.toContain(
        "image: nmr-gui/web:built-from-source"
      );
    }
    expect(webDockerfile).toContain("ARG NPM_DEPS_IMAGE");
    expect(webDockerfile).toContain("FROM ${NPM_DEPS_IMAGE} AS npm_deps");
    expect(webDockerfile).toContain("COPY --from=npm_deps /app/node_modules ./node_modules");
    expect(webDockerfile).not.toContain(
      "COPY --from=nmr-gui/npm-deps:built-from-package-lock"
    );
    expect(makefile).toContain("$(FINAL_IMAGE_ENV) $(TESTS_UNIT_COMPOSE)");
    expect(makefile).toContain("$(FINAL_IMAGE_ENV) $(TESTS_REPO_CHECKS_COMPOSE)");
    expect(makefile).toContain("$(FINAL_IMAGE_ENV) $(DEV_SOLO_COMPOSE) up");
    expect(makefile).toContain("$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) up");
  });

  it("stages and admits one coherent API contract candidate before publishing it", () => {
    const makefile = readMakefile();
    const publicUpdateRecipe = makeRecipeLinesForTarget(
      makefile,
      "api-contract/update-from-api-repo"
    ).join("\n");
    const updateLockRecipe = makeRecipeLinesForTarget(
      makefile,
      "_api-contract/update-from-api-repo"
    ).join("\n");
    const apiContractRecipe = makeRecipeLinesForTarget(
      makefile,
      "__api-contract/update-from-api-repo"
    ).join("\n");
    const apiContractCheckRecipe = makeRecipeLinesForTarget(
      makefile,
      "api-contract/check-from-api-repo"
    ).join("\n");
    expect(makeSimpleVariables(makefile).get("NMR_API_REPO")).toBe(
      "../nmr-api-v1"
    );
    expect(
      makeSimpleVariables(makefile).get("NMR_API_PUBLIC_CONTRACT_ARTIFACT")
    ).toBe(
      "nmr_api/public/openapi/openapi.v1.json"
    );
    expect(makeSimpleVariables(makefile).get("GUI_PUBLIC_CONTRACT_SNAPSHOT")).toBe(
      "api-contract/nmr_api_public.v1.json"
    );
    expect(
      makeSimpleVariables(makefile).get("NMR_API_SIGNING_CONTRACT_ARTIFACT")
    ).toBe(
      "nmr_api/security/user_private_signing_schema/user_private_signing.v2.schema.json"
    );
    expect(makeSimpleVariables(makefile).get("GUI_SIGNING_CONTRACT_SNAPSHOT")).toBe(
      "api-contract/user_private_signing.v2.schema.json"
    );
    expect(apiContractCheckRecipe).toContain('git -C "$(NMR_API_REPO)" show');
    expect(apiContractCheckRecipe).toContain(
      "$$source_head:$(NMR_API_PUBLIC_CONTRACT_ARTIFACT)"
    );
    expect(apiContractCheckRecipe).toContain('>"$$public_source_file"');
    expect(apiContractCheckRecipe).toContain(
      'cmp -s "$$public_source_file" "$(GUI_PUBLIC_CONTRACT_SNAPSHOT)"'
    );
    expect(apiContractCheckRecipe).toContain(
      "$$source_head:$(NMR_API_SIGNING_CONTRACT_ARTIFACT)"
    );
    expect(apiContractCheckRecipe).toContain('>"$$signing_source_file"');
    expect(apiContractCheckRecipe).toContain(
      'cmp -s "$$signing_source_file" "$(GUI_SIGNING_CONTRACT_SNAPSHOT)"'
    );
    expect(apiContractCheckRecipe).not.toMatch(/\b(?:cp|mv|install|mkdir|docker)\b/);
    expect(publicUpdateRecipe).toContain(
      "$(LOCAL_DOCKER_LOCK) api-contract-update"
    );
    expect(updateLockRecipe).toContain("RUN_WITH_NPM_DEPS_IMAGE_LOCK");
    expect(apiContractRecipe).toContain("$(ENSURE_NPM_DEPS_IMAGE)");
    expect(
      makeRecipeLinesForTarget(makefile, "_tests/unit").join("\n")
    ).toContain('API_CONTRACT_SOURCE_DIR="$(CURDIR)/api-contract"');
    expect(apiContractRecipe).toContain("artifact_state() {");
    expect(apiContractRecipe.match(/\$\$source_head:/g)).toHaveLength(3);
    expect(apiContractCheckRecipe.match(/\$\$source_head:/g)).toHaveLength(3);
    expect(apiContractRecipe).toContain('git -C "$(NMR_API_REPO)" show');
    expect(apiContractRecipe).toContain(
      '--fixture "$$candidate_dir/tests/system/fixtures/nmr-api"'
    );
    expect(apiContractRecipe).toContain(
      '--contracts "$$candidate_contract" stage'
    );
    expect(apiContractRecipe).toContain(
      '--repository "$(NMR_API_REPO)" --revision "$$source_head"'
    );
    expect(apiContractRecipe).toContain(
      'API_CONTRACT_SOURCE_DIR="$(CURDIR)/$$candidate_contract"'
    );
    expect(apiContractRecipe).toContain(
      'API_CONTRACT_GENERATED_DIR="$(CURDIR)/$$candidate_generated"'
    );
    const generation = "run --rm --no-deps api-contract-generate";
    expect(apiContractRecipe).toContain(generation);
    expect(apiContractRecipe).toContain("./node_modules/.bin/tsc --noEmit");
    const publication =
      '$(API_CONTRACT_ARTIFACT_PUBLISHER) "$$candidate_dir" "$(CURDIR)"';
    expect(apiContractRecipe.indexOf(generation)).toBeLessThan(
      apiContractRecipe.indexOf("./node_modules/.bin/tsc --noEmit")
    );
    expect(apiContractRecipe.indexOf("./node_modules/.bin/tsc --noEmit")).toBeLessThan(
      apiContractRecipe.indexOf(publication)
    );
    expect(apiContractRecipe).toContain(publication);
    expect(apiContractRecipe).toContain(
      "chmod 0644 \"$$public_snapshot_tmp\" \"$$credential_snapshot_tmp\""
    );
  });

  it("keeps npm dependency Node staging services from pulling at compose runtime", () => {
    const nodeImageReference =
      "image: ${DOCKER_BASE_IMAGE_NODE:?missing_DOCKER_BASE_IMAGE_NODE}";
    const nodeStagingServices = [
      {
        composeFile: "docker/compose/npm-deps.build-from-package-lock.yml",
        serviceName: "npm-deps-stage-node-modules"
      },
      {
        composeFile: "docker/compose/npm-deps.update-package-lock.yml",
        serviceName: "npm-deps-update-package-lock"
      }
    ];

    for (const { composeFile, serviceName } of nodeStagingServices) {
      const service = composeServiceBlock(readRepoFile(composeFile), serviceName);
      expect(service, `${composeFile} ${serviceName}`).toContain(
        nodeImageReference
      );
      expect(service, `${composeFile} ${serviceName}`).toContain(
        "pull_policy: never"
      );
    }
  });

  it("passes Make-owned base image refs into Compose builds", () => {
    const buildArgsByComposeService = [
      {
        composeFile: "docker/compose/npm-deps.shared-egress.yml",
        serviceName: "npm-deps-egress-proxy",
        args: [
          {
            composeArgName: "PYTHON_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_PYTHON_PROXY"
          }
        ]
      },
      {
        composeFile: "docker/compose/npm-deps.build-from-package-lock.yml",
        serviceName: "npm-deps",
        args: [
          {
            composeArgName: "NODE_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NODE"
          }
        ]
      },
      {
        composeFile: "docker/compose/web.build-from-source.yml",
        serviceName: "web",
        args: [
          {
            composeArgName: "NODE_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NODE"
          },
          {
            composeArgName: "NGINX_IMAGE",
            makeVariableName: "DOCKER_BASE_IMAGE_NGINX"
          }
        ]
      }
    ];

    for (const { composeFile, serviceName, args } of buildArgsByComposeService) {
      const service = composeServiceBlock(readRepoFile(composeFile), serviceName);
      const build = yamlBlock(service, "build");
      expect(
        build,
        `${composeFile} ${serviceName} must have a build block`
      ).not.toBe("");
      for (const { composeArgName, makeVariableName } of args) {
        expect(
          build,
          `${composeFile} ${serviceName} must pass ${composeArgName}`
        ).toContain(
          `${composeArgName}: \${${makeVariableName}:?missing_${makeVariableName}}`
        );
      }
    }
  });
});
