// Connect to the shared Chromium tab and keep the page's click map populated.
const endpoint = process.argv[2] ?? "http://127.0.0.1:7777";
const pages = await (await fetch(new URL("/json/list", endpoint))).json();
const matches = pages.filter(page => page.type === "page" && new URL(page.url).hostname === "nmr.localhost");
if (matches.length !== 1) throw new Error(`Expected one Workspace tab at nmr.localhost; found ${matches.length}`);

const socket = new WebSocket(matches[0].webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
let sequence = 0;
const pending = new Map();
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
let running = false;
let again = false;
let stopping = false;
async function refresh() {
  if (stopping) return;
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      const snapshot = await call("DOMSnapshot.captureSnapshot", { computedStyles: [] });
      const doc = snapshot.documents[0];
      const nodes = doc.nodes.isClickable?.index ?? [];
      const resolved = await Promise.all(nodes.map(index =>
        call("DOM.resolveNode", { backendNodeId: doc.nodes.backendNodeId[index], objectGroup: "click-map" })
          .catch(() => null)
      ));
      const map = await call("Runtime.evaluate", { expression: "window.cdpClickMap", objectGroup: "click-map" });
      if (!map.result.objectId) {
        await call("Runtime.releaseObjectGroup", { objectGroup: "click-map" });
        return;
      }
      const result = await call("Runtime.callFunctionOn", {
        objectId: map.result.objectId,
        functionDeclaration: "function(...nodes) { this.setCandidates(nodes); }",
        arguments: resolved.map(node => node?.object?.objectId ? { objectId: node.object.objectId } : { value: null })
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      await call("Runtime.releaseObjectGroup", { objectGroup: "click-map" });
    } while (again && !stopping);
  } catch (error) {
    console.error("Unable to refresh click map:", error.message);
  } finally {
    running = false;
  }
}
socket.addEventListener("message", event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  } else if (message.method === "Runtime.bindingCalled" && message.params.name === "__nmrClickMapRefresh") {
    void refresh();
  } else if (message.method === "Page.loadEventFired" && !stopping) {
    void install().catch(error => console.error("Unable to reconnect click map:", error.message));
  }
});
socket.addEventListener("close", () => {
  for (const request of pending.values()) request.reject(new Error("Chromium debugging connection closed"));
  pending.clear();
});
await call("Runtime.enable");
await call("Page.enable");
await call("Runtime.addBinding", { name: "__nmrClickMapRefresh" });
async function install() {
  const installed = await call("Runtime.evaluate", {
    expression: `location.hostname === 'nmr.localhost' ? import('/src/debug/click-map.js?run=${Date.now()}').then(m => m.installClickMapBridge(() => window.__nmrClickMapRefresh('refresh'))) : null`,
    awaitPromise: true
  });
  if (installed.exceptionDetails) throw new Error(installed.exceptionDetails.text);
}
await install();
console.log("Click map connected. Enable it from the Workspace debug menu; press Ctrl+C to disconnect.");
process.on("SIGINT", async () => {
  stopping = true;
  try {
    await call("Runtime.evaluate", { expression: "window.__nmrClickMapBridge?.disconnect()" });
    await call("Runtime.removeBinding", { name: "__nmrClickMapRefresh" });
  } finally {
    socket.close();
  }
});
