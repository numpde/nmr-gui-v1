// The CDP client supplies browser-identified candidates; this module owns presentation.
export function startClickMap(requestRefresh) {
  window.cdpClickMap?.stop();
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed", inset: "0", width: "100vw", height: "100vh",
    pointerEvents: "none", zIndex: "2147483647"
  });
  document.documentElement.append(canvas);
  const context = canvas.getContext("2d");
  const ids = new WeakMap();
  let nextId = 1;
  let candidates = [];
  let hovered = null;
  let frame = 0;
  let refreshTimer;
  let stopped = false;

  function schedule() {
    if (!frame && !stopped) frame = requestAnimationFrame(draw);
  }

  function draw() {
    frame = 0;
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    for (const element of candidates) {
      if (!element.isConnected || element.matches(":disabled") || element.closest("[inert]")) continue;
      const style = getComputedStyle(element);
      if (style.pointerEvents === "none" || style.visibility !== "visible") continue;
      const rect = element.getBoundingClientRect();
      let left = Math.max(0, rect.left), top = Math.max(0, rect.top);
      let right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const parentStyle = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/.test(parentStyle.overflowX)) {
          left = Math.max(left, bounds.left + parent.clientLeft);
          right = Math.min(right, bounds.left + parent.clientLeft + parent.clientWidth);
        }
        if (/(auto|scroll|hidden|clip)/.test(parentStyle.overflowY)) {
          top = Math.max(top, bounds.top + parent.clientTop);
          bottom = Math.min(bottom, bounds.top + parent.clientTop + parent.clientHeight);
        }
      }
      if (right <= left || bottom <= top) continue;
      if (!ids.has(element)) ids.set(element, nextId++);
      const id = ids.get(element);
      const hue = (id * 137.5) % 360;
      context.fillStyle = `hsl(${hue} 90% 50% / 0.22)`;
      context.fillRect(left, top, right - left, bottom - top);
      context.strokeStyle = `hsl(${hue} 85% 40%)`;
      context.strokeRect(left, top, right - left, bottom - top);
      if (element === hovered) {
        context.font = "12px sans-serif";
        context.fillStyle = "rgb(0 0 0 / 0.75)";
        context.fillText(`#${id}`, left + 2, top + 12);
      }
    }
  }

  const sizes = new ResizeObserver(schedule);
  const changes = new MutationObserver(() => {
    schedule();
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(requestRefresh, 250);
  });
  changes.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener("scroll", schedule, true);
  addEventListener("resize", schedule);
  function updateHover(event) {
    const path = event.composedPath();
    hovered = path.find(element => candidates.includes(element)) ?? null;
    schedule();
  }
  addEventListener("pointermove", updateHover, true);

  const map = {
    get candidates() { return candidates; },
    setCandidates(elements) {
      sizes.disconnect();
      candidates = elements.filter(element => element instanceof Element);
      for (const element of candidates) sizes.observe(element);
      schedule();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      changes.disconnect();
      sizes.disconnect();
      clearTimeout(refreshTimer);
      cancelAnimationFrame(frame);
      removeEventListener("scroll", schedule, true);
      removeEventListener("resize", schedule);
      removeEventListener("pointermove", updateHover, true);
      canvas.remove();
      if (window.cdpClickMap === map) delete window.cdpClickMap;
    }
  };
  window.cdpClickMap = map;
  return map;
}

export function installClickMapBridge(requestRefresh) {
  window.__nmrClickMapBridge?.disconnect();
  let map = null;
  const notify = () => window.dispatchEvent(new Event("nmr-click-map-change"));
  const bridge = {
    get enabled() { return map !== null; },
    setEnabled(enabled) {
      if (enabled && map === null) {
        map = startClickMap(requestRefresh);
        requestRefresh();
      } else if (!enabled && map !== null) {
        map.stop();
        map = null;
      }
      notify();
    },
    disconnect() {
      map?.stop();
      map = null;
      if (window.__nmrClickMapBridge === bridge) delete window.__nmrClickMapBridge;
      notify();
    }
  };
  window.__nmrClickMapBridge = bridge;
  notify();
}
