import type {
  AppBlueprint,
  AppModel,
  Change,
  ComponentNode,
  LayoutIntent,
} from "@monora/core";
import { createEmptyAppModel } from "@monora/core";
import { applyChanges } from "@monora/gate";
import { renderPageComponent } from "@monora/codegen";
import type { AnalyzedPrompt } from "./promptAnalyzer.js";

function uid(prefix: string, n: number): string {
  return `${prefix}-${n}`;
}

const FEATURE_ICONS = ["⚡", "🎯", "📊", "🔒", "✨", "🚀", "💡", "📱"];

const SAMPLE_PRODUCTS = [
  { title: "Trail Runner Pro", price: "$129", description: "Lightweight trail shoes with responsive cushioning.", badge: "Bestseller", emoji: "👟" },
  { title: "Urban Pack 24L", price: "$89", description: "Everyday carry backpack with laptop sleeve.", badge: "New", emoji: "🎒" },
  { title: "Ceramic Mug Set", price: "$34", description: "Hand-glazed set of two — dishwasher safe.", badge: "Popular", emoji: "☕" },
  { title: "Wireless Earbuds", price: "$79", description: "Active noise canceling, 32hr battery life.", badge: "Sale", emoji: "🎧" },
  { title: "Linen Throw", price: "$58", description: "Breathable linen blend in four earthy tones.", badge: "Limited", emoji: "🧣" },
  { title: "Desk Lamp", price: "$45", description: "Adjustable warm LED with touch dimmer.", badge: "New", emoji: "💡" },
];

function collectDescendants(model: AppModel, nodeId: string): string[] {
  const node = model.components[nodeId];
  if (!node) return [];
  const ids: string[] = [];
  for (const childId of node.children) {
    ids.push(...collectDescendants(model, childId));
    ids.push(childId);
  }
  return ids;
}

function clearPageChanges(model: AppModel, pageId: string): Change[] {
  const page = model.pages.find((p) => p.id === pageId);
  if (!page) return [];
  const root = model.components[page.rootId];
  if (!root) return [];
  const toDelete = [...root.children].flatMap((id) => [id, ...collectDescendants(model, id)]);
  return toDelete.map((nodeId) => ({ type: "deleteNode" as const, nodeId }));
}

function navLinks(pages: Array<{ title: string; path: string }>): string[] {
  return pages.map((p) => p.title);
}

function navPagePaths(pages: Array<{ title: string; path: string }>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of pages) map[p.title] = p.path;
  return map;
}

type PageDef = { title: string; path: string };

function isAdditivePrompt(prompt?: string): boolean {
  if (!prompt) return false;
  return (
    /\b(?:add|create|make|build)\s+(?:a\s+)?(?:new\s+)?page\b/i.test(prompt) ||
    /\b(?:add|create).*\b(?:nav|navbar|menu|navigation)\b/i.test(prompt)
  );
}

function mergePageDefs(model: AppModel, blueprint: AppBlueprint): PageDef[] {
  const defs: PageDef[] = model.pages.map((p) => ({ title: p.title, path: p.path }));
  for (const page of blueprint.pages) {
    if (!defs.some((d) => d.path === page.path)) {
      defs.push({ title: page.title, path: page.path });
    }
  }
  return defs;
}

function navbarSyncChanges(model: AppModel, pages: PageDef[]): Change[] {
  const links = navLinks(pages);
  const linkPaths = navPagePaths(pages);
  const changes: Change[] = [];
  for (const node of Object.values(model.components)) {
    if (node.type !== "Navbar") continue;
    changes.push({ type: "setProp", nodeId: node.id, key: "links", value: links });
    changes.push({ type: "setProp", nodeId: node.id, key: "linkPaths", value: linkPaths });
  }
  return changes;
}

function addNavbar(
  changes: Change[],
  ctx: { pageId: string; rootId: string; appName: string; pages: Array<{ title: string; path: string }>; prefix: string },
): string {
  const navId = uid(`nav-${ctx.prefix}`, 1);
  const nav: ComponentNode = {
    id: navId,
    type: "Navbar",
    props: {
      title: ctx.appName,
      links: navLinks(ctx.pages),
      linkPaths: navPagePaths(ctx.pages),
    },
    layout: { x: 0, y: 0, w: 12, h: 1 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: nav, parentId: ctx.rootId });
  return navId;
}

function addFooter(
  changes: Change[],
  ctx: { pageId: string; rootId: string; appName: string; prefix: string; y: number },
): void {
  const footerId = uid(`footer-${ctx.prefix}`, 1);
  const footer: ComponentNode = {
    id: footerId,
    type: "Footer",
    props: {
      title: ctx.appName,
      tagline: `© ${new Date().getFullYear()} ${ctx.appName}. Built with Monora.`,
      links: ["Privacy", "Terms", "Support"],
    },
    layout: { x: 0, y: ctx.y, w: 12, h: 1 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: footer, parentId: ctx.rootId });
}

function addHero(
  changes: Change[],
  ctx: {
    pageId: string;
    rootId: string;
    prefix: string;
    headline: string;
    subtitle: string;
    cta: string;
    secondaryCta: string;
    badge: string;
    y: number;
  },
): void {
  const heroId = uid(`hero-${ctx.prefix}`, 1);
  const hero: ComponentNode = {
    id: heroId,
    type: "Hero",
    props: {
      headline: ctx.headline,
      subtitle: ctx.subtitle,
      cta: ctx.cta,
      secondaryCta: ctx.secondaryCta,
      badge: ctx.badge,
    },
    layout: { x: 0, y: ctx.y, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: hero, parentId: ctx.rootId });
}

function addProductGrid(
  changes: Change[],
  ctx: { pageId: string; parentId: string; prefix: string; title: string; subtitle?: string; count?: number },
): void {
  const sectionId = uid(`section-${ctx.prefix}`, 1);
  const section: ComponentNode = {
    id: sectionId,
    type: "Section",
    props: { title: ctx.title, subtitle: ctx.subtitle ?? "Tap any product to customize — prices and copy are fully editable.", variant: "alt" },
    layout: { x: 0, y: 0, w: 12, h: 3 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: section, parentId: ctx.parentId });

  const gridId = uid(`grid-${ctx.prefix}`, 1);
  const grid: ComponentNode = {
    id: gridId,
    type: "Grid",
    props: { columns: 3 },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: grid, parentId: sectionId });

  const count = ctx.count ?? 6;
  for (let i = 0; i < count; i++) {
    const product = SAMPLE_PRODUCTS[i % SAMPLE_PRODUCTS.length]!;
    const cardId = uid(`product-${ctx.prefix}`, i + 1);
    const card: ComponentNode = {
      id: cardId,
      type: "ProductCard",
      props: {
        title: product.title,
        price: product.price,
        description: product.description,
        badge: product.badge,
        emoji: product.emoji,
        cta: "Add to cart",
      },
      layout: { x: i % 3, y: Math.floor(i / 3), w: 4, h: 1 },
      children: [],
    };
    changes.push({ type: "addComponent", pageId: ctx.pageId, component: card, parentId: gridId });
  }
}

function addOrderTable(changes: Change[], ctx: { pageId: string; parentId: string; prefix: string; title: string }): void {
  const sectionId = uid(`orders-${ctx.prefix}`, 1);
  const section: ComponentNode = {
    id: sectionId,
    type: "Section",
    props: { title: ctx.title, subtitle: "Recent orders with live fulfillment status." },
    layout: { x: 0, y: 0, w: 12, h: 3 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: section, parentId: ctx.parentId });

  const tableId = uid(`table-${ctx.prefix}`, 1);
  const table: ComponentNode = {
    id: tableId,
    type: "Table",
    props: {
      title: "Recent orders",
      columns: ["Order", "Customer", "Total", "Status", "Ship date"],
      rows: [
        ["#1042", "Jamie L.", "$218.00", "Shipped", "Jun 26"],
        ["#1041", "Alex M.", "$89.00", "Processing", "Jun 27"],
        ["#1040", "Sam K.", "$156.50", "Delivered", "Jun 24"],
        ["#1039", "Taylor R.", "$45.00", "Shipped", "Jun 25"],
      ],
    },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: table, parentId: sectionId });
}

function addCheckoutForm(changes: Change[], ctx: { pageId: string; parentId: string; prefix: string }): void {
  const sectionId = uid(`checkout-${ctx.prefix}`, 1);
  const section: ComponentNode = {
    id: sectionId,
    type: "Section",
    props: { title: "Checkout", subtitle: "Complete your order — demo form, no real payment." },
    layout: { x: 0, y: 0, w: 12, h: 3 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: section, parentId: ctx.parentId });

  const formId = uid(`form-${ctx.prefix}`, 1);
  const form: ComponentNode = {
    id: formId,
    type: "Form",
    props: {
      title: "Order summary — $218.00",
      subtitle: "2 items · Free shipping",
      fields: [
        { name: "email", label: "Email", type: "email" },
        { name: "address", label: "Shipping address", type: "text" },
        { name: "city", label: "City", type: "text" },
        { name: "card", label: "Card number", type: "text" },
      ],
      submitLabel: "Place order",
    },
    layout: { x: 0, y: 0, w: 6, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: form, parentId: sectionId });
}

function addStats(changes: Change[], ctx: { pageId: string; parentId: string; prefix: string; stats: Array<{ stat: string; label: string; title: string }> }): void {
  const statsId = uid(`stats-${ctx.prefix}`, 1);
  const statsSection: ComponentNode = {
    id: statsId,
    type: "Section",
    props: { title: "By the numbers", variant: "alt" },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: statsSection, parentId: ctx.parentId });

  const gridId = uid(`stat-grid-${ctx.prefix}`, 1);
  const grid: ComponentNode = {
    id: gridId,
    type: "Grid",
    props: { columns: 3 },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: grid, parentId: statsId });

  for (const [gi, item] of ctx.stats.entries()) {
    const cardId = uid(`stat-${ctx.prefix}`, gi + 1);
    const card: ComponentNode = {
      id: cardId,
      type: "Text",
      props: { content: item.title, stat: item.stat, statLabel: item.label, card: true },
      layout: { x: gi, y: 0, w: 4, h: 1 },
      children: [],
    };
    changes.push({ type: "addComponent", pageId: ctx.pageId, component: card, parentId: gridId });
  }
}

function addFeatureGrid(
  changes: Change[],
  ctx: { pageId: string; parentId: string; prefix: string; sections: string[]; sectionsMeta: LayoutIntent["sections"] },
): void {
  const featuresId = uid(`features-${ctx.prefix}`, 1);
  const featuresSection: ComponentNode = {
    id: featuresId,
    type: "Section",
    props: { title: "Why teams choose us", subtitle: "Everything you need in one polished workspace.", variant: "alt" },
    layout: { x: 0, y: 0, w: 12, h: 3 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: featuresSection, parentId: ctx.parentId });

  const gridId = uid(`feature-grid-${ctx.prefix}`, 1);
  const grid: ComponentNode = {
    id: gridId,
    type: "Grid",
    props: { columns: 3 },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: grid, parentId: featuresId });

  for (const [fi, section] of ctx.sections.slice(0, 3).entries()) {
    const meta = ctx.sectionsMeta.find((s) => s.name === section);
    const cardId = uid(`feature-${ctx.prefix}`, fi + 1);
    const card: ComponentNode = {
      id: cardId,
      type: "FeatureCard",
      props: {
        icon: FEATURE_ICONS[fi % FEATURE_ICONS.length],
        title: section,
        description: meta?.purpose ?? `${section} — built for your workflow.`,
        cta: "Learn more",
      },
      layout: { x: fi, y: 0, w: 4, h: 1 },
      children: [],
    };
    changes.push({ type: "addComponent", pageId: ctx.pageId, component: card, parentId: gridId });
  }
}

function addGenericSection(
  changes: Change[],
  ctx: {
    pageId: string;
    parentId: string;
    prefix: string;
    section: string;
    meta?: LayoutIntent["sections"][number];
    domain: string;
  },
): void {
  const lower = ctx.section.toLowerCase();
  const sectionId = uid(`section-${ctx.prefix}`, 1);
  const sectionNode: ComponentNode = {
    id: sectionId,
    type: "Section",
    props: { title: ctx.section, subtitle: ctx.meta?.purpose ?? `${ctx.section} — tailored to your needs.` },
    layout: { x: 0, y: 0, w: 12, h: 2 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: sectionNode, parentId: ctx.parentId });

  if (ctx.meta?.layout === "grid" || /product|catalog|portfolio|dashboard|metric|feature|grid/i.test(lower)) {
    if (ctx.domain === "ecommerce" || /product|catalog|shop/i.test(lower)) {
      addProductGrid(changes, { pageId: ctx.pageId, parentId: sectionId, prefix: `${ctx.prefix}-pg`, title: ctx.section, count: 3 });
      return;
    }
    addFeatureGrid(changes, { pageId: ctx.pageId, parentId: sectionId, prefix: `${ctx.prefix}-fg`, sections: [ctx.section], sectionsMeta: ctx.meta ? [ctx.meta] : [] });
    return;
  }

  if (ctx.meta?.layout === "table" || /table|team|list|order|record|transaction|deploy/i.test(lower)) {
    const isOrders = /order/i.test(lower);
    const tableId = uid(`table-${ctx.prefix}`, 1);
    const table: ComponentNode = {
      id: tableId,
      type: "Table",
      props: isOrders
        ? {
            title: `${ctx.section} overview`,
            columns: ["Order", "Customer", "Total", "Status"],
            rows: [
              ["#1042", "Jamie L.", "$218", "Shipped"],
              ["#1041", "Alex M.", "$89", "Processing"],
            ],
          }
        : {
            title: `${ctx.section} overview`,
            columns: ["Name", "Role", "Status", "Updated"],
            rows: [
              ["Alex Kim", "Engineering", "Active", "2h ago"],
              ["Sam Rivera", "Design", "Active", "1d ago"],
              ["Jordan Lee", "Product", "Away", "3d ago"],
            ],
          },
      layout: { x: 0, y: 0, w: 12, h: 2 },
      children: [],
    };
    changes.push({ type: "addComponent", pageId: ctx.pageId, component: table, parentId: sectionId });
    return;
  }

  if (ctx.meta?.layout === "form" || /form|book|contact|checkout|cart|request|alert/i.test(lower)) {
    const isCheckout = /checkout|cart|payment/i.test(lower);
    const formId = uid(`form-${ctx.prefix}`, 1);
    const form: ComponentNode = {
      id: formId,
      type: "Form",
      props: isCheckout
        ? {
            title: ctx.section,
            subtitle: "Complete your order",
            fields: [
              { name: "email", label: "Email", type: "email" },
              { name: "address", label: "Address", type: "text" },
              { name: "card", label: "Card", type: "text" },
            ],
            submitLabel: "Place order",
          }
        : {
            title: ctx.section,
            subtitle: "Fill in the details — we'll handle the rest.",
            fields: [
              { name: "name", label: "Full name", type: "text" },
              { name: "email", label: "Email", type: "email" },
              { name: "date", label: "Date", type: "date" },
            ],
            submitLabel: /book/i.test(lower) ? "Book now" : "Submit",
          },
      layout: { x: 0, y: 0, w: 6, h: 2 },
      children: [],
    };
    changes.push({ type: "addComponent", pageId: ctx.pageId, component: form, parentId: sectionId });
    return;
  }

  const textId = uid(`text-${ctx.prefix}`, 1);
  const text: ComponentNode = {
    id: textId,
    type: "Text",
    props: { content: ctx.meta?.purpose ?? `${ctx.section} — purpose-built for your workflow.`, lead: true },
    layout: { x: 0, y: 0, w: 12, h: 1 },
    children: [],
  };
  changes.push({ type: "addComponent", pageId: ctx.pageId, component: text, parentId: sectionId });
}

function buildEcommercePage(
  changes: Change[],
  page: AppBlueprint["pages"][number],
  ctx: {
    pageId: string;
    rootId: string;
    appName: string;
    allPages: Array<{ title: string; path: string }>;
    analyzed: AnalyzedPrompt;
    prefix: string;
    sectionsMeta: LayoutIntent["sections"];
  },
): void {
  const path = page.path.toLowerCase();
  addNavbar(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, pages: ctx.allPages, prefix: ctx.prefix });

  if (path === "/products" || path.includes("shop") || path.includes("product")) {
    addProductGrid(changes, {
      pageId: ctx.pageId,
      parentId: ctx.rootId,
      prefix: ctx.prefix,
      title: "All products",
      subtitle: "Browse our full catalog — double-click any text to edit.",
      count: 6,
    });
    addFooter(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, prefix: ctx.prefix, y: 10 });
    return;
  }

  if (path === "/orders" || path.includes("order")) {
    addOrderTable(changes, { pageId: ctx.pageId, parentId: ctx.rootId, prefix: ctx.prefix, title: "Your orders" });
    addFooter(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, prefix: ctx.prefix, y: 8 });
    return;
  }

  if (path === "/checkout" || path.includes("checkout") || path.includes("cart")) {
    addCheckoutForm(changes, { pageId: ctx.pageId, parentId: ctx.rootId, prefix: ctx.prefix });
    addFooter(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, prefix: ctx.prefix, y: 8 });
    return;
  }

  // Home page
  addHero(changes, {
    pageId: ctx.pageId,
    rootId: ctx.rootId,
    prefix: ctx.prefix,
    headline: ctx.analyzed.heroHeadline,
    subtitle: ctx.analyzed.heroSubtitle,
    cta: ctx.analyzed.cta,
    secondaryCta: ctx.analyzed.secondaryCta,
    badge: ctx.analyzed.badge,
    y: 1,
  });
  addProductGrid(changes, {
    pageId: ctx.pageId,
    parentId: ctx.rootId,
    prefix: `${ctx.prefix}-featured`,
    title: "Featured products",
    subtitle: "Hand-picked bestsellers — add to cart and checkout in seconds.",
    count: 3,
  });
  addStats(changes, {
    pageId: ctx.pageId,
    parentId: ctx.rootId,
    prefix: ctx.prefix,
    stats: [
      { stat: "2.4k", label: "orders this month", title: "Growing every week" },
      { stat: "4.9★", label: "average rating", title: "Customers love us" },
      { stat: "24h", label: "fast shipping", title: "Delivered quickly" },
    ],
  });
  addFooter(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, prefix: ctx.prefix, y: 12 });
}

function buildDefaultPage(
  changes: Change[],
  page: AppBlueprint["pages"][number],
  ctx: {
    pageId: string;
    rootId: string;
    appName: string;
    allPages: Array<{ title: string; path: string }>;
    analyzed: AnalyzedPrompt;
    prefix: string;
    sectionsMeta: LayoutIntent["sections"];
    domain: string;
  },
): void {
  addNavbar(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, pages: ctx.allPages, prefix: ctx.prefix });

  addHero(changes, {
    pageId: ctx.pageId,
    rootId: ctx.rootId,
    prefix: ctx.prefix,
    headline: page.path === "/" ? ctx.analyzed.heroHeadline : page.title,
    subtitle: ctx.analyzed.heroSubtitle,
    cta: ctx.analyzed.cta,
    secondaryCta: ctx.analyzed.secondaryCta,
    badge: ctx.analyzed.badge,
    y: 1,
  });

  const pageSections = page.sections.length > 0 ? page.sections : ctx.sectionsMeta.map((s) => s.name).slice(0, 4);

  if (page.path === "/" && pageSections.length >= 2) {
    addFeatureGrid(changes, {
      pageId: ctx.pageId,
      parentId: ctx.rootId,
      prefix: ctx.prefix,
      sections: pageSections,
      sectionsMeta: ctx.sectionsMeta,
    });
  }

  for (const [si, section] of pageSections.entries()) {
    if (page.path === "/" && si < 3) continue;
    const meta = ctx.sectionsMeta.find((s) => s.name === section);
    addGenericSection(changes, {
      pageId: ctx.pageId,
      parentId: ctx.rootId,
      prefix: `${ctx.prefix}-s${si}`,
      section,
      meta,
      domain: ctx.domain,
    });
  }

  if (page.path === "/") {
    addStats(changes, {
      pageId: ctx.pageId,
      parentId: ctx.rootId,
      prefix: ctx.prefix,
      stats: [
        { stat: "98%", label: "uptime", title: "Reliability you can trust" },
        { stat: "2.4k", label: "active users", title: "Growing every week" },
        { stat: "<50ms", label: "p95 latency", title: "Blazing fast" },
      ],
    });
  }

  addFooter(changes, { pageId: ctx.pageId, rootId: ctx.rootId, appName: ctx.appName, prefix: ctx.prefix, y: 20 });
}

type PageBuildPlan = {
  def: AppBlueprint["pages"][number];
  pageId: string;
  rootId: string;
};

function planIncrementalPages(
  model: AppModel,
  blueprint: AppBlueprint,
  additive: boolean,
  userPrompt?: string,
): { plans: PageBuildPlan[]; setupChanges: Change[] } {
  const existingByPath = new Map(model.pages.map((p) => [p.path, p]));
  const setupChanges: Change[] = [];
  const plans: PageBuildPlan[] = [];
  let newPageCount = 0;

  const defs = additive
    ? blueprint.pages.filter((def) => !existingByPath.has(def.path))
    : blueprint.pages;

  for (const def of defs) {
    const existing = existingByPath.get(def.path);
    if (existing) {
      if (additive && isAdditivePrompt(userPrompt)) {
        continue;
      }
      setupChanges.push(...clearPageChanges(model, existing.id));
      plans.push({ def, pageId: existing.id, rootId: existing.rootId });
      continue;
    }

    newPageCount += 1;
    const pageId = uid("page", model.pages.length + newPageCount);
    const rootId = uid("root", model.pages.length + newPageCount);
    setupChanges.push({ type: "addPage", path: def.path, title: def.title, pageId, rootId });
    plans.push({ def, pageId, rootId });
  }

  return { plans, setupChanges };
}

export function blueprintToChanges(
  blueprint: AppBlueprint,
  model: AppModel,
  layoutIntent?: LayoutIntent,
  _userPrompt?: string,
  analyzed?: AnalyzedPrompt,
): Change[] {
  const changes: Change[] = [];
  const appName = layoutIntent?.appName ?? blueprint.pages[0]?.title ?? model.name;
  const sectionsMeta = layoutIntent?.sections ?? [];
  const domain = analyzed?.domain ?? "default";

  const theme = {
    ...blueprint.theme,
    primary: layoutIntent?.colors.primary ?? blueprint.theme.primary,
    background: layoutIntent?.colors.background,
    text: layoutIntent?.colors.text,
    font: blueprint.theme.font || "Inter, system-ui, sans-serif",
    radius: blueprint.theme.radius || "12px",
  };

  const incremental = model.pages.length > 0;
  const additive =
    incremental &&
    (isAdditivePrompt(_userPrompt) ||
      (blueprint.pages.length > 0 &&
        blueprint.pages.every((p) => !model.pages.some((mp) => mp.path === p.path))));

  if (!incremental) {
    changes.push({ type: "setTheme", theme });
    changes.push({ type: "setName", name: appName });
  }

  const allPageDefs = incremental ? mergePageDefs(model, blueprint) : blueprint.pages.map((p) => ({ title: p.title, path: p.path }));

  const incrementalPlan = incremental ? planIncrementalPages(model, blueprint, additive, _userPrompt) : null;
  if (incrementalPlan) {
    changes.push(...incrementalPlan.setupChanges);
  }

  const pagesToBuild = incrementalPlan
    ? incrementalPlan.plans
    : blueprint.pages.map((def, i) => ({
        def,
        pageId: uid("page", i + 1),
        rootId: uid("root", i + 1),
      }));

  for (const [i, { def, pageId, rootId }] of pagesToBuild.entries()) {
    if (!incremental) {
      changes.push({ type: "addPage", path: def.path, title: def.title, pageId, rootId });
    }

    const fallbackAnalyzed: AnalyzedPrompt = {
      appName,
      domain,
      sections: sectionsMeta,
      colors: {
        primary: theme.primary,
        background: theme.background ?? "#f4f6fb",
        text: theme.text ?? "#1a1d26",
      },
      heroHeadline: def.title,
      heroSubtitle: "",
      badge: "",
      cta: "Get started",
      secondaryCta: "Learn more",
      dataModels: [],
      routes: [],
    };

    const ctx = {
      pageId,
      rootId,
      appName,
      allPages: allPageDefs,
      analyzed: analyzed ?? fallbackAnalyzed,
      prefix: `p${i}`,
      sectionsMeta,
      domain,
    };

    if (domain === "ecommerce") {
      buildEcommercePage(changes, def, ctx);
    } else {
      buildDefaultPage(changes, def, ctx);
    }
  }

  for (const modelDef of blueprint.data) {
    if (!model.data.some((d) => d.id === modelDef.id)) {
      changes.push({ type: "addDataModel", model: modelDef });
    }
  }

  for (const route of blueprint.routes) {
    if (!model.api.some((r) => r.id === route.id)) {
      changes.push({ type: "addApiRoute", route });
    }
  }

  if (incremental && (additive || pagesToBuild.length > 0)) {
    const nextPageDefs = mergePageDefs(model, blueprint);
    if (nextPageDefs.length > model.pages.length || additive) {
      changes.push(...navbarSyncChanges(model, nextPageDefs));
    }
  }

  return changes;
}

/** Render one new page TSX — does not touch any existing files. */
export function renderStandalonePageFile(
  page: AppBlueprint["pages"][number],
  opts: {
    siteName: string;
    allPages: Array<{ title: string; path: string }>;
    layoutIntent: LayoutIntent;
    analyzed: AnalyzedPrompt;
    theme: AppModel["theme"];
    domain?: string;
  },
): string {
  const empty = createEmptyAppModel("temp", opts.siteName);
  empty.theme = { ...empty.theme, ...opts.theme };
  const changes: Change[] = [];
  const pageId = "page-new";
  const rootId = "root-new";
  changes.push({ type: "addPage", path: page.path, title: page.title, pageId, rootId });
  const pageAnalyzed: AnalyzedPrompt = {
    ...opts.analyzed,
    heroHeadline: page.title,
    heroSubtitle: `Everything you need to know about ${page.title}.`,
    appName: opts.siteName,
  };
  buildDefaultPage(changes, page, {
    pageId,
    rootId,
    appName: opts.siteName,
    allPages: opts.allPages,
    analyzed: pageAnalyzed,
    prefix: "new",
    sectionsMeta: opts.layoutIntent.sections,
    domain: opts.domain ?? opts.analyzed.domain ?? "default",
  });
  const model = applyChanges(empty, changes);
  const built = model.pages[0]!;
  return renderPageComponent(model, built);
}
