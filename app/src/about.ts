import { readRuntimeConfig } from "./config/runtime-config";
import { initTheme } from "./ui/theme";
import { APPLICATION_LABELS } from "./ui/application-presentation";

declare const __NMR_GUI_BUILT_AT__: string | null;

initTheme();
const { sourceCommit } = readRuntimeConfig();
const information = document.getElementById("build-information");
if (information === null) throw new Error("Cannot show About build information: the page is missing #build-information.");

if (sourceCommit === null) {
  information.textContent = __NMR_GUI_BUILT_AT__ === null ? APPLICATION_LABELS.developmentBuild : "Unversioned build";
} else {
  const commit = document.createElement("code");
  commit.textContent = sourceCommit.slice(0, 7);
  commit.title = sourceCommit;
  information.replaceChildren("Build ", commit);
}

if (__NMR_GUI_BUILT_AT__ !== null) {
  const date = document.createElement("time");
  date.dateTime = __NMR_GUI_BUILT_AT__;
  date.textContent = __NMR_GUI_BUILT_AT__.slice(0, 10);
  date.title = `Built ${__NMR_GUI_BUILT_AT__} (UTC)`;
  information.append(" · ", date);
}

information.hidden = false;
