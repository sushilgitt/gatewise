import fs from "fs";
import { ApiVersion } from "@shopify/shopify-app-react-router/server";
import { shopifyApiProject, ApiType } from "@shopify/api-codegen-preset";
import type { IGraphQLConfig } from "graphql-config";

function getConfig() {
  const config: IGraphQLConfig = {
    projects: {
      default: shopifyApiProject({
        apiType: ApiType.Admin,
        apiVersion: ApiVersion.July26,
        documents: ["./app/**/*.{js,ts,jsx,tsx}"],
        outputDir: "./app/types",
      }),
    },
  };

  let extensions: string[] = [];
  try {
    extensions = fs.readdirSync("./extensions");
  } catch {
    // no extensions yet
  }
  for (const entry of extensions) {
    const schema = `./extensions/${entry}/schema.graphql`;
    if (!fs.existsSync(schema)) continue;
    config.projects[entry] = { schema, documents: [`./extensions/${entry}/**/*.graphql`] };
  }
  return config;
}

export default getConfig();
