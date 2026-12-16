// Runs in the opaque-origin Demo frame. No platform credentials or parent DOM access.
window.addEventListener("message", async ({ source, data, ports }) => {
  if (source !== parent || data?.type !== "atoms:inspect" || !ports[0]) return;
  const port = ports[0];
  const { x, y, width, height } = data;
  try {
    const element = document.elementFromPoint(x, y);
    if (!element) throw Error();
    if (width && height) {
      const root = document.documentElement;
      const canvas = await exports.toCanvas(root, {
        width,
        height,
        skipFonts: true,
        pixelRatio: Math.min(1.5, 1280 / Math.max(width, height)),
        filter: (node) =>
          !["SCRIPT", "NOSCRIPT", "LINK", "STYLE"].includes(node.nodeName) &&
          !(node instanceof HTMLInputElement && node.type === "password"),
        style: {
          width: root.clientWidth + "px",
          height: root.scrollHeight + "px",
          transform:
            "translate(" + (-scrollX - x) + "px," + (-scrollY - y) + "px)",
          overflow: "visible",
        },
      });
      const ctx = canvas.getContext("2d");
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      port.postMessage({ image: canvas.toDataURL("image/jpeg", 0.88) });
      return;
    }
    const path = [];
    for (
      let node = element;
      node && path.length < 6;
      node = node.parentElement
    ) {
      if (node.id) {
        path.unshift("#" + CSS.escape(node.id));
        break;
      }
      const tag = node.localName;
      const classes = Array.from(node.classList)
        .slice(0, 2)
        .map((c) => "." + CSS.escape(c))
        .join("");
      const peers = Array.from(node.parentElement?.children || []).filter(
        (n) => n.localName === tag,
      );
      path.unshift(
        tag +
          classes +
          (peers.length > 1
            ? ":nth-of-type(" + (peers.indexOf(node) + 1) + ")"
            : ""),
      );
    }
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    port.postMessage({
      selector: path.join(" > ").slice(-400),
      label:
        element.localName +
        " " +
        (element.getAttribute("aria-label") || element.innerText || "")
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 80),
      css: [
        "color",
        "background-color",
        "font-size",
        "font-weight",
        "padding",
        "border-radius",
        "display",
      ]
        .map((k) => k + ": " + style.getPropertyValue(k))
        .join("; "),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
  } catch {
    port.postMessage(null);
  } finally {
    port.close();
  }
});
