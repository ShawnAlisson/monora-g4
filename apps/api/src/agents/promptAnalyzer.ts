import { AppBlueprintSchema, LayoutIntentSchema, type AppBlueprint, type LayoutIntent } from "@monora/core";
import { extractAddPageTarget } from "./promptEdits.js";

type AnalyzedPrompt = {
  appName: string;
  domain: string;
  sections: LayoutIntent["sections"];
  colors: LayoutIntent["colors"];
  heroHeadline: string;
  heroSubtitle: string;
  badge: string;
  cta: string;
  secondaryCta: string;
  dataModels: AppBlueprint["data"];
  routes: AppBlueprint["routes"];
};

const DOMAIN_PALETTES: Record<string, LayoutIntent["colors"]> = {
  hr: { primary: "#6366f1", background: "#f8f7ff", text: "#1e1b4b" },
  health: { primary: "#0d9488", background: "#f0fdfa", text: "#134e4a" },
  finance: { primary: "#2563eb", background: "#eff6ff", text: "#1e3a5f" },
  ecommerce: { primary: "#ea580c", background: "#fff7ed", text: "#431407" },
  analytics: { primary: "#7c3aed", background: "#f5f3ff", text: "#2e1065" },
  devtools: { primary: "#0891b2", background: "#ecfeff", text: "#164e63" },
  default: { primary: "#4f46e5", background: "#f4f6fb", text: "#1a1d26" },
};

const SECTION_TEMPLATES: Record<string, Array<{ name: string; purpose: string; layout: string }>> = {
  hr: [
    { name: "Team Directory", purpose: "Searchable employee profiles with roles, departments, and contact info.", layout: "table" },
    { name: "Time Off", purpose: "Request PTO, view balances, and see team availability on a shared calendar.", layout: "form" },
    { name: "Onboarding", purpose: "Track new hire tasks, documents, and first-week milestones.", layout: "grid" },
    { name: "Performance", purpose: "Goals, reviews, and feedback cycles in one place.", layout: "table" },
  ],
  health: [
    { name: "Appointments", purpose: "Book, reschedule, and manage patient visits with real-time availability.", layout: "form" },
    { name: "Patient Records", purpose: "Secure access to history, notes, and care plans.", layout: "table" },
    { name: "Care Team", purpose: "Coordinate providers, nurses, and specialists.", layout: "table" },
  ],
  finance: [
    { name: "Portfolio", purpose: "Holdings, allocation, and performance at a glance.", layout: "grid" },
    { name: "Transactions", purpose: "Filterable ledger with categories and export.", layout: "table" },
    { name: "Budget Planner", purpose: "Set targets and track spend against goals.", layout: "form" },
  ],
  ecommerce: [
    { name: "Featured Products", purpose: "Curated bestsellers and new arrivals.", layout: "grid" },
    { name: "Product Catalog", purpose: "Browse inventory with filters, variants, and live stock.", layout: "grid" },
    { name: "Orders", purpose: "Track shipments, returns, and fulfillment status.", layout: "table" },
    { name: "Checkout", purpose: "Fast cart flow with saved addresses and payment methods.", layout: "form" },
  ],
  analytics: [
    { name: "Live Dashboard", purpose: "KPIs, funnels, and trend charts updated in real time.", layout: "grid" },
    { name: "Reports", purpose: "Scheduled exports and shareable snapshots for stakeholders.", layout: "table" },
    { name: "Alerts", purpose: "Threshold rules and anomaly detection notifications.", layout: "form" },
  ],
  devtools: [
    { name: "API Console", purpose: "Test endpoints, inspect payloads, and debug integrations.", layout: "form" },
    { name: "Deployments", purpose: "Release history, rollbacks, and environment status.", layout: "table" },
    { name: "Usage Metrics", purpose: "Requests, latency, and error rates per service.", layout: "grid" },
  ],
  default: [
    { name: "Overview", purpose: "Your command center — key metrics and quick actions front and center.", layout: "grid" },
    { name: "Workspace", purpose: "Collaborate on projects with tasks, files, and comments.", layout: "table" },
    { name: "Settings", purpose: "Configure preferences, integrations, and team access.", layout: "form" },
    { name: "Insights", purpose: "Trends and recommendations powered by your data.", layout: "grid" },
  ],
};

function detectDomain(prompt: string): string {
  const p = prompt.toLowerCase();
  if (/\b(hr|human resources|hiring|employee|pto|onboarding|recruiting)\b/.test(p)) return "hr";
  if (/\b(health|medical|patient|clinic|hospital|doctor|appointment)\b/.test(p)) return "health";
  if (/\b(finance|banking|invest|portfolio|budget|invoice|payment)\b/.test(p)) return "finance";
  if (/\b(shop|store|ecommerce|e-commerce|product|cart|retail|online shop)\b/.test(p)) return "ecommerce";
  if (/\b(analytics|dashboard|metrics|kpi|chart|reporting|data)\b/.test(p)) return "analytics";
  if (/\b(api|developer|devtool|deploy|sdk|integration)\b/.test(p)) return "devtools";
  return "default";
}

function extractAppName(prompt: string): string {
  const quoted = prompt.match(/["']([^"']{3,48})["']/);
  if (quoted) return quoted[1]!;

  const called = prompt.match(/\bcalled\s+([A-Za-z][A-Za-z0-9\s-]{2,32})/i);
  if (called) return called[1]!.trim();

  const build = prompt.match(
    /\b(?:build|create|make|design)\s+(?:an?\s+)?([A-Za-z][A-Za-z0-9\s-]{2,36}?)(?:\s+(?:app|tool|platform|site|dashboard|shop|store|with|for|that|to)\b|$)/i,
  );
  if (build) {
    const name = build[1]!.trim().replace(/\s+(app|tool|platform|site|dashboard|shop|store)$/i, "");
    if (name.length >= 3) return name.charAt(0).toUpperCase() + name.slice(1);
  }

  const domain = detectDomain(prompt);
  const defaults: Record<string, string> = {
    hr: "PeopleHub",
    health: "CareFlow",
    finance: "LedgerPro",
    ecommerce: "ShopWave",
    analytics: "PulseMetrics",
    devtools: "DevStack",
    default: "My App",
  };
  return defaults[domain] ?? "My App";
}

function extractCustomSections(prompt: string): LayoutIntent["sections"] {
  const sections: LayoutIntent["sections"] = [];
  const withMatch = prompt.match(/\bwith\s+([^.!?]+)/i);
  if (!withMatch) return sections;

  const chunk = withMatch[1]!;
  const parts = chunk.split(/\s*,\s*|\s+and\s+/i).map((s) => s.trim()).filter(Boolean);

  for (const part of parts) {
    const cleaned = part
      .replace(/^(a|an|the)\s+/i, "")
      .replace(/\s+(view|page|section|module|panel)$/i, "")
      .trim();
    if (cleaned.length < 3 || cleaned.length > 48) continue;
    const name = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    const lower = name.toLowerCase();
    let layout = "grid";
    if (/calendar|book|form|contact|request|submit|checkout|cart/.test(lower)) layout = "form";
    if (/table|list|directory|team|order|log|record/.test(lower)) layout = "table";
    sections.push({
      name,
      purpose: `Dedicated ${name.toLowerCase()} — tailored to your workflow from the prompt.`,
      layout,
    });
  }
  return sections;
}

function buildDataModels(domain: string, appName: string): AppBlueprint["data"] {
  const models: AppBlueprint["data"] = [];
  if (domain === "hr") {
    models.push({
      id: "employee",
      name: "Employee",
      fields: [
        { name: "name", type: "string" },
        { name: "department", type: "string" },
        { name: "role", type: "string" },
        { name: "startDate", type: "date" },
      ],
    });
  }
  if (domain === "ecommerce") {
    models.push({
      id: "product",
      name: "Product",
      fields: [
        { name: "title", type: "string" },
        { name: "price", type: "number" },
        { name: "inStock", type: "boolean" },
      ],
    });
    models.push({
      id: "order",
      name: "Order",
      fields: [
        { name: "orderId", type: "string" },
        { name: "customer", type: "string" },
        { name: "total", type: "number" },
        { name: "status", type: "string" },
      ],
    });
  }
  if (domain === "analytics" || domain === "devtools") {
    models.push({
      id: "event",
      name: "Event",
      fields: [
        { name: "name", type: "string" },
        { name: "count", type: "number" },
        { name: "timestamp", type: "date" },
      ],
    });
  }
  void appName;
  return models;
}

function buildRoutes(domain: string): AppBlueprint["routes"] {
  if (domain === "ecommerce") {
    return [
      { id: "list-products", method: "GET", path: "/api/products", handler: "listProducts" },
      { id: "get-product", method: "GET", path: "/api/products/:id", handler: "getProduct" },
      { id: "create-order", method: "POST", path: "/api/orders", handler: "createOrder" },
      { id: "list-orders", method: "GET", path: "/api/orders", handler: "listOrders" },
    ];
  }
  const routes: AppBlueprint["routes"] = [
    { id: "list-items", method: "GET", path: "/api/items", handler: "listItems" },
    { id: "create-item", method: "POST", path: "/api/items", handler: "createItem" },
  ];
  if (domain === "hr") {
    routes.push({ id: "list-employees", method: "GET", path: "/api/employees", handler: "listEmployees" });
  }
  return routes;
}

function domainHeroCopy(domain: string, appName: string, prompt: string): {
  heroHeadline: string;
  heroSubtitle: string;
  badge: string;
  cta: string;
  secondaryCta: string;
} {
  switch (domain) {
    case "ecommerce":
      return {
        heroHeadline: `${appName} — shop the collection`,
        heroSubtitle: "Curated products, fast checkout, and real-time order tracking. Everything you need to sell online.",
        badge: "Free shipping over $50",
        cta: "Browse products",
        secondaryCta: "View cart",
      };
    case "hr":
      return {
        heroHeadline: `${appName} for modern teams`,
        heroSubtitle: "Directory, time off, onboarding, and performance — one HR workspace your people will love.",
        badge: "People-first",
        cta: "Open directory",
        secondaryCta: "Request time off",
      };
    case "health":
      return {
        heroHeadline: `${appName} patient care`,
        heroSubtitle: "Appointments, records, and care coordination in a secure, intuitive clinical workspace.",
        badge: "HIPAA-ready",
        cta: "Book appointment",
        secondaryCta: "View records",
      };
    case "analytics":
      return {
        heroHeadline: `${appName} live insights`,
        heroSubtitle: "Dashboards, reports, and alerts — see what matters before it becomes a problem.",
        badge: "Real-time data",
        cta: "Open dashboard",
        secondaryCta: "View reports",
      };
    default:
      return {
        heroHeadline: `${appName} — built for how you work`,
        heroSubtitle:
          prompt.length > 40 && prompt.length <= 200
            ? prompt
            : `${appName} brings your workflow together in one polished, editable workspace.`,
        badge: "Now in beta",
        cta: "Get started",
        secondaryCta: "See demo",
      };
  }
}

function buildPages(domain: string, appName: string, sections: LayoutIntent["sections"]): AppBlueprint["pages"] {
  const sectionNames = sections.map((s) => s.name);

  if (domain === "ecommerce") {
    return [
      { path: "/", title: "Home", sections: ["Featured Products", ...sectionNames.filter((n) => !/featured/i.test(n)).slice(0, 2)] },
      { path: "/products", title: "Shop", sections: ["Product Catalog"] },
      { path: "/orders", title: "Orders", sections: ["Orders"] },
      { path: "/checkout", title: "Checkout", sections: ["Checkout"] },
    ];
  }

  if (domain === "hr") {
    return [
      { path: "/", title: "Dashboard", sections: sectionNames.slice(0, 3) },
      { path: "/team", title: "Team", sections: ["Team Directory", "Onboarding"] },
    ];
  }

  if (domain === "analytics") {
    return [
      { path: "/", title: "Overview", sections: sectionNames.slice(0, 3) },
      { path: "/reports", title: "Reports", sections: ["Reports", "Alerts"] },
    ];
  }

  return [{ path: "/", title: appName, sections: sectionNames }];
}

export function analyzePrompt(prompt: string): AnalyzedPrompt {
  const domain = detectDomain(prompt);
  const appName = extractAppName(prompt);
  const customSections = extractCustomSections(prompt);
  const templateSections = SECTION_TEMPLATES[domain] ?? SECTION_TEMPLATES.default;
  const sections =
    customSections.length >= 2
      ? [...customSections, ...templateSections.filter((t) => !customSections.some((c) => c.name === t.name))].slice(0, 6)
      : templateSections;

  const colors = { ...(DOMAIN_PALETTES[domain] ?? DOMAIN_PALETTES.default) };
  const colorMatch = prompt.match(/#([0-9a-fA-F]{6})\b/);
  if (colorMatch) colors.primary = `#${colorMatch[1]}`;

  const hero = domainHeroCopy(domain, appName, prompt);

  return {
    appName,
    domain,
    sections,
    colors,
    ...hero,
    dataModels: buildDataModels(domain, appName),
    routes: buildRoutes(domain),
  };
}

export function analyzedToLayoutIntent(analyzed: AnalyzedPrompt): LayoutIntent {
  return {
    appName: analyzed.appName,
    sections: analyzed.sections,
    colors: analyzed.colors,
    hierarchy: ["navbar", "hero", "features", ...analyzed.sections.map((s) => s.name.toLowerCase()), "footer"],
  };
}

export function analyzedToBlueprint(analyzed: AnalyzedPrompt): AppBlueprint {
  return {
    pages: buildPages(analyzed.domain, analyzed.appName, analyzed.sections),
    data: analyzed.dataModels,
    routes: analyzed.routes,
    theme: {
      primary: analyzed.colors.primary,
      font: "Inter, system-ui, sans-serif",
      radius: "12px",
      background: analyzed.colors.background,
      text: analyzed.colors.text,
    },
  };
}

/** Fill missing LLM fields from local analysis before Zod parse (needed for Modal json_object mode). */
export function coerceLayoutIntent(raw: unknown, local: LayoutIntent): LayoutIntent {
  const partial =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Partial<LayoutIntent>) : {};

  return LayoutIntentSchema.parse({
    appName:
      typeof partial.appName === "string" && partial.appName.trim() ? partial.appName : local.appName,
    sections:
      Array.isArray(partial.sections) && partial.sections.length > 0
        ? partial.sections.map((s, i) => ({
            name: (s as { name?: string })?.name || local.sections[i]?.name || `Section ${i + 1}`,
            purpose:
              (s as { purpose?: string })?.purpose ||
              local.sections[i]?.purpose ||
              "Content section",
            layout:
              (s as { layout?: string })?.layout || local.sections[i]?.layout || "grid",
          }))
        : local.sections,
    colors: {
      primary: partial.colors?.primary || local.colors.primary,
      background: partial.colors?.background || local.colors.background,
      text: partial.colors?.text || local.colors.text,
    },
    hierarchy:
      Array.isArray(partial.hierarchy) && partial.hierarchy.length > 0
        ? partial.hierarchy.filter((h): h is string => typeof h === "string")
        : local.hierarchy,
  });
}

const BLUEPRINT_FIELD_TYPES = new Set(["string", "number", "boolean", "date"]);

function coerceBlueprintFieldType(raw: unknown): "string" | "number" | "boolean" | "date" {
  if (typeof raw === "string") {
    const lower = raw.toLowerCase();
    if (BLUEPRINT_FIELD_TYPES.has(lower)) {
      return lower as "string" | "number" | "boolean" | "date";
    }
    if (lower === "array" || lower === "object" || lower === "json" || lower === "text") return "string";
    if (lower === "int" || lower === "integer" || lower === "float" || lower === "decimal") return "number";
    if (lower === "bool") return "boolean";
    if (lower === "datetime" || lower === "timestamp") return "date";
  }
  return "string";
}

function sanitizeBlueprintData(raw: unknown, local: AppBlueprint["data"]): AppBlueprint["data"] {
  if (!Array.isArray(raw) || raw.length === 0) return local;

  return raw.map((model, i) => {
    const localModel = local[i] ?? local[0];
    const m = model as { id?: string; name?: string; fields?: unknown[] };
    const fieldsRaw = Array.isArray(m.fields) ? m.fields : (localModel?.fields ?? []);

    const fields = fieldsRaw
      .map((f, fi) => {
        const field = f as { name?: string; type?: unknown };
        const localField = localModel?.fields[fi];
        const name = field.name?.trim() || localField?.name;
        if (!name) return null;
        return {
          name,
          type: coerceBlueprintFieldType(field.type ?? localField?.type),
        };
      })
      .filter((f): f is { name: string; type: "string" | "number" | "boolean" | "date" } => f != null);

    if (fields.length === 0 && localModel) return localModel;

    return {
      id: m.id?.trim() || localModel?.id || `model${i + 1}`,
      name: m.name?.trim() || localModel?.name || `Model ${i + 1}`,
      fields: fields.length > 0 ? fields : [{ name: "name", type: "string" as const }],
    };
  });
}

function sanitizeBlueprintRoutes(
  raw: unknown,
  local: AppBlueprint["routes"],
): AppBlueprint["routes"] {
  if (!Array.isArray(raw) || raw.length === 0) return local;

  return raw.map((r, i) => {
    const route = r as { id?: string; method?: string; path?: string; handler?: string };
    const localRoute = local[i] ?? local[0];
    return {
      id: route.id?.trim() || localRoute?.id || `route${i + 1}`,
      method: route.method?.trim() || localRoute?.method || "GET",
      path: route.path?.trim() || localRoute?.path || "/",
      handler: route.handler?.trim() || localRoute?.handler || "handler",
    };
  });
}

/** Fill missing LLM fields from local blueprint before Zod parse. */
export function coerceAppBlueprint(raw: unknown, local: AppBlueprint): AppBlueprint {
  const partial =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Partial<AppBlueprint>) : {};

  const candidate = {
    pages:
      Array.isArray(partial.pages) && partial.pages.length > 0
        ? partial.pages.map((p, i) => ({
            path: (p as { path?: string })?.path || local.pages[i]?.path || "/",
            title: (p as { title?: string })?.title || local.pages[i]?.title || local.pages[0]!.title,
            sections:
              Array.isArray((p as { sections?: string[] })?.sections) &&
              (p as { sections: string[] }).sections.length > 0
                ? (p as { sections: string[] }).sections.filter((s) => typeof s === "string")
                : (local.pages[i]?.sections ?? local.pages[0]!.sections),
          }))
        : local.pages,
    data: sanitizeBlueprintData(partial.data, local.data),
    routes: sanitizeBlueprintRoutes(partial.routes, local.routes),
    theme: { ...local.theme, ...(partial.theme ?? {}) },
  };

  const parsed = AppBlueprintSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;

  console.warn("[blueprint] coerce fallback to local:", parsed.error.message.slice(0, 200));
  return local;
}

/** Prefer LLM vision output when a sketch/image was analyzed (don't replace with text templates). */
export function preferVisionLayoutIntent(vision: LayoutIntent, local: LayoutIntent): LayoutIntent {
  const hasGoodVision =
    vision.sections.length >= 2 &&
    vision.appName.trim().length >= 3 &&
    !/^(my app|untitled|demo|app|application)$/i.test(vision.appName.trim());

  if (!hasGoodVision) return mergeLayoutIntent(vision, local);

  return {
    appName: vision.appName,
    sections: vision.sections.map((s, i) => ({
      name: s.name || local.sections[i]?.name || `Section ${i + 1}`,
      purpose: s.purpose.length >= 10 ? s.purpose : local.sections[i]?.purpose || s.purpose,
      layout: s.layout || local.sections[i]?.layout || "grid",
    })),
    colors: {
      primary:
        vision.colors.primary?.startsWith("#") && vision.colors.primary.length >= 4
          ? vision.colors.primary
          : local.colors.primary,
      background: vision.colors.background || local.colors.background,
      text: vision.colors.text || local.colors.text,
    },
    hierarchy: vision.hierarchy.length > 2 ? vision.hierarchy : local.hierarchy,
  };
}

/** Sketch mode: trust vision output almost entirely — never substitute generic HR/SaaS templates. */
export function sketchLayoutIntent(vision: LayoutIntent, prompt: string): LayoutIntent {
  const fallbackName = analyzePrompt(prompt).appName;
  const appName =
    vision.appName.trim().length >= 3 &&
    !/^(my app|untitled|demo|app|application)$/i.test(vision.appName.trim())
      ? vision.appName.trim()
      : fallbackName;

  const sections =
    vision.sections.length > 0
      ? vision.sections.map((s, i) => ({
          name: s.name?.trim() || `Section ${i + 1}`,
          purpose: s.purpose?.trim() || `Region ${i + 1} from the sketch`,
          layout: s.layout?.trim() || "grid",
        }))
      : [{ name: "Main content", purpose: "Primary content area from the attached sketch", layout: "grid" }];

  return {
    appName,
    sections,
    colors: {
      primary: vision.colors.primary?.startsWith("#") ? vision.colors.primary : "#2563eb",
      background: vision.colors.background || "#ffffff",
      text: vision.colors.text || "#0f172a",
    },
    hierarchy:
      vision.hierarchy.length > 0
        ? vision.hierarchy
        : ["header", "sidebar", ...sections.map((s) => s.name.toLowerCase())],
  };
}

export function minimalLayoutIntent(prompt: string): LayoutIntent {
  const analyzed = analyzePrompt(prompt);
  return {
    appName: analyzed.appName,
    sections: [],
    colors: analyzed.colors,
    hierarchy: [],
  };
}

/** Prefer local analysis when LLM output looks generic or empty. */
export function mergeLayoutIntent(llm: LayoutIntent, local: LayoutIntent): LayoutIntent {
  const genericName = /^(my app|untitled|demo|app|application)$/i.test(llm.appName.trim());
  const weakSections = llm.sections.length < 2;

  return {
    appName: genericName || llm.appName.length < 3 ? local.appName : llm.appName,
    sections: weakSections ? local.sections : llm.sections.map((s, i) => ({
      ...s,
      purpose: s.purpose.length < 15 && local.sections[i] ? local.sections[i]!.purpose : s.purpose,
      layout: s.layout || local.sections[i]?.layout || "grid",
    })),
    colors: {
      primary: llm.colors.primary.startsWith("#") && llm.colors.primary !== "#3d6fd4"
        ? llm.colors.primary
        : local.colors.primary,
      background: llm.colors.background || local.colors.background,
      text: llm.colors.text || local.colors.text,
    },
    hierarchy: llm.hierarchy.length > 2 ? llm.hierarchy : local.hierarchy,
  };
}

export function mergeBlueprint(llm: AppBlueprint, local: AppBlueprint): AppBlueprint {
  const weakPages =
    llm.pages.length === 0 ||
    llm.pages.every((p) => p.sections.length < 2) ||
    (llm.pages.length === 1 && llm.pages[0]!.sections.length < 3);
  return {
    pages: weakPages ? local.pages : llm.pages.map((p, i) => ({
      ...p,
      path: p.path || local.pages[i]?.path || "/",
      title: p.title || local.pages[i]?.title || local.pages[0]!.title,
      sections: p.sections.length >= 2 ? p.sections : local.pages[i]?.sections ?? local.pages[0]!.sections,
    })),
    data: llm.data.length > 0 ? llm.data : local.data,
    routes: llm.routes.length > 0 ? llm.routes : local.routes,
    theme: { ...local.theme, ...llm.theme, primary: llm.theme.primary || local.theme.primary },
  };
}

/** For edits: use architect new pages only — never fall back to full local site blueprint. */
export function mergeIncrementalBlueprint(
  llm: AppBlueprint,
  prompt: string,
  existingPaths: Set<string>,
): AppBlueprint {
  const fromLlm = llm.pages.filter(
    (p) =>
      p.path &&
      p.path !== "/" &&
      !existingPaths.has(p.path) &&
      p.title &&
      p.sections.length > 0,
  );

  if (fromLlm.length > 0) {
    console.log(`[pipeline] architect returned ${fromLlm.length} new page(s): ${fromLlm.map((p) => p.path).join(", ")}`);
    return { ...llm, pages: fromLlm };
  }

  const inferred = inferPageBlueprintFromPrompt(prompt, existingPaths);
  if (inferred) {
    console.log(`[pipeline] inferred new page from prompt: ${inferred.path} (${inferred.title})`);
    return { ...llm, pages: [inferred] };
  }

  console.warn("[pipeline] no new pages from architect or prompt inference");
  return { ...llm, pages: [] };
}

export function inferPageBlueprintFromPrompt(
  prompt: string,
  existingPaths: Set<string>,
): AppBlueprint["pages"][number] | null {
  const target = extractAddPageTarget(prompt);
  if (!target || existingPaths.has(target.path)) return null;

  const lower = prompt.toLowerCase();
  const sections =
    /contact/.test(lower)
      ? ["Contact Form", "Get in Touch", "Office Location"]
      : /about/.test(lower)
        ? ["Our Story", "Team", "Mission"]
        : /pricing/.test(lower)
          ? ["Plans", "Features", "FAQ"]
          : ["Overview", "Details", "Learn More"];

  return { path: target.path, title: target.title, sections };
}

export type { AnalyzedPrompt };
