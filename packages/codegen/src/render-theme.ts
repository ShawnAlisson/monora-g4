import type { AppModel } from "@monora/core";

function hexToHsl(hex: string): string {
  const cleaned = hex.replace("#", "");
  if (cleaned.length !== 6) return "221 83% 53%";
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      default:
        h = ((r - g) / d + 4) / 6;
    }
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export function renderThemeCss(model: AppModel): string {
  const { primary, font, radius, background, text } = model.theme;
  const bg = background ?? "#ffffff";
  const fg = text ?? "#0f172a";
  const primaryHsl = hexToHsl(primary);

  return `@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  :root {
    --background: ${bg};
    --foreground: ${fg};
    --card: 0 0% 100%;
    --card-foreground: ${fg};
    --primary: ${primaryHsl};
    --primary-foreground: 0 0% 100%;
    --secondary: 210 40% 96%;
    --secondary-foreground: 222 47% 11%;
    --muted: 210 40% 96%;
    --muted-foreground: 215 16% 47%;
    --accent: 210 40% 96%;
    --accent-foreground: 222 47% 11%;
    --border: 214 32% 91%;
    --input: 214 32% 91%;
    --ring: ${primaryHsl};
    --radius: ${radius};
    --font-sans: ${font.includes("Inter") ? font : `"Inter", ${font}`};
  }

  .dark {
    --background: #09090b;
    --foreground: #fafafa;
    --card: 240 10% 4%;
    --card-foreground: #fafafa;
    --primary: ${primaryHsl};
    --primary-foreground: 0 0% 100%;
    --secondary: 240 4% 16%;
    --secondary-foreground: #fafafa;
    --muted: 240 4% 16%;
    --muted-foreground: 240 5% 65%;
    --accent: 240 4% 16%;
    --accent-foreground: #fafafa;
    --border: 240 4% 16%;
    --input: 240 4% 16%;
    --ring: ${primaryHsl};
  }

  * {
    @apply border-border;
  }

  body {
    @apply bg-background text-foreground antialiased;
    font-family: var(--font-sans);
  }
}

@layer utilities {
  .text-balance {
    text-wrap: balance;
  }
}
`;
}

export function renderLayoutTsx(model: AppModel): string {
  const themeToggleImport = model.theme.darkMode
    ? `import { ThemeToggle } from "@/components/theme-toggle";\n`
    : "";

  return `import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
${themeToggleImport}import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "${model.name.replace(/"/g, '\\"')}",
  description: "${model.name.replace(/"/g, '\\"')} — built with Monora",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={\`\${inter.variable} min-h-screen font-sans antialiased\`}>
        <ThemeProvider>
          <div className="flex min-h-screen flex-col">{children}</div>
        </ThemeProvider>
      </body>
    </html>
  );
}
`;
}
