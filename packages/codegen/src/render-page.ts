import type { AppModel, ComponentNode } from "@monora/core";
import { escJsx } from "./utils.js";

function renderChildren(model: AppModel, node: ComponentNode, indent: string): string {
  return node.children
    .map((id) => model.components[id])
    .filter(Boolean)
    .map((child) => renderNode(model, child!, indent + "  "))
    .join("\n");
}

function renderNode(model: AppModel, node: ComponentNode, indent = ""): string {
  const props = node.props;
  const children = renderChildren(model, node, indent);

  switch (node.type) {
    case "Navbar": {
      const links = Array.isArray(props.links) ? (props.links as string[]) : [];
      const linkPaths = (props.linkPaths as Record<string, string> | undefined) ?? {};
      const linkItems = links
        .map(
          (l) =>
            `${indent}    <Link href="${escJsx(linkPaths[l] ?? "#")}" className="text-sm font-medium text-muted-foreground hover:text-primary transition-colors">${escJsx(l)}</Link>`,
        )
        .join("\n");
      const themeToggle = model.theme.darkMode ? `${indent}    <ThemeToggle />\n` : "";
      return `${indent}<header className="sticky top-0 z-50 border-b bg-background/80 backdrop-blur-md">
${indent}  <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
${indent}    <Link href="/" className="text-xl font-bold text-primary">${escJsx(props.title ?? model.name)}</Link>
${indent}    <nav className="flex items-center gap-4">${linkItems}
${themeToggle}${indent}    </nav>
${indent}  </div>
${indent}</header>`;
    }

    case "Hero": {
      const ctaBtn =
        props.cta && typeof props.ctaHref === "string" && props.ctaHref
          ? `${indent}      <Button size="lg" variant="secondary" asChild>
${indent}        <Link href="${escJsx(props.ctaHref)}">${escJsx(props.cta)}</Link>
${indent}      </Button>`
          : props.cta
            ? `${indent}      <Button size="lg" variant="secondary">${escJsx(props.cta)}</Button>`
            : "";
      const secondaryBtn = props.secondaryCta
        ? `${indent}      <Button size="lg" variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20">${escJsx(props.secondaryCta)}</Button>`
        : "";
      return `${indent}<section className="relative overflow-hidden bg-gradient-to-br from-primary via-primary/90 to-primary/70 py-24 text-primary-foreground">
${indent}  <div className="relative z-10 mx-auto max-w-7xl px-4 text-center">
${props.badge ? `${indent}    <span className="mb-4 inline-block rounded-full bg-white/20 px-4 py-1 text-xs font-bold uppercase tracking-wider">${escJsx(props.badge)}</span>` : ""}
${indent}    <h1 className="mx-auto max-w-3xl text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">${escJsx(props.headline ?? props.title ?? "Welcome")}</h1>
${indent}    <p className="mx-auto mt-6 max-w-2xl text-lg opacity-90">${escJsx(props.subtitle ?? "")}</p>
${ctaBtn || secondaryBtn ? `${indent}    <div className="mt-8 flex flex-wrap justify-center gap-4">
${ctaBtn}
${secondaryBtn}
${indent}    </div>` : ""}
${indent}  </div>
${indent}</section>`;
    }

    case "Section":
      return `${indent}<section className="${props.variant === "alt" ? "bg-muted/50 py-16" : "py-16"}">
${indent}  <div className="mx-auto max-w-7xl px-4">
${props.title ? `${indent}    <h2 className="text-3xl font-bold tracking-tight">${escJsx(props.title)}</h2>` : ""}
${props.subtitle ? `${indent}    <p className="mt-2 max-w-2xl text-muted-foreground">${escJsx(props.subtitle)}</p>` : ""}
${children ? `${indent}    <div className="mt-8 space-y-6">\n${children}\n${indent}    </div>` : ""}
${indent}  </div>
${indent}</section>`;

    case "Text":
      if (props.card) {
        return `${indent}<Card>
${indent}  <CardContent className="pt-6">
${indent}    <div className="text-3xl font-bold text-primary">${escJsx(props.stat ?? "—")}</div>
${indent}    <div className="text-xs uppercase tracking-wider text-muted-foreground">${escJsx(props.statLabel ?? "")}</div>
${indent}    <p className="mt-2 font-medium">${escJsx(props.content ?? props.text ?? "")}</p>
${indent}  </CardContent>
${indent}</Card>`;
      }
      return `${indent}<p className="${props.lead ? "text-lg leading-relaxed" : "text-muted-foreground"}">${escJsx(props.content ?? props.text ?? "")}</p>`;

    case "FeatureCard":
      return `${indent}<Card className="transition-shadow hover:shadow-lg">
${indent}  <CardHeader>
${props.icon ? `${indent}    <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-2xl">${escJsx(props.icon)}</div>` : ""}
${indent}    <CardTitle>${escJsx(props.title ?? "Feature")}</CardTitle>
${indent}  </CardHeader>
${indent}  <CardContent>
${indent}    <p className="text-muted-foreground">${escJsx(props.description ?? props.content ?? "")}</p>
${props.cta ? `${indent}    <a href="#" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">${escJsx(props.cta)} →</a>` : ""}
${indent}  </CardContent>
${indent}</Card>`;

    case "ProductCard":
      return `${indent}<Card className="flex flex-col transition-shadow hover:shadow-lg">
${indent}  <CardContent className="flex flex-1 flex-col pt-6">
${props.emoji ? `${indent}    <div className="mb-3 flex aspect-square items-center justify-center rounded-lg bg-primary/10 text-4xl">${escJsx(props.emoji)}</div>` : ""}
${props.badge ? `${indent}    <span className="mb-2 inline-block self-start rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold uppercase text-primary">${escJsx(props.badge)}</span>` : ""}
${indent}    <h3 className="font-bold">${escJsx(props.title ?? "Product")}</h3>
${indent}    <div className="text-xl font-extrabold text-primary">${escJsx(props.price ?? "$0")}</div>
${indent}    <p className="mt-1 flex-1 text-sm text-muted-foreground">${escJsx(props.description ?? "")}</p>
${indent}    <Button size="sm" className="mt-4 self-start">${escJsx(props.cta ?? "Add to cart")}</Button>
${indent}  </CardContent>
${indent}</Card>`;

    case "Button": {
      const variant =
        props.variant === "secondary" ? "secondary" : props.variant === "ghost" ? "ghost" : "default";
      const label = escJsx(props.label ?? "Click");
      const href = typeof props.href === "string" ? props.href.trim() : "";
      if (href && href !== "#") {
        return `${indent}<Button variant="${variant}" asChild>
${indent}  <Link href="${escJsx(href)}">${label}</Link>
${indent}</Button>`;
      }
      return `${indent}<Button variant="${variant}">${label}</Button>`;
    }

    case "Grid": {
      const cols = Math.min(Number(props.columns ?? 3), 4);
      return `${indent}<div className="grid gap-6" style={{ gridTemplateColumns: "repeat(${cols}, minmax(0, 1fr))" }}>
${children}
${indent}</div>`;
    }

    case "Form": {
      const fields = Array.isArray(props.fields)
        ? (props.fields as Array<{ name: string; label?: string; type?: string }>)
        : [];
      const fieldJsx = fields
        .map(
          (f) =>
            `${indent}    <div className="space-y-2">
${indent}      <label className="text-sm font-medium">${escJsx(f.label ?? f.name)}</label>
${indent}      <input type="${escJsx(f.type ?? "text")}" name="${escJsx(f.name)}" placeholder="${escJsx(f.label ?? f.name)}" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
${indent}    </div>`,
        )
        .join("\n");
      return `${indent}<Card className="max-w-md">
${indent}  <CardHeader>
${props.title ? `${indent}    <CardTitle>${escJsx(props.title)}</CardTitle>` : ""}
${props.subtitle ? `${indent}    <p className="text-sm text-muted-foreground">${escJsx(props.subtitle)}</p>` : ""}
${indent}  </CardHeader>
${indent}  <CardContent>
${indent}    <form className="space-y-4">
${fieldJsx}
${indent}      <Button type="submit">${escJsx(props.submitLabel ?? "Submit")}</Button>
${indent}    </form>
${indent}  </CardContent>
${indent}</Card>`;
    }

    case "Table": {
      const columns = Array.isArray(props.columns) ? (props.columns as string[]) : ["Name", "Value"];
      const rows = Array.isArray(props.rows) ? (props.rows as Array<string[]>) : [["Sample", "Data"]];
      const head = columns.map((c) => `<th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">${escJsx(c)}</th>`).join("");
      const body = rows
        .map((row) => `<tr className="border-t">${row.map((cell) => `<td className="px-4 py-3">${escJsx(cell)}</td>`).join("")}</tr>`)
        .join("");
      return `${indent}<Card>
${props.title ? `${indent}  <CardHeader><CardTitle>${escJsx(props.title)}</CardTitle></CardHeader>` : ""}
${indent}  <CardContent className="overflow-x-auto p-0">
${indent}    <table className="w-full">
${indent}      <thead className="bg-muted/50"><tr>${head}</tr></thead>
${indent}      <tbody>${body}</tbody>
${indent}    </table>
${indent}  </CardContent>
${indent}</Card>`;
    }

    case "Footer":
      return `${indent}<footer className="mt-auto border-t bg-muted py-12">
${indent}  <div className="mx-auto max-w-7xl px-4 text-center">
${indent}    <div className="text-lg font-bold">${escJsx(props.title ?? model.name)}</div>
${indent}    <p className="mt-1 text-sm text-muted-foreground">${escJsx(props.tagline ?? "Built with Monora")}</p>
${Array.isArray(props.links) ? `${indent}    <div className="mt-4 flex justify-center gap-6">${(props.links as string[]).map((l) => `<a href="#" className="text-sm text-muted-foreground hover:text-foreground">${escJsx(l)}</a>`).join("")}</div>` : ""}
${indent}  </div>
${indent}</footer>`;

    default:
      return `${indent}<div className="rounded border p-4 text-muted-foreground">${escJsx(node.type)}</div>`;
  }
}

export function renderTree(model: AppModel, rootId: string): string {
  const root = model.components[rootId];
  if (!root) {
    return `    <main className="flex min-h-[50vh] items-center justify-center">
      <p className="text-muted-foreground">No content yet.</p>
    </main>`;
  }
  const body = renderNode(model, root, "    ");
  return `${body}`;
}

export function renderPageComponent(
  model: AppModel,
  page: { path: string; title: string; rootId: string },
): string {
  const tree = renderTree(model, page.rootId);
  const themeToggleImport = model.theme.darkMode
    ? `import { ThemeToggle } from "@/components/theme-toggle";\n`
    : "";
  return `import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
${themeToggleImport}
export default function Page() {
  return (
    <>
${tree}
    </>
  );
}
`;
}
