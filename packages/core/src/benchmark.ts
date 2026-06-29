/** Fixed acceptance criteria so all 4 lanes perform the same semantic work (fair token compare). */
export const BENCHMARK_CREATE_SPEC = {
  appName: "Clay & Fire Ceramics",
  primary: "#b45309",
  background: "#faf8f5",
  text: "#1c1917",
  heroHeadline: "Handmade Ceramics for Everyday Rituals",
  heroSubtitle: "Small-batch stoneware from our studio kiln",
  products: ["Stoneware Mug", "Serving Bowl", "Tall Vase", "Dinner Plate", "Tea Pot", "Planter Pot"],
  aboutCopy:
    "Clay & Fire is a family studio crafting functional ceramics. Each piece is thrown, glazed, and fired by hand.",
} as const;

export const BENCHMARK_CREATE_PROMPT = `Build "${BENCHMARK_CREATE_SPEC.appName}" — an online ceramics shop. Follow this spec EXACTLY (no extra pages, sections, or products):

HOME PAGE (/) ONLY:
• Navbar: title "${BENCHMARK_CREATE_SPEC.appName}", links: Home (/) and About (#about)
• Hero: headline "${BENCHMARK_CREATE_SPEC.heroHeadline}", subtitle "${BENCHMARK_CREATE_SPEC.heroSubtitle}", CTA "Shop Collection"
• Product grid: EXACTLY 6 ProductCards named — ${BENCHMARK_CREATE_SPEC.products.map((p) => `"${p}"`).join(", ")} (each needs a price)
• About section (#about): "${BENCHMARK_CREATE_SPEC.aboutCopy}"
• Footer with copyright

THEME (use exactly):
• primary ${BENCHMARK_CREATE_SPEC.primary}
• background ${BENCHMARK_CREATE_SPEC.background}
• text ${BENCHMARK_CREATE_SPEC.text}

ACCEPTANCE (all benchmark lanes must match):
• 1 route: /
• 6 products with exact names above
• No checkout, cart, blog, contact form, or extra routes
• No extra sections beyond navbar, hero, products, about, footer`;

export const BENCHMARK_EDIT_SPEC = {
  primary: "#16a34a",
  darkMode: true,
} as const;

export const BENCHMARK_EDIT_PROMPT = `Apply ONLY these two theme changes — no other edits:
1. setTheme: primary color ${BENCHMARK_EDIT_SPEC.primary} (green)
2. setTheme: darkMode ${BENCHMARK_EDIT_SPEC.darkMode} (navbar dark/light toggle)

ACCEPTANCE (all benchmark lanes must match):
• changes[] length = 2, both type "setTheme"
• No copy, layout, route, or component changes
• Do NOT change copy, add pages, add/remove components, or edit navbar links`;

export type BenchmarkProvider = "cerebras" | "modal";

export type BenchmarkLaneId =
  | "cerebras-appmodel"
  | "cerebras-memory-appmodel"
  | "modal-appmodel"
  | "modal-memory-appmodel";

export const BENCHMARK_LANES: Array<{
  id: BenchmarkLaneId;
  provider: BenchmarkProvider;
  memory: boolean;
  label: string;
}> = [
  { id: "cerebras-appmodel", provider: "cerebras", memory: false, label: "Cerebras without Monora" },
  {
    id: "cerebras-memory-appmodel",
    provider: "cerebras",
    memory: true,
    label: "Cerebras with Monora",
  },
  { id: "modal-appmodel", provider: "modal", memory: false, label: "Modal (GPU) without Monora" },
  {
    id: "modal-memory-appmodel",
    provider: "modal",
    memory: true,
    label: "Modal (GPU) with Monora",
  },
];

export type BenchmarkPhaseMetric = {
  name: string;
  latencyMs: number;
  totalTokens?: number;
};

export type BenchmarkLaneResult = {
  laneId: BenchmarkLaneId;
  label: string;
  html: string | null;
  latencyMs: number;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  phases: BenchmarkPhaseMetric[];
  memory?: {
    source: "memory" | "full" | "heuristic";
    matchedComponents?: number;
    totalComponents?: number;
    selectedFiles?: number;
    totalFiles?: number;
    indexedNodes?: number;
    latencyMs?: number;
  };
  error?: string;
};

export type BenchmarkRunResult = {
  sessionId: string;
  phase: "create" | "edit";
  createPrompt: string;
  editPrompt: string;
  lanes: BenchmarkLaneResult[];
  startedAt: string;
  finishedAt: string;
};
