// Console: const map = (await import('/src/debug/cursor-map.js')).startCursorMap();
// Inspect an inferred owner with inspect(map.owners.get(1)); remove with map.stop().
export function startCursorMap({ step = 12 } = {}) {
  if (!Number.isFinite(step) || step < 1) throw new RangeError("step must be a positive number");

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed", inset: "0", width: "100vw", height: "100vh",
    pointerEvents: "none", zIndex: "2147483647"
  });
  document.documentElement.append(canvas);
  const context = canvas.getContext("2d");
  const ids = new WeakMap();
  const controls = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"]';
  let nextId = 1;
  let frame = 0;
  let owners = new Map();

  function draw() {
    frame = 0;
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    const cache = new WeakMap();
    const cursors = new WeakMap();
    const labels = new Set();
    owners = new Map();

    function isPointer(element) {
      if (!cursors.has(element)) cursors.set(element, getComputedStyle(element).cursor === "pointer");
      return cursors.get(element);
    }

    function classify(element) {
      if (cache.has(element)) return cache.get(element);
      if (!isPointer(element)) {
        cache.set(element, null);
        return null;
      }
      let owner = element.closest(controls);
      if (!owner) {
        owner = element;
        while (owner.parentElement && isPointer(owner.parentElement)) owner = owner.parentElement;
      }
      if (!ids.has(owner)) ids.set(owner, nextId++);
      const result = { owner, id: ids.get(owner) };
      cache.set(element, result);
      return result;
    }

    for (let y = 0; y < innerHeight; y += step) {
      for (let x = 0; x < innerWidth; x += step) {
        const element = document.elementFromPoint(x + step / 2, y + step / 2);
        if (!element) continue;
        const result = classify(element);
        if (!result) continue;
        const { owner, id } = result;
        owners.set(id, owner);
        context.fillStyle = `hsl(${(id * 137.5) % 360} 90% 50% / 0.35)`;
        context.fillRect(x, y, step, step);
        if (!labels.has(id)) {
          labels.add(id);
          context.font = "bold 12px sans-serif";
          context.fillStyle = "black";
          context.fillText(`#${id}`, x + 2, y + 11);
        }
      }
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["class", "style", "hidden", "disabled"]
  });
  addEventListener("scroll", schedule, true);
  addEventListener("resize", schedule);
  addEventListener("pointerover", schedule, true);
  schedule();

  return {
    get owners() { return owners; },
    stop() {
      observer.disconnect();
      removeEventListener("scroll", schedule, true);
      removeEventListener("resize", schedule);
      removeEventListener("pointerover", schedule, true);
      cancelAnimationFrame(frame);
      canvas.remove();
    }
  };
}
