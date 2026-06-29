import type { AppModel, ComponentNode } from "@monora/core";
import { registerComponent, getRenderer } from "./registry";
import "./components";
import { RUNTIME_SCRIPT } from "./runtime";

export type CompileOptions = {
  pagePath?: string;
  editMode?: boolean;
};

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function nodeAttrs(node: ComponentNode, extra = ""): string {
  return `data-node-id="${esc(node.id)}" data-node-type="${esc(node.type)}"${extra ? ` ${extra}` : ""}`;
}

function pageLink(path: string, label: string): string {
  return `<a href="#" data-page="${esc(path)}">${esc(label)}</a>`;
}

function renderNode(model: AppModel, node: ComponentNode, depth = 0): string {
  const pad = "  ".repeat(depth);
  const children = node.children
    .map((id) => model.components[id])
    .filter(Boolean)
    .map((child) => renderNode(model, child, depth + 1))
    .join("\n");

  const props = node.props;
  const renderer = getRenderer(node.type);
  
  if (renderer) {
    return renderer(model, node, props, children, {
      esc,
      nodeAttrs,
      pageLink,
      pad
    });
  }

  switch (node.type) {
    case "Navbar": {
      const linkPaths = props.linkPaths as Record<string, string> | undefined;
      const links = Array.isArray(props.links) ? (props.links as string[]) : [];
      const linkHtml = links
        .map((l) => pageLink(linkPaths?.[l] ?? "#", l))
        .join("");
      return `${pad}<nav class="navbar" ${nodeAttrs(node)}>
${pad}  <div class="brand">${esc(props.title ?? model.name)}</div>
${pad}  <div class="nav-links">${linkHtml}</div>
${pad}</nav>`;
    }

    case "Hero":
      return `${pad}<section class="hero" ${nodeAttrs(node)}>
${props.badge ? `${pad}  <span class="hero-badge" data-editable-prop="badge">${esc(props.badge)}</span>` : ""}
${pad}  <h1 data-editable-prop="headline">${esc(props.headline ?? props.title ?? "Welcome")}</h1>
${pad}  <p data-editable-prop="subtitle">${esc(props.subtitle ?? "")}</p>
${props.cta ? `${pad}  <div class="hero-actions"><button class="btn btn-lg btn-primary" data-editable-prop="cta">${esc(props.cta)}</button>${props.secondaryCta ? `<button class="btn btn-lg btn-ghost" data-editable-prop="secondaryCta">${esc(props.secondaryCta)}</button>` : ""}</div>` : ""}
${pad}</section>`;

    case "Section":
      return `${pad}<section class="section${props.variant === "alt" ? " section-alt" : ""}" ${nodeAttrs(node)}>
${props.title ? `${pad}  <h2 class="section-title" data-editable-prop="title">${esc(props.title)}</h2>` : ""}
${props.subtitle ? `${pad}  <p class="section-subtitle" data-editable-prop="subtitle">${esc(props.subtitle)}</p>` : ""}
${children ? `${pad}  <div class="section-body">\n${children}\n${pad}  </div>` : ""}
${pad}</section>`;

    case "Text":
      if (props.card) {
        return `${pad}<article class="stat-card" ${nodeAttrs(node)}>
${pad}  <div class="stat-value" data-editable-prop="stat">${esc(props.stat ?? "—")}</div>
${pad}  <div class="stat-label" data-editable-prop="statLabel">${esc(props.statLabel ?? "")}</div>
${pad}  <div class="stat-title" data-editable-prop="content">${esc(props.content ?? props.text ?? "")}</div>
${pad}</article>`;
      }
      return `${pad}<p class="text${props.lead ? " text-lead" : ""}" ${nodeAttrs(node)} data-editable-prop="content">${esc(props.content ?? props.text ?? "")}</p>`;

    case "FeatureCard":
      return `${pad}<article class="feature-card" ${nodeAttrs(node)}>
${props.icon ? `${pad}  <div class="feature-icon">${esc(props.icon)}</div>` : ""}
${pad}  <h3 data-editable-prop="title">${esc(props.title ?? "Feature")}</h3>
${pad}  <p data-editable-prop="description">${esc(props.description ?? props.content ?? "")}</p>
${props.cta ? `${pad}  <a class="feature-link" href="#">${esc(props.cta)} →</a>` : ""}
${pad}</article>`;

    case "ProductCard":
      return `${pad}<article class="product-card" ${nodeAttrs(node)}>
${props.emoji ? `${pad}  <div class="product-image">${esc(props.emoji)}</div>` : ""}
${props.badge ? `${pad}  <span class="product-badge" data-editable-prop="badge">${esc(props.badge)}</span>` : ""}
${pad}  <h3 data-editable-prop="title">${esc(props.title ?? "Product")}</h3>
${pad}  <div class="product-price" data-editable-prop="price">${esc(props.price ?? "$0")}</div>
${pad}  <p data-editable-prop="description">${esc(props.description ?? "")}</p>
${pad}  <button type="button" class="btn btn-primary btn-sm" data-editable-prop="cta">${esc(props.cta ?? "Add to cart")}</button>
${pad}</article>`;

    case "Button":
      return `${pad}<button class="btn${props.variant === "secondary" ? " btn-secondary" : props.variant === "ghost" ? " btn-ghost" : " btn-primary"}" ${nodeAttrs(node)}>${esc(props.label ?? "Click")}</button>`;

    case "Grid": {
      const cols = Number(props.columns ?? 3);
      return `${pad}<div class="grid" style="grid-template-columns: repeat(${cols}, 1fr)" ${nodeAttrs(node)}>
${children}
${pad}</div>`;
    }

    case "Form": {
      const fields = Array.isArray(props.fields)
        ? (props.fields as Array<{ name: string; label?: string; type?: string }>)
        : [];
      const fieldHtml = fields
        .map(
          (f) =>
            `${pad}  <label class="field"><span>${esc(f.label ?? f.name)}</span><input type="${esc(f.type ?? "text")}" name="${esc(f.name)}" placeholder="${esc(f.label ?? f.name)}" /></label>`,
        )
        .join("\n");
      return `${pad}<form class="form" ${nodeAttrs(node)}>
${props.title ? `${pad}  <h3 data-editable-prop="title">${esc(props.title)}</h3>` : ""}
${props.subtitle ? `${pad}  <p class="form-sub" data-editable-prop="subtitle">${esc(props.subtitle)}</p>` : ""}
${fieldHtml}
${pad}  <button type="submit" class="btn btn-primary">${esc(props.submitLabel ?? "Submit")}</button>
${pad}</form>`;
    }

    case "Table": {
      const columns = Array.isArray(props.columns)
        ? (props.columns as string[])
        : ["Name", "Value"];
      const rows = Array.isArray(props.rows)
        ? (props.rows as Array<string[]>)
        : [["Sample", "Data"]];
      const head = columns.map((c) => `<th>${esc(c)}</th>`).join("");
      const body = rows
        .map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`)
        .join("");
      return `${pad}<div class="table-wrap" ${nodeAttrs(node)}>
${props.title ? `${pad}  <h3 data-editable-prop="title">${esc(props.title)}</h3>` : ""}
${pad}  <table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
${pad}</div>`;
    }

    case "Footer":
      return `${pad}<footer class="site-footer" ${nodeAttrs(node)}>
${pad}  <div class="footer-inner">
${pad}    <div class="footer-brand">${esc(props.title ?? model.name)}</div>
${pad}    <p class="footer-tagline">${esc(props.tagline ?? "Built with Monora")}</p>
${Array.isArray(props.links) ? `${pad}    <div class="footer-links">${(props.links as string[]).map((l) => `<a href="#">${esc(l)}</a>`).join("")}</div>` : ""}
${pad}  </div>
${pad}</footer>`;

    default:
      return `${pad}<div class="unknown" ${nodeAttrs(node)}>${esc(node.type)}</div>`;
  }
}

const EDIT_STYLES = `
    [data-node-id] { position: relative; transition: outline 0.12s; cursor: default; }
    [data-node-id]:hover { outline: 1px dashed rgba(61,111,212,0.45); outline-offset: 4px; }
    [data-node-id].monora-selected { outline: 2px solid #3d6fd4; outline-offset: 3px; }
    [data-node-id].monora-drag-over { outline: 2px dashed #6b8fd4; outline-offset: 6px; background: rgba(61,111,212,0.04); }
    [data-editable-prop]:hover { outline: 1px dotted rgba(61,111,212,0.5); outline-offset: 2px; cursor: text; }
    [data-editable-prop][contenteditable="true"] { outline: 2px solid #3d6fd4 !important; outline-offset: 2px; background: rgba(255,255,255,0.95); color: #1a1d26; border-radius: 4px; padding: 2px 4px; }
    .monora-drag-handle {
      position: absolute; top: 6px; right: 6px; z-index: 20;
      width: 28px; height: 28px; border-radius: 6px;
      background: rgba(61,111,212,0.95); color: #fff; border: none;
      cursor: grab; font-size: 14px; line-height: 1; display: none;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    }
    [data-node-id]:hover .monora-drag-handle,
    [data-node-id].monora-selected .monora-drag-handle { display: grid; place-items: center; }
    .monora-edit-hint {
      position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%);
      background: rgba(26,29,38,0.92); color: #fff; font-size: 12px;
      padding: 6px 14px; border-radius: 999px; z-index: 9999; pointer-events: none;
    }
`;

const NAV_SCRIPT = `
<script>
(function() {
  document.querySelectorAll('[data-page]').forEach(function(a) {
    a.addEventListener('click', function(e) {
      e.preventDefault();
      if (window.parent !== window) {
        window.parent.postMessage({ source: 'monora-preview', type: 'navigate', page: a.dataset.page }, '*');
      }
    });
  });
  var toggle = document.querySelector('[data-theme-toggle]');
  if (toggle) {
    var stored = localStorage.getItem('monora-theme');
    if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    }
    toggle.addEventListener('click', function() {
      document.documentElement.classList.toggle('dark');
      localStorage.setItem('monora-theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    });
  }
})();
</script>`;

const EDIT_SCRIPT = `
<script>
(function() {
  if (window.parent === window) return;
  var hint = document.createElement('div');
  hint.className = 'monora-edit-hint';
  hint.textContent = 'Double-click text to edit · Drag ⋮⋮ to reorder · ↑↓ to nudge';
  document.body.appendChild(hint);

  var selected = null;
  var dragNode = null;

  function post(msg) { window.parent.postMessage(Object.assign({ source: 'monora-preview' }, msg), '*'); }

  document.querySelectorAll('[data-editable-prop]').forEach(function(el) {
    el.addEventListener('dblclick', function(e) {
      e.stopPropagation();
      e.preventDefault();
      el.contentEditable = 'true';
      el.focus();
      document.execCommand('selectAll', false, null);
    });
    el.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.blur(); }
      if (e.key === 'Escape') { el.textContent = el.dataset.lastValue || el.textContent; el.contentEditable = 'false'; el.blur(); }
    });
    el.addEventListener('focus', function() { el.dataset.lastValue = el.textContent; });
    el.addEventListener('blur', function() {
      if (el.contentEditable !== 'true') return;
      el.contentEditable = 'false';
      var node = el.closest('[data-node-id]');
      if (!node) return;
      var value = el.innerText.trim();
      if (value === (el.dataset.lastValue || '').trim()) return;
      post({ type: 'setProp', nodeId: node.dataset.nodeId, key: el.dataset.editableProp, value: value });
    });
  });

  document.querySelectorAll('[data-node-id]').forEach(function(el) {
    var handle = document.createElement('button');
    handle.className = 'monora-drag-handle';
    handle.type = 'button';
    handle.title = 'Drag to reorder';
    handle.textContent = '⋮⋮';
    handle.addEventListener('pointerdown', function(e) {
      e.stopPropagation();
      dragNode = el;
      el.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointerup', function(e) {
      if (dragNode) dragNode.releasePointerCapture(e.pointerId);
      dragNode = null;
      document.querySelectorAll('.monora-drag-over').forEach(function(x) { x.classList.remove('monora-drag-over'); });
    });
    el.appendChild(handle);

    el.addEventListener('click', function(e) {
      if (e.target.closest('.monora-drag-handle')) return;
      if (e.target.closest('[contenteditable="true"]')) return;
      e.stopPropagation();
      selected = el.dataset.nodeId;
      document.querySelectorAll('.monora-selected').forEach(function(x) { x.classList.remove('monora-selected'); });
      el.classList.add('monora-selected');
      post({ type: 'select', nodeId: selected, nodeType: el.dataset.nodeType });
    });

    el.addEventListener('dragover', function(e) {
      e.preventDefault();
      if (dragNode && dragNode !== el) el.classList.add('monora-drag-over');
    });
    el.addEventListener('dragleave', function() { el.classList.remove('monora-drag-over'); });
    el.addEventListener('drop', function(e) {
      e.preventDefault();
      el.classList.remove('monora-drag-over');
      if (!dragNode || dragNode === el) return;
      post({ type: 'reorder', nodeId: dragNode.dataset.nodeId, targetNodeId: el.dataset.nodeId });
      dragNode = null;
    });
  });

  document.addEventListener('pointermove', function(e) {
    if (!dragNode) return;
    var target = document.elementFromPoint(e.clientX, e.clientY);
    var node = target && target.closest('[data-node-id]');
    document.querySelectorAll('.monora-drag-over').forEach(function(x) {
      if (x !== node) x.classList.remove('monora-drag-over');
    });
    if (node && node !== dragNode) node.classList.add('monora-drag-over');
  });

  document.addEventListener('pointerup', function(e) {
    if (!dragNode) return;
    var target = document.elementFromPoint(e.clientX, e.clientY);
    var node = target && target.closest('[data-node-id]');
    if (node && node !== dragNode) {
      post({ type: 'reorder', nodeId: dragNode.dataset.nodeId, targetNodeId: node.dataset.nodeId });
    }
    document.querySelectorAll('.monora-drag-over').forEach(function(x) { x.classList.remove('monora-drag-over'); });
    try { dragNode.releasePointerCapture(e.pointerId); } catch (_) {}
    dragNode = null;
  });

  document.addEventListener('keydown', function(e) {
    if (!selected || (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.contentEditable === 'true')) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); post({ type: 'move', nodeId: selected, direction: 'up' }); }
    if (e.key === 'ArrowDown') { e.preventDefault(); post({ type: 'move', nodeId: selected, direction: 'down' }); }
  });

  document.querySelectorAll('[data-page]').forEach(function(a) {
    a.addEventListener('click', function(e) {
      e.preventDefault();
      post({ type: 'navigate', page: a.dataset.page });
    });
  });
})();
</script>`;

export function compileToHtml(model: AppModel, pagePathOrOpts?: string | CompileOptions, maybeOpts?: CompileOptions): string {
  const opts: CompileOptions =
    typeof pagePathOrOpts === "string" ? { pagePath: pagePathOrOpts, ...maybeOpts } : (pagePathOrOpts ?? {});
  const pagePath = opts.pagePath ?? "/";
  const editMode = opts.editMode ?? false;

  const page = model.pages.find((p) => p.path === pagePath) ?? model.pages[0];
  const { primary, font, radius, background, text } = model.theme;
  const bg = background ?? "#f4f6fb";
  const fg = text ?? "#1a1d26";

  let body = "";
  if (page) {
    const root = model.components[page.rootId];
    if (root) {
      body = renderNode(model, root, 2);
    }
  }

  if (!body) {
    body = `  <section class="hero" data-node-id="placeholder"><h1>${esc(model.name)}</h1><p>Describe your app to get started.</p></section>`;
  }

  const nav =
    model.pages.length > 1
      ? `  <nav class="page-nav">${model.pages.map((p) => `<a href="#" data-page="${esc(p.path)}"${p.path === pagePath ? ' class="active"' : ""}>${esc(p.title)}</a>`).join("")}</nav>\n`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(model.name)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --primary: ${esc(primary)};
      --primary-dark: color-mix(in srgb, ${esc(primary)} 72%, #000);
      --primary-light: color-mix(in srgb, ${esc(primary)} 14%, #fff);
      --radius: ${esc(radius)};
      --font: ${esc(font.includes("Inter") ? font : `"Inter", ${font}`)};
      --surface: #ffffff;
      --bg: ${esc(bg)};
      --text: ${esc(fg)};
      --muted: color-mix(in srgb, ${esc(fg)} 55%, #888);
      --shadow: 0 8px 32px rgba(15, 23, 42, 0.08);
      --shadow-lg: 0 20px 50px rgba(15, 23, 42, 0.12);
      
      /* Advanced Spacing & Typography Tokens */
      --space-xs: 0.5rem;
      --space-sm: 1rem;
      --space-md: 2rem;
      --space-lg: 4rem;
      --space-xl: 8rem;
      
      --text-xs: 0.75rem;
      --text-sm: 0.875rem;
      --text-base: 1rem;
      --text-lg: 1.125rem;
      --text-xl: 1.25rem;
      --text-2xl: 1.5rem;
      --text-3xl: 1.875rem;
      --text-4xl: 2.25rem;
    }
    * { box-sizing: border-box; margin: 0; }
    body { 
      font-family: var(--font); 
      background: var(--bg); 
      color: var(--text); 
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    /* Responsive Base Layer */
    .container { 
      width: 100%; 
      max-width: 1200px; 
      margin: 0 auto; 
      padding: 0 var(--space-md); 
    }
    @media (max-width: 768px) {
      :root {
        --space-md: 1rem;
        --space-lg: 2rem;
        --space-xl: 4rem;
      }
      .grid { grid-template-columns: 1fr !important; }
      .hero h1 { font-size: var(--text-3xl); }
    }
    body {
      font-family: var(--font);
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      min-height: 100vh;
    }
    html.dark {
      --surface: #1a1d26;
      --bg: #0f1117;
      --text: #e8eaef;
      --muted: rgba(232, 234, 239, 0.55);
      --shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
      --shadow-lg: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    html.dark .navbar {
      background: rgba(15, 17, 23, 0.9);
      border-bottom-color: rgba(255, 255, 255, 0.08);
    }
    html.dark .section-alt { background: var(--surface); }
    html.dark .stat-card,
    html.dark .feature-card,
    html.dark .product-card {
      background: rgba(255, 255, 255, 0.04);
      border-color: rgba(255, 255, 255, 0.08);
    }
    .theme-toggle {
      margin-left: 0.75rem;
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 1px solid rgba(0, 0, 0, 0.08);
      background: var(--surface);
      cursor: pointer;
      display: grid;
      place-items: center;
      font-size: 1rem;
      color: var(--text);
    }
    html.dark .theme-toggle { border-color: rgba(255, 255, 255, 0.12); }
    .navbar {
      display: flex; align-items: center; justify-content: space-between;
      padding: 1rem 2.5rem; background: rgba(255,255,255,0.85);
      backdrop-filter: blur(12px); border-bottom: 1px solid rgba(0,0,0,0.06);
      position: sticky; top: 0; z-index: 10;
    }
    .brand { font-weight: 800; font-size: 1.2rem; letter-spacing: -0.03em; color: var(--primary); }
    .nav-links a {
      margin-left: 1.5rem; color: var(--muted); text-decoration: none;
      font-size: 0.9rem; font-weight: 500; transition: color 0.15s;
    }
    .nav-links a:hover { color: var(--primary); }
    .page-nav {
      display: flex; gap: 0.5rem; padding: 0.65rem 2.5rem;
      background: var(--surface); border-bottom: 1px solid rgba(0,0,0,0.05);
    }
    .page-nav a {
      color: var(--primary); text-decoration: none; font-size: 0.85rem; font-weight: 600;
      padding: 0.35rem 0.85rem; border-radius: var(--radius);
    }
    .page-nav a:hover { background: var(--primary-light); }
    .page-nav a.active { background: var(--primary-light); color: var(--primary-dark); }
    .hero {
      padding: 5rem 2rem 5.5rem; text-align: center;
      background: linear-gradient(155deg, var(--primary) 0%, var(--primary-dark) 50%, color-mix(in srgb, var(--primary-dark) 60%, #000) 100%);
      color: #fff; position: relative; overflow: hidden;
    }
    .hero::before {
      content: ""; position: absolute; inset: 0;
      background: radial-gradient(circle at 15% 85%, rgba(255,255,255,0.15), transparent 45%),
                  radial-gradient(circle at 85% 15%, rgba(255,255,255,0.1), transparent 40%);
      pointer-events: none;
    }
    .hero > * { position: relative; z-index: 1; }
    .hero-badge {
      display: inline-block; font-size: 0.72rem; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.1em;
      padding: 0.4rem 1rem; border-radius: 999px;
      background: rgba(255,255,255,0.2); margin-bottom: 1.25rem;
    }
    .hero h1 {
      font-size: clamp(2.25rem, 5.5vw, 3.5rem); font-weight: 800;
      letter-spacing: -0.04em; margin-bottom: 1rem;
      max-width: 20ch; margin-left: auto; margin-right: auto; line-height: 1.08;
    }
    .hero p {
      opacity: 0.93; max-width: 44rem; margin: 0 auto 2rem;
      font-size: 1.15rem; line-height: 1.55;
    }
    .hero-actions { display: flex; gap: 0.85rem; justify-content: center; flex-wrap: wrap; }
    .section {
      padding: 3.5rem 2rem; max-width: 1100px; margin: 0 auto;
    }
    .section-alt {
      background: var(--surface); border-radius: calc(var(--radius) + 8px);
      margin: 2rem auto; box-shadow: var(--shadow); max-width: calc(1100px - 2rem);
    }
    .section-title {
      font-size: clamp(1.5rem, 3vw, 2rem); font-weight: 800;
      letter-spacing: -0.03em; margin-bottom: 0.5rem;
    }
    .section-subtitle {
      color: var(--muted); font-size: 1.05rem; margin-bottom: 2rem; max-width: 52ch;
    }
    .section-body { display: flex; flex-direction: column; gap: 1.5rem; }
    .text { color: var(--muted); font-size: 0.98rem; }
    .text-lead { font-size: 1.1rem; color: var(--text); max-width: 58ch; line-height: 1.65; }
    .btn {
      display: inline-block; padding: 0.75rem 1.6rem; border: none;
      border-radius: var(--radius); font-weight: 700; cursor: pointer;
      transition: transform 0.15s, box-shadow 0.15s; font-size: 0.95rem;
    }
    .btn:hover { transform: translateY(-2px); }
    .btn-primary { background: var(--primary); color: #fff; box-shadow: 0 4px 16px color-mix(in srgb, var(--primary) 40%, transparent); }
    .btn-secondary { background: var(--primary-light); color: var(--primary-dark); }
    .btn-ghost { background: rgba(255,255,255,0.15); color: #fff; border: 1px solid rgba(255,255,255,0.35); }
    .btn-lg { padding: 0.9rem 2.1rem; font-size: 1rem; }
    .grid { display: grid; gap: 1.5rem; padding: 0.5rem 0; }
    .stat-card, .feature-card {
      background: var(--surface); padding: 1.75rem;
      border-radius: calc(var(--radius) + 6px);
      border: 1px solid rgba(0,0,0,0.05); box-shadow: var(--shadow);
      transition: transform 0.2s, box-shadow 0.2s;
    }
    .stat-card:hover, .feature-card:hover {
      transform: translateY(-3px); box-shadow: var(--shadow-lg);
    }
    .stat-value {
      font-size: 2.25rem; font-weight: 800; color: var(--primary);
      letter-spacing: -0.04em; line-height: 1;
    }
    .stat-label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin-top: 0.25rem; }
    .stat-title { margin-top: 0.65rem; font-weight: 600; font-size: 1rem; }
    .feature-icon {
      width: 48px; height: 48px; border-radius: 12px;
      background: var(--primary-light); color: var(--primary);
      display: grid; place-items: center; font-size: 1.4rem; margin-bottom: 1rem;
    }
    .feature-card h3 { font-size: 1.15rem; font-weight: 700; margin-bottom: 0.5rem; letter-spacing: -0.02em; }
    .feature-card p { color: var(--muted); font-size: 0.95rem; line-height: 1.55; }
    .feature-link {
      display: inline-block; margin-top: 1rem; color: var(--primary);
      font-weight: 600; font-size: 0.9rem; text-decoration: none;
    }
    .feature-link:hover { text-decoration: underline; }
    .product-card {
      background: var(--surface); padding: 1.5rem;
      border-radius: calc(var(--radius) + 6px);
      border: 1px solid rgba(0,0,0,0.05); box-shadow: var(--shadow);
      transition: transform 0.2s, box-shadow 0.2s;
      display: flex; flex-direction: column; gap: 0.5rem;
    }
    .product-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-lg); }
    .product-image {
      width: 100%; aspect-ratio: 1; border-radius: calc(var(--radius) + 2px);
      background: var(--primary-light); display: grid; place-items: center;
      font-size: 2.5rem; margin-bottom: 0.25rem;
    }
    .product-badge {
      display: inline-block; align-self: flex-start;
      font-size: 0.68rem; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.06em; padding: 0.25rem 0.6rem; border-radius: 999px;
      background: var(--primary-light); color: var(--primary-dark);
    }
    .product-card h3 { font-size: 1.05rem; font-weight: 700; letter-spacing: -0.02em; }
    .product-price { font-size: 1.25rem; font-weight: 800; color: var(--primary); letter-spacing: -0.03em; }
    .product-card p { color: var(--muted); font-size: 0.9rem; line-height: 1.5; flex: 1; }
    .btn-sm { padding: 0.55rem 1.1rem; font-size: 0.85rem; align-self: flex-start; margin-top: 0.25rem; }
    .form {
      background: var(--surface); padding: 2rem;
      border-radius: calc(var(--radius) + 8px);
      border: 1px solid rgba(0,0,0,0.06); box-shadow: var(--shadow);
      display: flex; flex-direction: column; gap: 1rem; max-width: 480px;
    }
    .form h3 { font-size: 1.25rem; font-weight: 700; }
    .form-sub { color: var(--muted); font-size: 0.92rem; margin-top: -0.35rem; }
    .field { display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.88rem; font-weight: 500; }
    .field input {
      padding: 0.7rem 0.85rem; border: 1px solid #dde1ec;
      border-radius: var(--radius); font: inherit; background: #fafbfe;
    }
    .field input:focus {
      outline: 2px solid color-mix(in srgb, var(--primary) 35%, transparent);
      border-color: var(--primary);
    }
    .table-wrap {
      overflow-x: auto; border-radius: calc(var(--radius) + 8px);
      box-shadow: var(--shadow); background: var(--surface);
    }
    .table-wrap h3 { padding: 1.25rem 1.5rem 0; font-size: 1.15rem; font-weight: 700; }
    .table { width: 100%; border-collapse: collapse; }
    .table th, .table td { padding: 0.9rem 1.25rem; text-align: left; border-bottom: 1px solid #eef0f6; }
    .table th {
      background: var(--primary-light); font-size: 0.75rem;
      text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600;
    }
    .table tr:last-child td { border-bottom: none; }
    .table tbody tr:hover { background: color-mix(in srgb, var(--primary) 4%, #fff); }
    .site-footer {
      margin-top: 3rem; padding: 3rem 2rem;
      background: color-mix(in srgb, var(--text) 92%, #000); color: #e8eaef;
    }
    .footer-inner { max-width: 1100px; margin: 0 auto; text-align: center; }
    .footer-brand { font-weight: 800; font-size: 1.2rem; margin-bottom: 0.35rem; }
    .footer-tagline { color: #9aa3b5; font-size: 0.92rem; margin-bottom: 1.25rem; }
    .footer-links { display: flex; gap: 1.5rem; justify-content: center; flex-wrap: wrap; }
    .footer-links a { color: #c5cad6; text-decoration: none; font-size: 0.88rem; }
    .footer-links a:hover { color: #fff; }

    /* Runtime Components Styles */
    .monora-modal {
      position: fixed; inset: 0; z-index: 1000;
      display: flex; align-items: center; justify-content: center;
      padding: 1rem; background: rgba(0,0,0,0.5); backdrop-filter: blur(4px);
      opacity: 0; pointer-events: none; transition: opacity 0.2s;
    }
    .monora-modal.active { opacity: 1; pointer-events: auto; }
    .monora-modal-content {
      background: var(--surface); padding: 2rem; border-radius: var(--radius);
      max-width: 500px; width: 100%; position: relative; box-shadow: var(--shadow-lg);
    }

    .monora-tabs { display: flex; flex-direction: column; gap: 1rem; }
    .monora-tab-list { display: flex; gap: 0.5rem; border-bottom: 1px solid rgba(0,0,0,0.1); }
    .monora-tab-trigger {
      padding: 0.5rem 1rem; cursor: pointer; border: none; background: none;
      font-family: inherit; font-weight: 500; color: var(--muted); transition: color 0.2s;
    }
    .monora-tab-trigger.active { color: var(--primary); border-bottom: 2px solid var(--primary); }
    .monora-tab-pane { display: none; padding: 1rem 0; }
    .monora-tab-pane.active { display: block; }

    .monora-accordion { display: flex; flex-direction: column; gap: 0.5rem; }
    .monora-accordion-trigger {
      width: 100%; text-align: left; padding: 1rem; cursor: pointer;
      background: var(--surface); border: 1px solid rgba(0,0,0,0.05);
      border-radius: var(--radius); font-weight: 600; display: flex; 
      justify-content: space-between; align-items: center;
    }
    .monora-panel { 
      max-height: 0; overflow: hidden; transition: max-height 0.3s ease-out; 
      padding: 0 1rem; color: var(--muted);
    }
    .monora-panel.open { max-height: 1000px; padding: 1rem; }

    ${editMode ? EDIT_STYLES : ""}
  </style>
  ${RUNTIME_SCRIPT}
</head>
<body>
${nav}${body}
${editMode ? EDIT_SCRIPT : NAV_SCRIPT}
</body>
</html>`;
}