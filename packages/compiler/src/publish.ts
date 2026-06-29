import { AppModel } from "@monora/core";
import { compileToHtml } from "./index.js";

export type DeploymentConfig = {
  provider: "vercel" | "netlify" | "static";
  siteId?: string;
  token?: string;
};

export async function publishSite(model: AppModel, config: DeploymentConfig) {
  const html = compileToHtml(model);
  
  if (config.provider === "static") {
    // Simulate static export
    console.log("Exporting site as static HTML...");
    return { url: "static-export://index.html" };
  }

  // In a real scenario, this would call Vercel/Netlify APIs
  console.log(`Deploying to ${config.provider}...`);
  return { url: `https://${config.provider}.app/monora-site` };
}
