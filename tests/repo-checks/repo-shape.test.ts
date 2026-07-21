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
    const match = line.match(/^([A-Z0-9_]+)\s*(?::=|=)\s*(\S.*?)\s*$/);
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
      "NMR_API_ORIGIN",
      "NMR_DOCKER_CONTEXT",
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
      "api-contract.update-from-api-repo.yml",
      "dev-local.up.yml",
      "dev.base.yml",
      "dev.solo.up.yml",
      "dev.up.yml",
      "npm-deps.build-from-package-lock.yml",
      "npm-deps.shared-egress.yml",
      "npm-deps.update-package-lock.yml",
      "shared-edge.yml",
      "tests.repo-checks.yml",
      "tests.unit.yml",
      "web.build-from-source.yml",
      "web.up.yml"
    ]);
    expect(listDir("docker/containers")).toEqual([
      "https-egress-proxy",
      "npm-deps",
      "shared",
      "web"
    ]);
    expect(listDir("docker/containers/https-egress-proxy")).toEqual([
      ".dockerignore",
      "Dockerfile",
      "https_egress_proxy.py"
    ]);
    expect(readRepoFile("docker/containers/https-egress-proxy/.dockerignore"))
      .toContain("__pycache__/\n*.py[cod]\n");
    expect(listDir("docker/operations")).toEqual([
      "integration_state.py",
      "npm-deps-build-fingerprint.sh",
      "npm-deps-build-inputs.txt",
      "prune-unused-admitted-web-images.sh",
      "prune-unused-npm-deps-images.sh",
      "publish-admitted-web-image.sh",
      "publish-npm-deps-image.sh",
      "remove-unused-admitted-web-image.sh",
      "supervise-compose-service.py",
      "update-api-contract.mjs",
      "with-local-docker-lock.py"
    ]);
  });

  it("keeps the test taxonomy materialized only by real tests", () => {
    expect(listDir("tests")).toEqual(["integration", "repo-checks", "unit"]);
    expect(listDir("tests/unit")).toContain("normative");
    expectMissing("tests/helpers");
    expectMissing("tests/e2e");

    const allowedTestDirectories = [
      "tests/integration",
      "tests/repo-checks",
      "tests/unit",
      "tests/unit/adversarial",
      "tests/unit/helpers",
      "tests/unit/known_risks",
      "tests/unit/normative"
    ];

    for (const relativePath of walk("tests")) {
      if (statSync(repoPath(relativePath)).isDirectory()) {
        expect(
          allowedTestDirectories,
          `${relativePath} must be an allowed materialized test directory`
        ).toContain(relativePath);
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

  it("rejects unconditional console logging in app source", () => {
    const allowedConsoleLogCallers = ["app/src/diagnostics/verbose-log.ts"];

    for (const relativePath of sourceFiles()) {
      const source = readRepoFile(relativePath);
      if (allowedConsoleLogCallers.includes(relativePath)) {
        expect(source, `${relativePath} must keep console.log behind verbose mode`).toMatch(
          /if \(!event\.enabled\)/
        );
        expect(
          source.match(/\bconsole\.log\s*\(/g) ?? [],
          `${relativePath} must keep exactly one reviewed console.log call`
        ).toHaveLength(1);
        continue;
      }
      expect(
        source,
        `${relativePath} must use diagnostics/verbose-log instead of console.log`
      ).not.toMatch(/\bconsole\.log\s*\(/);
    }
  });

  it("keeps direct Web Storage access at the reviewed diagnostics boundary", () => {
    const storageOwners = sourceFiles().filter((relativePath) =>
      /\b(?:localStorage|sessionStorage)\b/.test(readRepoFile(relativePath))
    );

    expect(storageOwners).toEqual([
      "app/src/diagnostics/verbose-preference-storage.ts"
    ]);
  });

  it("keeps direct IndexedDB access at the remembered-credential boundary", () => {
    const storageOwners = sourceFiles().filter((relativePath) =>
      /\bindexedDB\b/.test(readRepoFile(relativePath))
    );

    expect(storageOwners).toEqual([
      "app/src/auth/remembered-signing-credential.ts"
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
      "config",
      "diagnostics",
      "features",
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
        expect(["App.tsx", "bootstrap.tsx", "main.tsx", "vite-env.d.ts"]).toContain(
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
    ).toEqual(["app/src/api/public-contract-source.ts"]);
    expect(
      walk("tests/unit")
        .filter((relativePath) => relativePath.endsWith(".ts"))
        .filter((relativePath) =>
          readRepoFile(relativePath).includes("nmr_api_public.v1.json")
        )
    ).toEqual([]);
    expect(observedApiAuthEdges).toEqual(admittedApiAuthEdges);
  });

  it("publishes Make commands without fixing their explanatory prose", () => {
    const makefile = readRepoFile("Makefile");
    const documentedTargets = [
      "help",
      "docker/base-images/pull",
      "npm-deps/update-package-lock",
      "npm-deps/image/build-from-package-lock",
      "npm-deps/images/prune",
      "api-contract/update-from-api-repo",
      "api-contract/check-from-api-repo",
      "tests",
      "tests/unit",
      "tests/repo-checks",
      "tests/integration-runtime",
      "runtime/compose/check",
      "dev/solo/up",
      "dev/solo/down",
      "dev/up",
      "dev/down",
      "web/image/build-from-source",
      "web/deployment-images/prune",
      "web/test/runtime",
      "web/up",
      "web/down"
    ];
    const phonyTargets = makePhonyTargets(makefile);
    for (const target of documentedTargets) {
      expect(makefile, `missing Make target: ${target}`).toMatch(
        new RegExp(`^${target.replaceAll("/", "\\/")}:`, "m")
      );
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

  it("keeps Make operator entrypoints Docker-backed", () => {
    const makefile = readRepoFile("Makefile");
    const fingerprintCommand = "docker/operations/npm-deps-build-fingerprint.sh";
    const npmDepsPublisher = "docker/operations/publish-npm-deps-image.sh";
    const explicitBuildEntry = makeRecipeLinesForTarget(
      makefile,
      "npm-deps/image/build-from-package-lock"
    );
    const lockfileUpdateEntry = makeRecipeLinesForTarget(
      makefile,
      "npm-deps/update-package-lock"
    );
    const ensureEntry = makeRecipeLinesForTarget(
      makefile,
      "npm-deps/image/ensure-built-from-package-lock"
    );
    const explicitBuildRecipe = makeRecipeLinesForTarget(
      makefile,
      "_npm-deps/image/build-from-package-lock"
    );
    const lockfileUpdateRecipe = makeRecipeLinesForTarget(
      makefile,
      "__npm-deps/update-package-lock"
    );
    const ensureRecipe = makeRecipeLinesForTarget(
      makefile,
      "_npm-deps/image/ensure-built-from-package-lock"
    );
    // Keep root Make constants explicit. Command-line overrides stay possible,
    // but ambient environment values should not silently become repo defaults.
    expect(makefile).not.toMatch(/^\w[\w./-]*\s*\?=/m);
    expect(makefile).toContain("validate-runtime-origin.sh");
    const edgeNetworkGuard = makeRecipeLinesForTarget(
      makefile,
      "guard-nmr-gui-edge-network-present"
    ).join("\n");
    expect(edgeNetworkGuard).toContain(
      'docker network inspect -- "$${NMR_GUI_EDGE_NETWORK}"'
    );
    expect(edgeNetworkGuard).not.toMatch(/docker network create/);
    expect(makefile).toContain("npm-deps/image/ensure-built-from-package-lock");
    expect(makePrerequisiteWordsForTarget(makefile, "tests")).toEqual([
      "tests/unit",
      "tests/repo-checks"
    ]);
    for (const target of ["tests/unit", "tests/repo-checks", "_web/image/build-from-source"]) {
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        "RUN_WITH_NPM_DEPS_IMAGE_LOCK"
      );
    }
    expect(
      makePrerequisiteWordsForTarget(makefile, "api-contract/update-from-api-repo")
    ).toEqual([
      "guard-non-root-host-writes",
      "guard-docker-base-images/node-present",
      "guard-api-contract-update-worktree"
    ]);
    const soloStart = makeRecipeLinesForTarget(makefile, "_dev/solo/start").join("\n");
    expect(soloStart.indexOf("guard-project-ownership/dev-solo")).toBeLessThan(
      soloStart.indexOf("ENSURE_NPM_DEPS_IMAGE")
    );
    expect(makeRecipeLinesForTarget(makefile, "_dev/solo/down-final").join("\n")).toContain(
      "$(call DOWN_OWNED_PROJECT,,dev-solo,$(DEV_SOLO_COMPOSE_PROJECT),$(DEV_SOLO_COMPOSE))"
    );
    expect(makePrerequisiteWordsForTarget(makefile, "_web/test/runtime")).toEqual([
      "guard-docker-base-images/npm-deps-present",
      "_web/image/build-from-source"
    ]);
    const publicWebBuild = makeRecipeLinesForTarget(
      makefile,
      "web/image/build-from-source"
    ).join("\n");
    const sharedWebBuild = makeRecipeLinesForTarget(
      makefile,
      "__web/image/build-from-source"
    ).join("\n");
    const admittedWebBuild = makeRecipeLinesForTarget(
      makefile,
      "__integration/web/image/build-from-source"
    ).join("\n");
    const integrationWebUp = makeRecipeLinesForTarget(
      makefile,
      "_integration/web/up"
    ).join("\n");
    for (const target of ["integration/web/check", "integration/web/status"]) {
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        'WEB_IMAGE="$(WEB_INTEGRATION_IMAGE)"'
      );
    }
    const integrationDevUp = makeRecipeLinesForTarget(
      makefile,
      "_integration/dev/up"
    ).join("\n");
    const integrationDevLocalUp = makeRecipeLinesForTarget(
      makefile,
      "_integration/dev-local/up"
    ).join("\n");
    const integrationViteUp = makeDefineBody(
      makefile,
      "CONVERGE_INTEGRATION_VITE"
    );
    const integrationAdmission = makeDefineBody(
      makefile,
      "CHECK_INTEGRATION_ADMISSION"
    );
    expect(integrationAdmission).not.toContain("api-contract/check-from-api-repo");
    expect(makeVariableWords(makefile, "INTEGRATION_CHECK_TARGETS")).toEqual([
      "_integration/dev-local/check",
      "_integration/dev/check",
      "_integration/web/check"
    ]);
    expect(makefile).toMatch(
      /^\$\(INTEGRATION_CHECK_TARGETS\): api-contract\/check-from-api-repo$/m
    );
    expect(
      makePrerequisiteWordsForTarget(makefile, "$(INTEGRATION_CHECK_TARGETS)")
    ).toEqual(["api-contract/check-from-api-repo"]);
    for (const target of [
      "_integration/dev-local/check",
      "_integration/dev/check",
      "_integration/web/check"
    ]) {
      expect(
        makeRecipeLinesForTarget(makefile, target).join("\n").match(
          /\$\(call CHECK_INTEGRATION_ADMISSION,/g
        )
      ).toHaveLength(1);
    }
    const ownershipGuards = new Map([
      ["dev-local", "$(DEV_LOCAL_COMPOSE_PROJECT)"],
      ["dev", "$(DEV_COMPOSE_PROJECT)"],
      ["dev-solo", "$(DEV_SOLO_COMPOSE_PROJECT)"],
      ["web", "$(WEB_COMPOSE_PROJECT)"]
    ]);
    for (const [lane, project] of ownershipGuards) {
      const target = `guard-project-ownership/${lane}`;
      expect(makefile).toContain(`${target}: OWNED_COMPOSE_PROJECT = ${project}`);
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        "$(call ASSERT_PROJECT_OWNERSHIP,$(OWNED_COMPOSE_PROJECT))"
      );
    }
    for (const topology of ["dev-local", "dev", "web"]) {
      const target = `guard-integration-topology/${topology}`;
      expect(makefile).toContain(
        `${target}: REQUIRED_INTEGRATION_TOPOLOGY = ${topology}`
      );
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        '"$${NMR_TOPOLOGY:-}" != "$(REQUIRED_INTEGRATION_TOPOLOGY)"'
      );
    }
    expect(makefile).toContain(
      "override WEB_UNADMITTED_REVISION := unadmitted"
    );
    expect(makefile.match(/\bbuild web\b/g)).toHaveLength(1);
    expect(sharedWebBuild).toContain(
      "$(call BUILD_WEB_IMAGE,$(CURDIR),$(WEB_IMAGE),$(WEB_UNADMITTED_REVISION),$(WEB_IMAGE),$(NPM_DEPS_IMAGE))"
    );
    for (const target of ["web/image/build-from-source", "web/test/runtime", "_web/run"]) {
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        "$(call RUN_WITH_WEB_IMAGE_LOCK,"
      );
    }
    const integrationRuntimeLocks = new Map([
      [
        "integration/dev-local/up",
        "dev-local-runtime,_integration/dev-local/up-with-npm-lock"
      ],
      [
        "integration/dev/up",
        "dev-runtime,_integration/dev/up-with-npm-lock"
      ],
      [
        "integration/web/up",
        "web-runtime,_integration/web/up-with-image-lock"
      ],
      [
        "_integration/dev-local/down-with-runtime-lock",
        "dev-local-runtime,_integration/dev-local/down"
      ],
      [
        "_integration/dev/down-with-runtime-lock",
        "dev-runtime,_integration/dev/down"
      ],
      [
        "_integration/web/down-with-runtime-lock",
        "web-runtime,_integration/web/down-with-image-lock"
      ]
    ]);
    for (const [target, invocation] of integrationRuntimeLocks) {
      expect(makeRecipeLinesForTarget(makefile, target).join("\n")).toContain(
        `$(call RUN_WITH_BOUNDED_INTEGRATION_RUNTIME_LOCK,${invocation})`
      );
    }
    for (const topology of ["dev-local", "dev", "web"]) {
      expect(
        makeRecipeLinesForTarget(makefile, `integration/${topology}/down`).join("\n")
      ).toContain(`_integration/${topology}/down-with-runtime-lock`);
    }
    expect(
      makeRecipeLinesForTarget(makefile, "_integration/web/up-with-image-lock").join("\n")
    ).toContain("$(call RUN_WITH_BOUNDED_WEB_IMAGE_LOCK,_integration/web/up)");
    for (const topology of ["dev-local", "dev"]) {
      expect(
        makeRecipeLinesForTarget(
          makefile,
          `_integration/${topology}/up-with-npm-lock`
        ).join("\n")
      ).toContain(
        `$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,_integration/${topology}/up)`
      );
    }
    expect(
      makeRecipeLinesForTarget(makefile, "_integration/web/down-with-image-lock").join("\n")
    ).toContain("$(call RUN_WITH_BOUNDED_WEB_IMAGE_LOCK,_integration/web/down)");
    expect(publicWebBuild).not.toContain("BUILD_WEB_IMAGE");
    expect(integrationWebUp).toContain("WEB_ADMITTED_IMAGE_PREFIX");
    expect(integrationWebUp).toContain('WEB_IMAGE="$$admitted_image"');
    expect(integrationWebUp).toContain(
      'docker image ls --no-trunc --quiet "$$admitted_image"'
    );
    expect(integrationWebUp).not.toContain("$(FINAL_IMAGE_ENV) $(WEB_COMPOSE) up");
    expect(admittedWebBuild).toContain(
      "$(call BUILD_WEB_IMAGE,$$snapshot_root,$$candidate_image,$$admitted_revision,$$admitted_image,$(NPM_DEPS_IMAGE))"
    );
    expect(admittedWebBuild).toContain(
      'git archive --format=tar --output="$$work_dir/source.tar"'
    );
    expect(admittedWebBuild).toContain(
      'candidate_image="$(WEB_CANDIDATE_IMAGE_PREFIX)$${work_dir##*.}"'
    );
    expect(admittedWebBuild).toContain(
      "docker/operations/publish-admitted-web-image.sh"
    );
    expect(admittedWebBuild.indexOf("git archive")).toBeLessThan(
      admittedWebBuild.indexOf("$(call BUILD_WEB_IMAGE,")
    );
    expect(admittedWebBuild.indexOf("$(call BUILD_WEB_IMAGE,")).toBeLessThan(
      admittedWebBuild.indexOf("docker/operations/publish-admitted-web-image.sh")
    );
    expect(admittedWebBuild).not.toContain('docker image tag "$$candidate_id"');
    expect(admittedWebBuild).not.toContain(
      "$(call BUILD_WEB_IMAGE,$(CURDIR)"
    );
    expect(integrationWebUp).not.toContain(
      "git status --porcelain --untracked-files=all"
    );
    expect(integrationDevLocalUp).toContain(
      "$(call CONVERGE_INTEGRATION_VITE,dev-local,$(DEV_LOCAL_COMPOSE))"
    );
    expect(integrationDevUp).toContain(
      "$(call CONVERGE_INTEGRATION_VITE,dev,$(DEV_COMPOSE),$(DEV_STOP_REQUEST_DIR))"
    );
    expect(integrationViteUp).toContain("$(ENSURE_NPM_DEPS_IMAGE)");
    for (const recipe of [integrationViteUp, integrationWebUp]) {
      expect(recipe).toContain("guard-nmr-gui-edge-network-present");
      expect(recipe).not.toContain("docker network inspect");
    }
    const integrationStatus = makeDefineBody(
      makefile,
      "CHECK_INTEGRATION_STATUS"
    );
    expect(integrationStatus).not.toContain("docker image inspect");
    expect(integrationStatus).toContain("WRITE_PROJECT_RESOURCE_INSPECTIONS");
    expect(integrationStatus).not.toContain("READ_PROJECT_CONTAINER_IDS");
    for (const resource of ["containers", "networks", "volumes"]) {
      expect(integrationStatus).toContain(`--${resource}`);
    }
    expect(integrationStatus).toContain('--topology "$(5)"');
    expect(integrationStatus).toContain('--receipt-label "$(6)"');
    expect(integrationStatus).toContain('--receipt-value "$(7)"');
    expect(makefile).toMatch(
      /CHECK_INTEGRATION_STATUS,[^\n]*\$\(NPM_DEPS_BUILD_FINGERPRINT_LABEL\),\$\(NPM_DEPS_BUILD_FINGERPRINT\)/
    );
    expect(makefile).toMatch(
      /CHECK_INTEGRATION_STATUS,[^\n]*\$\(WEB_ADMITTED_REVISION_LABEL\),\$\$\(git rev-parse --verify HEAD\)/
    );
    expect(makefile.match(/\$\(call BUILD_WEB_IMAGE,/g)).toHaveLength(2);
    const webBuildImplementation = makeDefineBody(makefile, "BUILD_WEB_IMAGE");
    expect(webBuildImplementation).toContain('WEB_BUILD_CONTEXT="$(1)"');
    expect(webBuildImplementation).toContain(
      '-f "$(1)/docker/compose/web.build-from-source.yml" build web'
    );
    const integrationTargets = Array.from(
      makefile.matchAll(/^(integration\/[^:\s]+):/gm),
      (match) => match[1]
    ).sort();
    expect(integrationTargets).toEqual([
      "integration/dev-local/check",
      "integration/dev-local/down",
      "integration/dev-local/status",
      "integration/dev-local/up",
      "integration/dev/check",
      "integration/dev/down",
      "integration/dev/status",
      "integration/dev/up",
      "integration/web/check",
      "integration/web/down",
      "integration/web/status",
      "integration/web/up"
    ]);
    expect(makeSimpleVariables(makefile).get("DEV_COMPOSE_PROJECT")).toBe(
      "nmr-gui-dev"
    );
    expect(makeSimpleVariables(makefile).get("DEV_LOCAL_COMPOSE_PROJECT")).toBe(
      "nmr-gui-dev-local"
    );
    expect(makeSimpleVariables(makefile).get("DEV_SOLO_COMPOSE_PROJECT")).toBe(
      "nmr-gui-dev-solo"
    );
    expect(makeSimpleVariables(makefile).get("WEB_COMPOSE_PROJECT")).toBe(
      "nmr-gui-web"
    );
    expect(makefile).toContain("config --format json");
    expect(makefile).toContain(
      "python3 tests/repo-checks/assert-runtime-compose-shape.py"
    );
    expect(makefile).toContain("env -u NMR_GUI_EDGE_NETWORK");
    expect(makefile).toContain("env -u NMR_API_ORIGIN");
    expect(makefile).toContain("git check-ignore -q --");
    expect(makeRecipeLinesForTarget(makefile, "docker/base-images/pull").join("\n")).toContain(
      "docker pull \"$$image\""
    );
    expect(makefile).toMatch(
      /^guard-docker-base-images\/npm-deps-present: DOCKER_BASE_IMAGES_REQUIRED = \$\(DOCKER_BASE_IMAGES_NPM_DEPS\)$/m
    );
    expect(makefile).toMatch(
      /^guard-docker-base-images\/web-present: DOCKER_BASE_IMAGES_REQUIRED = \$\(DOCKER_BASE_IMAGES_WEB\)$/m
    );
    expect(makeVariableWords(makefile, "DOCKER_BASE_IMAGES_NPM_DEPS")).toEqual([
      "$(DOCKER_BASE_IMAGE_NODE)",
      "$(DOCKER_BASE_IMAGE_PYTHON_PROXY)"
    ]);
    expect(makeVariableWords(makefile, "DOCKER_BASE_IMAGES_WEB")).toEqual([
      "$(DOCKER_BASE_IMAGE_NODE)",
      "$(DOCKER_BASE_IMAGE_NGINX)"
    ]);
    expect(makefile).toContain(
      "override NPM_DEPS_IMAGE := $(NPM_DEPS_IMAGE_PREFIX)$(NPM_DEPS_BUILD_FINGERPRINT)"
    );
    expect(makefile).toContain(
      "override NPM_DEPS_IMAGE_PREFIX := nmr-gui/npm-deps:inputs-"
    );
    expect(statSync(repoPath(fingerprintCommand)).mode & 0o111).not.toBe(0);
    expect(statSync(repoPath(npmDepsPublisher)).mode & 0o111).not.toBe(0);
    expect(makefile).toContain(
      `override NPM_DEPS_BUILD_FINGERPRINTER := ${fingerprintCommand}`
    );
    expect(makefile).toContain(
      `override NPM_DEPS_IMAGE_PUBLISHER := ${npmDepsPublisher}`
    );
    expect(makefile).toContain(
      "override NPM_DEPS_BUILD_FINGERPRINT := $(shell $(NPM_DEPS_BUILD_FINGERPRINTER) fingerprint . '$(DOCKER_BASE_IMAGE_NODE)')"
    );
    expect(makeSimpleVariables(makefile).get("WEB_IMAGE")).toBe(
      "nmr-gui/web:built-from-source"
    );
    expect(makefile).toContain(
      "WEB_INTEGRATION_PUBLICATION_ID := $(shell pwd -P | sha256sum | cut -d' ' -f1)"
    );
    expect(makeSimpleVariables(makefile).get("WEB_ADMITTED_IMAGE_PREFIX")).toBe(
      "$(WEB_ADMITTED_IMAGE_NAMESPACE)$(WEB_INTEGRATION_PUBLICATION_ID)-"
    );
    expect(makefile).toContain(
      "override WEB_PUBLICATION_LABEL := io.github.numpde.nmr-gui.web-publication"
    );
    for (const source of [
      readRepoFile("docker/compose/web.build-from-source.yml"),
      readRepoFile("docker/containers/web/Dockerfile")
    ]) {
      expect(source).toContain("WEB_PUBLICATION_LABEL");
      expect(source).toContain("WEB_PUBLICATION");
    }
    const admittedCleaner = readRepoFile(
      "docker/operations/remove-unused-admitted-web-image.sh"
    );
    expect(admittedCleaner).toContain("WEB_ADMITTED_IMAGE_PREFIX");
    expect(admittedCleaner).toContain("WEB_PUBLICATION_LABEL");
    expect(admittedCleaner).toContain('actual_publication" != "$image"');
    const admittedPruner = readRepoFile(
      "docker/operations/prune-unused-admitted-web-images.sh"
    );
    expect(admittedPruner).toContain('case "$reference" in');
    expect(admittedPruner).toContain('"$prefix"*');
    expect(admittedPruner).toContain('"$candidate_prefix"*');
    expect(admittedPruner).toContain("remove-unused-admitted-web-image.sh");
    expect(makeVariableWords(makefile, "FINAL_IMAGE_ENV")).toEqual([
      "NPM_DEPS_IMAGE=$(NPM_DEPS_IMAGE)",
      "WEB_IMAGE=$(WEB_IMAGE)"
    ]);
    expect(makefile).toContain(
      "DOCKER_BASE_IMAGES = $(sort $(DOCKER_BASE_IMAGES_NPM_DEPS) $(DOCKER_BASE_IMAGES_WEB))"
    );
    expect(makeSimpleVariables(makefile).get("LOCAL_DOCKER_LOCK")).toBe(
      "docker/operations/with-local-docker-lock.py"
    );
    const fingerprintSource = readRepoFile(fingerprintCommand);
    expect(fingerprintSource).toContain("docker/operations/npm-deps-build-inputs.txt");
    expect(fingerprintSource).toContain("fingerprint)");
    expect(fingerprintSource).toContain("capture)");
    expect(fingerprintSource).toContain("DOCKER_BASE_IMAGE_NODE");
    expect(makefile).toMatch(/^override NPM_DEPS_BUILD_FINGERPRINT\s*:=/m);
    expect(makefile).toContain(
      "override NPM_DEPS_BUILD_FINGERPRINT_LABEL := io.github.numpde.nmr-gui.npm-deps-build-fingerprint"
    );
    expect(readRepoFile(".gitignore")).toContain(".make/");
    expect(lockfileUpdateEntry.join("\n")).toContain(
      "$(LOCAL_DOCKER_LOCK) npm-deps-worktree --"
    );
    expect(
      makeRecipeLinesForTarget(makefile, "_npm-deps/update-package-lock").join("\n")
    ).toContain("$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,__npm-deps/update-package-lock)");
    for (const entry of [explicitBuildEntry, ensureEntry]) {
      expect(entry.join("\n")).toContain(
        "$(call RUN_WITH_NPM_DEPS_IMAGE_LOCK,"
      );
    }
    const lockfileUpdateText = lockfileUpdateRecipe.join("\n");
    expect(lockfileUpdateText).toContain(
      'publish_tmp="$$(mktemp app/.package-lock.json.XXXXXX)"'
    );
    expect(lockfileUpdateText).toContain(
      'install -m 0644 "$$output_dir/package-lock.json" "$$publish_tmp"'
    );
    expect(lockfileUpdateText).toContain(
      'mv "$$publish_tmp" app/package-lock.json'
    );
    expect(lockfileUpdateText).not.toContain(
      'cp "$$output_dir/package-lock.json" app/package-lock.json'
    );
    expect(explicitBuildRecipe.join("\n")).toContain(
      "$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)"
    );
    const npmDepsBuild = makeDefineBody(
      makefile,
      "NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE"
    );
    expect(npmDepsBuild).toContain('cp "$(NPM_DEPS_IMAGE_PUBLISHER)"');
    expect(npmDepsBuild).toContain('"$$snapshot_root/$(NPM_DEPS_IMAGE_PUBLISHER)"');
    expect(npmDepsBuild).not.toContain('docker image tag "$$candidate_id"');
    expect(ensureRecipe.join("\n")).toContain("$(ENSURE_NPM_DEPS_IMAGE)");
    const ensureText = makeDefineBody(makefile, "ENSURE_NPM_DEPS_IMAGE");
    expect(ensureText).toContain("docker image inspect");
    expect(ensureText).toContain("$(NPM_DEPS_BUILD_FINGERPRINT_LABEL)");
    expect(ensureText).toMatch(/if \[ .*label.*NPM_DEPS_BUILD_FINGERPRINT.*\]; then/);
    expect(ensureText).toContain(
      "$(MAKE) guard-docker-base-images/npm-deps-present guard-non-root-host-writes"
    );
    expect(ensureText).toContain("$(NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE)");
    expect(ensureText).not.toContain("$(MAKE) npm-deps/image/build-from-package-lock");

    const baseImageGuardRecipe = makeRecipeLinesForTarget(
      makefile,
      "guard-docker-base-images/node-present"
    ).join("\n");
    expect(baseImageGuardRecipe).toContain("docker image inspect \"$$image\"");
    expect(baseImageGuardRecipe).toContain("$(DOCKER_BASE_IMAGES_REQUIRED)");
    expect(
      makePrerequisiteWordsForTarget(makefile, "npm-deps/update-package-lock")
    ).toEqual([
      "guard-docker-base-images/npm-deps-present",
      "guard-non-root-host-writes"
    ]);
    expect(
      makePrerequisiteWordsForTarget(
        makefile,
        "npm-deps/image/build-from-package-lock"
      )
    ).toEqual([
      "guard-npm-deps-build-fingerprint-valid",
      "guard-docker-base-images/npm-deps-present",
      "guard-non-root-host-writes"
    ]);
    const recipeLines = [
      ...makeRecipeLinesForTarget(makefile, "tests/unit"),
      ...makeRecipeLinesForTarget(makefile, "tests/repo-checks")
    ];
    for (const line of recipeLines) {
      expect(line.trimStart()).not.toMatch(
        /^@?(npm|node|npx|yarn|pnpm|bun)\b/
      );
    }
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
      "        uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5"
    ]);
    for (const line of usesLines) {
      const actionRef = line.match(/@(.+)$/)?.[1] ?? "";
      expect(actionRef).toMatch(/^[a-f0-9]{40}$/);
    }

    const runLines = activeYamlLines(workflow).filter((line) =>
      /^\s*run:/.test(line)
    );
    expect(runLines).toEqual([
      "        run: make docker/base-images/pull",
      "        run: make tests",
      "        run: make web/test/runtime",
      "        run: make tests/integration-runtime"
    ]);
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
    expect(indexHtml).toContain(
      "Runtime config is generated by the container and must run before the app bundle."
    );
    expect(indexHtml.indexOf(runtimeConfigScript)).toBeGreaterThanOrEqual(0);
    expect(indexHtml.indexOf(appScript)).toBeGreaterThan(
      indexHtml.indexOf(runtimeConfigScript)
    );
  });

  it("keeps browser runtime assets local to the app bundle", () => {
    const allowedHttpLiterals = new Map([
      ["app/src/features/workspace/NmrWorkspace.tsx", ['startsWith("http://")']],
      [
        "app/src/auth/user-signing-import-contract.ts",
        ['"https://json-schema.org/draft/2020-12/schema"']
      ]
    ]);
    const runtimeAssetFiles = [
      "app/index.html",
      "app/src/styles/app.css",
      ...sourceFiles()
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
    const makefile = readRepoFile("Makefile");
    const repoChecksCompose = readRepoFile("docker/compose/tests.repo-checks.yml");
    const repoChecksService = composeServiceBlock(repoChecksCompose, "repo-checks");
    const mounts = composeBindMounts(repoChecksService);
    const topLevelEntries = reviewedTopLevelEntries();
    expect(makefile).toContain("guard-reviewed-top-level:");
    expect(makefile).toContain("must be reviewed before it is added at repo root.");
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

  it("keeps compose files inside the reviewed lane inventory", () => {
    const allowedWritableBindByCompose = new Map([
      [
        "docker/compose/npm-deps.update-package-lock.yml",
        "${NPM_DEPS_OUTPUT_DIR:?missing_NPM_DEPS_OUTPUT_DIR}:/out"
      ],
      [
        "docker/compose/npm-deps.build-from-package-lock.yml",
        "${NPM_DEPS_BUILD_CONTEXT:?missing_NPM_DEPS_BUILD_CONTEXT}:/out"
      ],
      [
        "docker/compose/api-contract.update-from-api-repo.yml",
        "${API_CONTRACT_OUTPUT_DIR:?missing_API_CONTRACT_OUTPUT_DIR}:/out"
      ]
    ]);
    expect(listDir("docker/compose")).toEqual([
      "api-contract.update-from-api-repo.yml",
      "dev-local.up.yml",
      "dev.base.yml",
      "dev.solo.up.yml",
      "dev.up.yml",
      "npm-deps.build-from-package-lock.yml",
      "npm-deps.shared-egress.yml",
      "npm-deps.update-package-lock.yml",
      "shared-edge.yml",
      "tests.repo-checks.yml",
      "tests.unit.yml",
      "web.build-from-source.yml",
      "web.up.yml"
    ]);

    for (const relativePath of walk("docker/compose")) {
      if (!relativePath.endsWith(".yml")) {
        continue;
      }
      const compose = readRepoFile(relativePath);
      if (relativePath === "docker/compose/shared-edge.yml") {
        expect(compose).toContain('name: "${NMR_GUI_EDGE_NETWORK}"');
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
          expect(
            yamlDirectScalarValue(service, "read_only"),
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

  it("keeps upstream base image refs digest-pinned in Make", () => {
    const makeVariables = makeSimpleVariables(readRepoFile("Makefile"));
    const baseImageVariableNames = [
      "DOCKER_BASE_IMAGE_NGINX",
      "DOCKER_BASE_IMAGE_NODE",
      "DOCKER_BASE_IMAGE_PYTHON_PROXY"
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
    const makeVariables = makeSimpleVariables(readRepoFile("Makefile"));
    const expectedArgsByDockerfile = new Map<string, BaseImageArgMapping[]>([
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
      expect(
        dockerfile,
        `${relativePath} must document the required FROM arg owner`
      ).toContain(
        "# Base image args are required; Make/Compose supplies digest-pinned refs."
      );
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
      "!api-contract/",
      "!api-contract/nmr_api_public.v1.json",
      "!api-contract/user_private_signing.v1.schema.json",
      "!app/",
      "!app/index.html",
      "!app/package.json",
      "!app/tsconfig.json",
      "!app/vite.config.ts",
      "!app/src/",
      "!app/src/**",
      "!tests/",
      "!tests/unit/",
      "!tests/unit/normative/",
      "!tests/unit/normative/api-contract-admission.test.ts",
      "!docker/",
      "!docker/containers/",
      "!docker/containers/shared/",
      "!docker/containers/shared/check-gui-health.sh",
      "!docker/containers/shared/validate-runtime-origin.sh",
      "!docker/containers/shared/write-runtime-config.sh",
      "!docker/containers/web/",
      "!docker/containers/web/Dockerfile",
      "!docker/containers/web/nginx.conf",
      "!docker/containers/web/runtime-config-entrypoint.sh"
    ]);
    expect(dockerignoreLines).not.toEqual(
      expect.arrayContaining([
        "!notes/**",
        "!tests/**",
        "!app/coverage/**",
        "!app/test-results/**",
        "!config/runtime/*.env"
      ])
    );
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
    const makefile = readRepoFile("Makefile");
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
    expect(sharedEgressCompose).toContain("npm_deps_egress: {}");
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
    expect(yamlBlock(finalNpmDepsService, "build")).toContain(
      "dockerfile: ${NPM_DEPS_DOCKERFILE:?missing_NPM_DEPS_DOCKERFILE}"
    );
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

    expect(makefile).toContain(
      'NPM_DEPS_DOCKERFILE="$$snapshot_root/docker/containers/npm-deps/Dockerfile"'
    );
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
    const lockfileUpdateCleanup = makeRecipeLinesForTarget(
      makefile,
      "__npm-deps/update-package-lock"
    ).join("\n");
    expect(lockfileUpdateCleanup).toMatch(
      /NPM_DEPS_UPDATE_COMPOSE\) down --remove-orphans[^\n]*\|\| cleanup_status="\$\$\?"/
    );
    expect(npmBuildRecipe).toMatch(
      /NPM_DEPS_SNAPSHOT_COMPOSE\) down --remove-orphans[^\n]*\|\| cleanup_status="\$\$\?"/
    );
    for (const cleanupOwner of [lockfileUpdateCleanup, npmBuildRecipe]) {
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
    const proxy = readRepoFile(
      "docker/containers/https-egress-proxy/https_egress_proxy.py"
    );
    const dockerfile = readRepoFile("docker/containers/https-egress-proxy/Dockerfile");

    expect(dockerfile).toContain("USER 65532:65532");
    expect(dockerfile).toContain(
      'ENTRYPOINT ["python3", "/usr/local/bin/https-egress-proxy"]'
    );
    expect(dockerfile).not.toMatch(/\b(?:apk|pip|npm|curl|wget)\b/);

    expect(proxy).toContain('ALLOWED_CONNECT_TARGET = ("registry.npmjs.org", 443)');
    expect(proxy).toContain('LISTEN_HOST = os.environ.get("HTTPS_EGRESS_PROXY_HOST", "127.0.0.1")');
    expect(proxy).not.toContain("HTTPS_EGRESS_PROXY_ALLOWED_HOSTS");
    expect(proxy).not.toMatch(/\brequests\b|\burllib\.request\b/);

    const repoChecksService = composeServiceBlock(
      readRepoFile("docker/compose/tests.repo-checks.yml"),
      "python-policy-tests"
    );
    expectReadOnlyComposeBind(
      repoChecksService,
      "../../docker/containers/https-egress-proxy",
      "/repo/docker/containers/https-egress-proxy"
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

    expect(edgeEnvExample).toContain("make dev/up");
    expect(edgeEnvExample).toContain("make web/up");
    expect(edgeEnvExample).not.toContain("make dev/solo/up");
    expect(devSoloEnvExample).toContain("make dev/solo/up");
    expect(devSoloEnvExample).not.toContain("make dev/up");
    expect(devSoloEnvExample).not.toContain("make web/up");

    for (const example of [edgeEnvExample, devSoloEnvExample]) {
      expect(example).toContain("Documentation only:");
      expect(example).toContain(
        "Compose and Make do not load this file automatically."
      );
      expect(example).toContain("NMR_API_ORIGIN=");
    }
    expect(edgeEnvExample).toContain("NMR_GUI_EDGE_NETWORK=");
    expect(edgeEnvExample).not.toContain("NMR_GUI_DEV_HOST_PORT=");
    expect(devSoloEnvExample).toContain("NMR_GUI_DEV_HOST_PORT=");
    expect(devSoloEnvExample).not.toContain("NMR_GUI_EDGE_NETWORK=");

    const executableSurface = ["Makefile", ...walk("docker/compose")];
    for (const relativePath of executableSurface) {
      expect(
        readRepoFile(relativePath),
        `${relativePath} must not load files from config/runtime`
      ).not.toContain("config/runtime/");
    }
  });

  it("keeps dev runtime config explicit and splits edge from solo exposure", () => {
    const devBaseCompose = readRepoFile("docker/compose/dev.base.yml");
    const devLocalCompose = readRepoFile("docker/compose/dev-local.up.yml");
    const devEdgeCompose = readRepoFile("docker/compose/dev.up.yml");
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
    expect(devLocalCompose).not.toContain("ports:");
    expect(devLocalCompose).toContain('NMR_GUI_TOPOLOGY: "dev-local"');
    expect(devLocalCompose).toContain("- nmr-gui-dev-local");
    expect(devEdgeCompose).not.toContain("ports:");
    expect(devEdgeCompose).toContain('NMR_API_ORIGIN_REQUIRE_HTTPS: "1"');
    expect(devEdgeCompose).toContain('NMR_GUI_TOPOLOGY: "dev"');
    expect(readRepoFile("app/vite.config.ts")).toContain(
      '"X-Nmr-Gui-Topology": guiTopology'
    );
    expect(devEdgeCompose).toContain("aliases:");
    expect(devEdgeCompose).toContain("- nmr-gui-dev");
    expect(devEdgeCompose).toContain("edge:");
    expect(sharedEdgeCompose).toContain("external: true");
    expect(sharedEdgeCompose).toContain('name: "${NMR_GUI_EDGE_NETWORK}"');
    expect(sharedEdgeCompose).not.toContain(":?");
    expect(devSoloCompose).toContain(
      '"127.0.0.1:${NMR_GUI_DEV_HOST_PORT:-5177}:5177"'
    );
    expect(devSoloCompose).toContain('NMR_API_ORIGIN_REQUIRE_HTTPS: "1"');
    expect(devSoloCompose).toContain("io.github.numpde.nmr-gui.runtime-working-dir");
    expect(devSoloCompose).toContain("NMR_GUI_RUNTIME_WORKING_DIR");
    expect(devSoloCompose).not.toContain("NMR_GUI_EDGE_NETWORK");
  });

  it("keeps web runtime config explicit and edge-routed", () => {
    const webCompose = readRepoFile("docker/compose/web.up.yml");
    expect(webCompose).toContain(
      'NMR_API_ORIGIN: "${NMR_API_ORIGIN:-}"'
    );
    expect(webCompose).not.toContain("ports:");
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
    expect(composeServiceBlock(webCompose, "web")).toContain("networks:");
    expect(composeServiceBlock(webCompose, "web")).toContain("edge:");
    expect(webCompose).toContain("aliases:");
    expect(webCompose).toContain("- nmr-gui-web");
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

  it("keeps web runtime headers and generated config cache posture explicit", () => {
    const nginxConfig = readRepoFile("docker/containers/web/nginx.conf");
    expect(nginxConfig).toContain("Content-Security-Policy");
    expect(nginxConfig).toContain(
      'set $nmr_gui_content_security_policy "default-src'
    );
    expect(
      nginxConfig.match(
        /add_header Content-Security-Policy "\$nmr_gui_content_security_policy" always;/g
      )?.length
    ).toBe(4);
    expect(
      nginxConfig.match(/add_header X-Nmr-Gui-Topology "web" always;/g)?.length
    ).toBe(4);
    expect(
      nginxConfig.match(/connect-src 'self' __NMR_API_ORIGIN__/g)?.length
    ).toBe(1);
    expect(nginxConfig).toContain("Referrer-Policy");
    expect(nginxConfig).toContain("X-Content-Type-Options");
    expect(nginxConfig).toContain("connect-src 'self' __NMR_API_ORIGIN__");
    expect(nginxConfig).not.toContain("connect-src 'self' http: https:");
    expect(nginxConfig).not.toContain("'unsafe-inline'");
    expect(nginxConfig).not.toContain("'unsafe-eval'");
    expect(nginxConfig).toContain("location = /runtime-config.js");
    expect(nginxConfig).toContain("Cache-Control \"no-store\"");
    expect(nginxConfig).toContain("max-age=31536000, immutable");

    const entrypoint = readRepoFile(
      "docker/containers/web/runtime-config-entrypoint.sh"
    );
    const makefile = readRepoFile("Makefile");
    const runtimeRecipe = makeRecipeLinesForTarget(
      makefile,
      "_web/test/runtime"
    ).join("\n");
    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    const sharedRuntimeWriter = readRepoFile(
      "docker/containers/shared/write-runtime-config.sh"
    );
    const sharedOriginValidator = readRepoFile(
      "docker/containers/shared/validate-runtime-origin.sh"
    );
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
    expect(entrypoint).not.toContain("/tmp/validated-api-origin");
    expect(entrypoint).toContain("/runtime/nginx.conf.template > /tmp/nginx.conf");
    expect(webDockerfile).toContain(
      'CMD ["nginx", "-c", "/tmp/nginx.conf", "-g", "daemon off;"]'
    );
    expect(entrypoint).not.toContain("set -- nginx");
    expect(makefile).toContain(
      "_web/test/runtime: guard-docker-base-images/npm-deps-present _web/image/build-from-source"
    );
    expect(makefile).toContain("NMR_API_ORIGIN=http://api.example.test:8080");
    expect(makefile).toContain("nginx -T -c /tmp/nginx.conf");
    expect(makefile).toContain(
      "connect-src '\\''self'\\'' https://api.example.test:8443"
    );
    expect(entrypoint).not.toContain("window.__NMR_GUI_RUNTIME_CONFIG__");
    expect(sharedRuntimeWriter).toContain("NMR_API_ORIGIN");
    expect(sharedRuntimeWriter).toContain("window.__NMR_GUI_RUNTIME_CONFIG__");
    expect(sharedRuntimeWriter).toContain("validate-runtime-origin.sh");
    expect(sharedOriginValidator).toContain('host="[::1]"');
    expect(sharedOriginValidator).toContain("NMR_API_ORIGIN_REQUIRE_HTTPS");
    expect(entrypoint).toContain("/tmp/runtime-config.js");
    expect(entrypoint).toContain("/tmp/nginx.conf");
    expect(entrypoint).toContain("export NMR_API_ORIGIN_REQUIRE_HTTPS=1");
    expect(entrypoint).not.toContain("/usr/share/nginx/html/runtime-config.js");
    expect(runtimeRecipe).toContain('--network "container:$$web_cid"');
    expect(runtimeRecipe).toContain("--network none");
    expect(runtimeRecipe).toContain("--init");
    expect(runtimeRecipe).toContain('--cidfile "$$cidfile"');
    expect(runtimeRecipe.indexOf("trap cleanup EXIT")).toBeLessThan(
      runtimeRecipe.indexOf("docker run --detach")
    );
    expect(runtimeRecipe).not.toMatch(/(?:^|\s)(?:-p|--publish)(?:\s|=)/m);
    expect(runtimeRecipe).toContain(
      "tests/repo-checks/live-web-smoke.py:/probe/live-web-smoke.py:ro"
    );
    expect(runtimeRecipe).toContain(
      "docker/containers/shared/write-runtime-config.sh:/probe/write-runtime-config.sh:ro"
    );
    const healthProbe = readRepoFile("docker/containers/shared/check-gui-health.sh");
    const liveSmoke = readRepoFile("tests/repo-checks/live-web-smoke.py");
    expect(healthProbe).toContain(
      '"$script_dir/write-runtime-config.sh" "$expected_path"'
    );
    expect(healthProbe).not.toContain("window.__NMR_GUI_RUNTIME_CONFIG__");
    expect(liveSmoke).toContain('["/probe/write-runtime-config.sh", rendered.name]');
    expect(liveSmoke).not.toContain("window.__NMR_GUI_RUNTIME_CONFIG__");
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
      "user_private_signing.v1.schema.json"
    ]);
    for (const relativePath of walk("app")) {
      expect(relativePath).not.toMatch(/nmr_api_public\.v1\.json$/);
      if (relativePath.endsWith(".json")) {
        const fileName = path.basename(relativePath);
        expect(fileName).not.toMatch(/(?:openapi|contract|schema)/i);
      }
    }
  });

  it("makes the contract snapshot available to TypeScript lanes without copying it under app", () => {
    const devCompose = readRepoFile("docker/compose/dev.base.yml");
    const unitCompose = readRepoFile("docker/compose/tests.unit.yml");
    const repoChecksCompose = readRepoFile("docker/compose/tests.repo-checks.yml");
    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");

    expectReadOnlyComposeBind(
      composeServiceBlock(devCompose, "dev"),
      "../../api-contract",
      "/api-contract"
    );
    expectReadOnlyComposeBind(
      composeServiceBlock(unitCompose, "unit-tests"),
      "../../api-contract",
      "/api-contract"
    );
    expectReadOnlyComposeBind(
      composeServiceBlock(repoChecksCompose, "repo-checks"),
      "../../api-contract",
      "/api-contract"
    );
    expect(webDockerfile).toContain("COPY api-contract /api-contract");
  });

  it("runs one application-graph contract admission before dev and web compilation", () => {
    const packageJson = JSON.parse(readRepoFile("app/package.json")) as {
      scripts: Record<string, string>;
    };
    const admissionCommand = "npm run check:api-contract-admission";
    const admissionTest =
      "tests/unit/normative/api-contract-admission.test.ts";
    expect(packageJson.scripts["check:api-contract-admission"]).toBe(
      `vitest run --config vite.config.ts ${admissionTest}`
    );
    for (const scriptName of ["dev", "build"] as const) {
      const commands = packageJson.scripts[scriptName]
        ?.split("&&")
        .map((command) => command.trim());
      expect(commands?.filter((command) => command === admissionCommand))
        .toHaveLength(1);
      expect(commands?.indexOf(admissionCommand)).toBeLessThan(
        commands?.findIndex((command) => /^vite(?:\s|$)/.test(command)) ?? -1
      );
    }

    const devCompose = readRepoFile("docker/compose/dev.base.yml");
    expectReadOnlyComposeBind(
      composeServiceBlock(devCompose, "dev"),
      `../../${admissionTest}`,
      `/app/${admissionTest}`
    );
    expect(devCompose).not.toContain("../../tests:/app/tests");

    const dockerignoreTestEntries = readRepoFile(".dockerignore")
      .split("\n")
      .filter((line) => line.startsWith("!tests"));
    expect(dockerignoreTestEntries).toEqual([
      "!tests/",
      "!tests/unit/",
      "!tests/unit/normative/",
      `!${admissionTest}`
    ]);

    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    const admissionCopy =
      `COPY ${admissionTest} ./tests/unit/normative/api-contract-admission.test.ts`;
    expect(webDockerfile).toContain(admissionCopy);
    expect(webDockerfile.indexOf(admissionCopy)).toBeLessThan(
      webDockerfile.indexOf("RUN npm run build")
    );
    expect(webDockerfile).not.toContain("COPY tests ./tests");
  });

  it("keeps container consumers on explicit identities and hardening", () => {
    const expected = [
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
      },
      {
        composeFile: "docker/compose/api-contract.update-from-api-repo.yml",
        serviceName: "api-contract-update",
        user: "${LOCAL_UID:?missing_LOCAL_UID}:${LOCAL_GID:?missing_LOCAL_GID}"
      }
    ] as const;
    for (const entry of expected) {
      const { composeFile, serviceName, user } = entry;
      const service = composeServiceBlock(readRepoFile(composeFile), serviceName);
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

  it("keeps local service-image consumers from pulling at compose runtime", () => {
    const composeFiles = [
      "docker/compose/dev.base.yml",
      "docker/compose/dev.up.yml",
      "docker/compose/dev.solo.up.yml",
      "docker/compose/api-contract.update-from-api-repo.yml",
      "docker/compose/tests.unit.yml",
      "docker/compose/tests.repo-checks.yml",
      "docker/compose/web.up.yml"
    ];

    for (const composeFile of composeFiles) {
      const compose = readRepoFile(composeFile);
      for (const serviceName of composeServiceNames(compose)) {
        const service = composeServiceBlock(compose, serviceName);
        if (
          service.includes("image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}") ||
          service.includes("image: ${WEB_IMAGE:?missing_WEB_IMAGE}")
        ) {
          expect(service, `${composeFile} ${serviceName}`).toContain(
            "pull_policy: never"
          );
        }
      }
    }
  });

  it("keeps repo-local final image tags owned by Make", () => {
    const makefile = readRepoFile("Makefile");
    const webDockerfile = readRepoFile("docker/containers/web/Dockerfile");
    const finalImageComposeRefs = new Map([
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
        "docker/compose/dev.base.yml",
        "image: ${NPM_DEPS_IMAGE:?missing_NPM_DEPS_IMAGE}"
      ],
      [
        "docker/compose/web.build-from-source.yml",
        "image: ${WEB_IMAGE:?missing_WEB_IMAGE}"
      ],
      [
        "docker/compose/web.up.yml",
        "image: ${WEB_IMAGE:?missing_WEB_IMAGE}"
      ]
    ]);

    expect(makefile).toContain(
      "override NPM_DEPS_IMAGE := $(NPM_DEPS_IMAGE_PREFIX)$(NPM_DEPS_BUILD_FINGERPRINT)"
    );
    expect(makeSimpleVariables(makefile).get("WEB_IMAGE")).toBe(
      "nmr-gui/web:built-from-source"
    );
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
    expect(
      readRepoFile("docker/compose/api-contract.update-from-api-repo.yml")
    ).toContain(
      "image: ${DOCKER_BASE_IMAGE_NODE:?missing_DOCKER_BASE_IMAGE_NODE}"
    );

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
    expect(
      makeRecipeLinesForTarget(makefile, "_api-contract/update-from-api-repo").join("\n")
    ).toContain(
      "DOCKER_BASE_IMAGE_NODE=$(DOCKER_BASE_IMAGE_NODE) \\\n\tAPI_CONTRACT_INPUT_DIR=\"$$input_dir\" \\\n\tAPI_CONTRACT_OUTPUT_DIR=\"$$output_dir\" \\\n\t\t$(API_CONTRACT_UPDATE_COMPOSE)"
    );
    const apiContractRecipe = makeRecipeLinesForTarget(
      makefile,
      "_api-contract/update-from-api-repo"
    ).join("\n");
    expect(apiContractRecipe.match(/\$\(COMPOSE_HOST_IDENTITY\)/g)).toHaveLength(1);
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
      "nmr_api/security/user_private_signing_schema/user_private_signing.v1.schema.json"
    );
    expect(makeSimpleVariables(makefile).get("GUI_SIGNING_CONTRACT_SNAPSHOT")).toBe(
      "api-contract/user_private_signing.v1.schema.json"
    );
    expect(apiContractCheckRecipe).toContain("git -C $(NMR_API_REPO) show");
    expect(apiContractCheckRecipe).toContain(
      "$$source_head:$(NMR_API_PUBLIC_CONTRACT_ARTIFACT)"
    );
    expect(apiContractCheckRecipe).toContain(
      "cmp -s - $(GUI_PUBLIC_CONTRACT_SNAPSHOT)"
    );
    expect(apiContractCheckRecipe).toContain(
      "$$source_head:$(NMR_API_SIGNING_CONTRACT_ARTIFACT)"
    );
    expect(apiContractCheckRecipe).toContain(
      "cmp -s - $(GUI_SIGNING_CONTRACT_SNAPSHOT)"
    );
    expect(apiContractCheckRecipe).not.toMatch(/\b(?:cp|mv|install|mkdir|docker)\b/);
    const apiContractUpdateRecipe = makeRecipeLinesForTarget(
      makefile,
      "_api-contract/update-from-api-repo"
    ).join("\n");
    expect(apiContractUpdateRecipe).toContain("snapshot_state() {");
    expect(apiContractUpdateRecipe).toContain('if [ -L "$$path" ]');
    expect(apiContractUpdateRecipe.match(/\$\$source_head:/g)).toHaveLength(2);
    expect(apiContractCheckRecipe.match(/\$\$source_head:/g)).toHaveLength(2);
    expect(apiContractUpdateRecipe).toContain("git -C $(NMR_API_REPO) show");
    expect(apiContractUpdateRecipe).toContain(
      "mv -T -- \"$$public_snapshot_tmp\" $(GUI_PUBLIC_CONTRACT_SNAPSHOT)"
    );
    expect(apiContractUpdateRecipe).toContain(
      "mv -T -- \"$$credential_snapshot_tmp\" $(GUI_SIGNING_CONTRACT_SNAPSHOT)"
    );
    expect(apiContractUpdateRecipe).toContain(
      "chmod 0644 \"$$public_snapshot_tmp\" \"$$credential_snapshot_tmp\""
    );
    const apiContractUpdateCompose = readRepoFile(
      "docker/compose/api-contract.update-from-api-repo.yml"
    );
    const apiContractUpdateService = composeServiceBlock(
      apiContractUpdateCompose,
      "api-contract-update"
    );
    expect(yamlListItems(apiContractUpdateService, "command")).toEqual([
      "node",
      "/runtime/update-api-contract.mjs",
      "/input",
      "/out"
    ]);
    expect(apiContractUpdateCompose).not.toContain("node -e");
    expect(composeBindMounts(apiContractUpdateService)).toEqual([
      {
        source: "../operations/update-api-contract.mjs",
        target: "/runtime/update-api-contract.mjs",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "${API_CONTRACT_INPUT_DIR:?missing_API_CONTRACT_INPUT_DIR}",
        target: "/input",
        readOnly: true,
        createHostPath: "false"
      },
      {
        source: "${API_CONTRACT_OUTPUT_DIR:?missing_API_CONTRACT_OUTPUT_DIR}",
        target: "/out",
        readOnly: false,
        createHostPath: "false"
      }
    ]);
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
