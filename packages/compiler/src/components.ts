import { registerComponent } from "./registry";
import type { ComponentNode, AppModel } from "@monora/core";

const components = [
  {
    type: "Navbar",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      const linkPaths = props.linkPaths as Record<string, string> | undefined;
      const links = Array.isArray(props.links) ? (props.links as string[]) : [];
      const linkHtml = links
        .map((l) => ctx.pageLink(linkPaths?.[l] ?? "#", l))
        .join("");
      const themeToggle = model.theme.darkMode
        ? `${ctx.pad}  <button type="button" class="theme-toggle" data-theme-toggle aria-label="Toggle theme"><span class="theme-toggle-icon">◐</span></button>`
        : "";
      return `${ctx.pad}<nav class="navbar" ${ctx.nodeAttrs(node)}>
${ctx.pad}  <div class="brand">${ctx.esc(props.title ?? model.name)}</div>
${ctx.pad}  <div class="nav-links">${linkHtml}${themeToggle ? `\n${themeToggle}` : ""}</div>
${ctx.pad}</nav>`;
    }
  },
  {
    type: "Hero",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<section class="hero" ${ctx.nodeAttrs(node)}>
${props.badge ? `${ctx.pad}  <span class="hero-badge" data-editable-prop="badge">${ctx.esc(props.badge)}</span>` : ""}
${ctx.pad}  <h1 data-editable-prop="headline">${ctx.esc(props.headline ?? props.title ?? "Welcome")}</h1>
${ctx.pad}  <p data-editable-prop="subtitle">${ctx.esc(props.subtitle ?? "")}</p>
${props.cta ? `${ctx.pad}  <div class="hero-actions"><button class="btn btn-lg btn-primary" data-editable-prop="cta">${ctx.esc(props.cta)}</button>${props.secondaryCta ? `<button class="btn btn-lg btn-ghost" data-editable-prop="secondaryCta">${ctx.esc(props.secondaryCta)}</button>` : ""}</div>` : ""}
${ctx.pad}</section>`;
    }
  },
  {
    type: "Section",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<section class="section${props.variant === "alt" ? " section-alt" : ""}" ${ctx.nodeAttrs(node)}>
${props.title ? `${ctx.pad}  <h2 class="section-title" data-editable-prop="title">${ctx.esc(props.title)}</h2>` : ""}
${props.subtitle ? `${ctx.pad}  <p class="section-subtitle" data-editable-prop="subtitle">${ctx.esc(props.subtitle)}</p>` : ""}
${children ? `${ctx.pad}  <div class="section-body">\n${children}\n${ctx.pad}  </div>` : ""}
${ctx.pad}</section>`;
    }
  },
  {
    type: "Text",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      if (props.card) {
        return `${ctx.pad}<article class="stat-card" ${ctx.nodeAttrs(node)}>
${ctx.pad}  <div class="stat-value" data-editable-prop="stat">${ctx.esc(props.stat ?? "—")}</div>
${ctx.pad}  <div class="stat-label" data-editable-prop="statLabel">${ctx.esc(props.statLabel ?? "")}</div>
${ctx.pad}  <div class="stat-title" data-editable-prop="content">${ctx.esc(props.content ?? props.text ?? "")}</div>
${ctx.pad}</article>`;
      }
      return `${ctx.pad}<p class="text${props.lead ? " text-lead" : ""}" ${ctx.nodeAttrs(node)} data-editable-prop="content">${ctx.esc(props.content ?? props.text ?? "")}</p>`;
    }
  },
  {
    type: "FeatureCard",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<article class="feature-card" ${ctx.nodeAttrs(node)}>
${props.icon ? `${ctx.pad}  <div class="feature-icon">${ctx.esc(props.icon)}</div>` : ""}
${ctx.pad}  <h3 data-editable-prop="title">${ctx.esc(props.title ?? "Feature")}</h3>
${ctx.pad}  <p data-editable-prop="description">${ctx.esc(props.description ?? props.content ?? "")}</p>
${props.cta ? `${ctx.pad}  <a class="feature-link" href="#">${ctx.esc(props.cta)} →</a>` : ""}
${ctx.pad}</article>`;
    }
  },
  {
    type: "ProductCard",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<article class="product-card" ${ctx.nodeAttrs(node)}>
${props.emoji ? `${ctx.pad}  <div class="product-image">${ctx.esc(props.emoji)}</div>` : ""}
${props.badge ? `${ctx.pad}  <span class="product-badge" data-editable-prop="badge">${ctx.esc(props.badge)}</span>` : ""}
${ctx.pad}  <h3 data-editable-prop="title">${ctx.esc(props.title ?? "Product")}</h3>
${ctx.pad}  <div class="product-price" data-editable-prop="price">${ctx.esc(props.price ?? "$0")}</div>
${ctx.pad}  <p data-editable-prop="description">${ctx.esc(props.description ?? "")}</p>
${ctx.pad}  <button type="button" class="btn btn-primary btn-sm" data-editable-prop="cta">${ctx.esc(props.cta ?? "Add to cart")}</button>
${ctx.pad}</article>`;
    }
  },
  {
    type: "Button",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<button class="btn${props.variant === "secondary" ? " btn-secondary" : props.variant === "ghost" ? " btn-ghost" : " btn-primary"}" ${ctx.nodeAttrs(node)}>${ctx.esc(props.label ?? "Click")}</button>`;
    }
  },
  {
    type: "Grid",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      const cols = Number(props.columns ?? 3);
      return `${ctx.pad}<div class="grid" style="grid-template-columns: repeat(${cols}, 1fr)" ${ctx.nodeAttrs(node)}>
${children}
${ctx.pad}</div>`;
    }
  },
  {
    type: "Form",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      const fields = Array.isArray(props.fields) ? props.fields : [];
      const fieldHtml = fields
        .map(
          (f: any) =>
            `${ctx.pad}  <label class="field"><span>${ctx.esc(f.label ?? f.name)}</span><input type="${ctx.esc(f.type ?? "text")}" name="${ctx.esc(f.name)}" placeholder="${ctx.esc(f.label ?? f.name)}" /></label>`,
        )
        .join("\n");
      return `${ctx.pad}<form class="form" ${ctx.nodeAttrs(node)}>
${props.title ? `${ctx.pad}  <h3 data-editable-prop="title">${ctx.esc(props.title)}</h3>` : ""}
${props.subtitle ? `${ctx.pad}  <p class="form-sub" data-editable-prop="subtitle">${ctx.esc(props.subtitle)}</p>` : ""}
${fieldHtml}
${ctx.pad}  <button type="submit" class="btn btn-primary">${ctx.esc(props.submitLabel ?? "Submit")}</button>
${ctx.pad}</form>`;
    }
  },
  {
    type: "Table",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      const columns = Array.isArray(props.columns) ? props.columns : ["Name", "Value"];
      const rows = Array.isArray(props.rows) ? props.rows : [["Sample", "Data"]];
      const head = columns.map((c: any) => `<th>${ctx.esc(c)}</th>`).join("");
      const body = rows
        .map((row: any[]) => `<tr>${row.map((cell) => `<td>${ctx.esc(cell)}</td>`).join("")}</tr>`)
        .join("");
      return `${ctx.pad}<div class="table-wrap" ${ctx.nodeAttrs(node)}>
${props.title ? `${ctx.pad}  <h3 data-editable-prop="title">${ctx.esc(props.title)}</h3>` : ""}
${ctx.pad}  <table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
${ctx.pad}</div>`;
    }
  },
  {
    type: "Footer",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<footer class="site-footer" ${ctx.nodeAttrs(node)}>
${ctx.pad}  <div class="footer-inner">
${ctx.pad}    <div class="footer-brand">${ctx.esc(props.title ?? model.name)}</div>
${ctx.pad}    <p class="footer-tagline">${ctx.esc(props.tagline ?? "Built with Monora")}</p>
${Array.isArray(props.links) ? `${ctx.pad}    <div class="footer-links">${(props.links as string[]).map((l) => `<a href="#">${ctx.esc(l)}</a>`).join("")}</div>` : ""}
${ctx.pad}  </div>
${ctx.pad}</footer>`;
    }
  },
  {
    type: "Modal",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<div class="monora-modal" id="${ctx.esc(props.id)}" ${ctx.nodeAttrs(node)}>
${ctx.pad}  <div class="monora-modal-content">
${ctx.pad}    <button class="monora-modal-close" data-monora-modal-close>×</button>
${ctx.pad}    ${children}
${ctx.pad}  </div>
${ctx.pad}</div>`;
    }
  },
  {
    type: "Tabs",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<div class="monora-tabs" data-monora-tabs-container ${ctx.nodeAttrs(node)}>
${ctx.pad}  <div class="monora-tab-list">
${ctx.pad}    ${children.split('\n').filter(c => c.includes('data-monora-tab-trigger')).join('\n')}
${ctx.pad}  </div>
${ctx.pad}  <div class="monora-tab-content">
${ctx.pad}    ${children.split('\n').filter(c => c.includes('data-monora-tab-pane')).join('\n')}
${ctx.pad}  </div>
${ctx.pad}</div>`;
    }
  },
  {
    type: "TabTrigger",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<button class="monora-tab-trigger" data-monora-tab-trigger="${ctx.esc(props.target)}" ${ctx.nodeAttrs(node)}>${ctx.esc(props.label)}</button>`;
    }
  },
  {
    type: "TabPane",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<div class="monora-tab-pane" data-monora-tab-pane="${ctx.esc(props.id)}" ${ctx.nodeAttrs(node)}>${children}</div>`;
    }
  },
  {
    type: "Accordion",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      return `${ctx.pad}<div class="monora-accordion" ${ctx.nodeAttrs(node)}>
${children}
${ctx.pad}</div>`;
    }
  },
  {
    type: "AccordionItem",
    render: (model: AppModel, node: ComponentNode, props: any, children: string, ctx: any) => {
      const id = `acc-${Math.random().toString(36).substr(2, 9)}`;
      return `${ctx.pad}<div class="accordion-item">
${ctx.pad}  <button class="monora-accordion-trigger" data-monora-accordion-target="${id}" ${ctx.nodeAttrs(node)}>${ctx.esc(props.title)} <span>↓</span></button>
${ctx.pad}  <div class="monora-panel" id="${id}">${children}</div>
${ctx.pad}</div>`;
    }
  }
];

components.forEach(def => registerComponent(def));
