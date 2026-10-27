import { relative } from "node:path";
import { JSDOM } from "jsdom";
import { inspectApplicationMessages } from "./user-message-policy.ts";

const root = process.cwd();
const report = inspectApplicationMessages(root, "/repo/app", (content) => new JSDOM(content).window.document);
const counts = {};
for (const { rule } of report.findings) counts[rule] = (counts[rule] ?? 0) + 1;
process.stdout.write(JSON.stringify({
  summary: { messages: report.inventory.length, findings: report.findings.length, byRule: counts },
  findings: report.findings.map((finding) => ({ ...finding, file: relative(root, finding.file),
    detail: finding.detail.replaceAll(`${root}/`, "") })),
  inventory: report.inventory.map((message) => ({ ...message, file: relative(root, message.file),
    consumers: message.consumers.map((file) => relative(root, file)) }))
}, null, 2) + "\n");
