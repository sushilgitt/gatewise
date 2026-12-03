import type { GraphQL } from "./compile.server";

/** Block handle of the app embed in extensions/gatewise-theme/blocks. */
export const EMBED_HANDLE = "gate_embed";

/**
 * Whether the Gatewise app embed is on in the published theme.
 * Returns null when it can't be told (no published theme, unreadable settings).
 */
export async function isEmbedEnabled(graphql: GraphQL): Promise<boolean | null> {
  const res = await graphql(`#graphql
    query GatewiseMainTheme {
      themes(first: 1, roles: [MAIN]) {
        nodes {
          files(filenames: ["config/settings_data.json"], first: 1) {
            nodes {
              body {
                ... on OnlineStoreThemeFileBodyText { content }
              }
            }
          }
        }
      }
    }`);
  const json = await res.json();
  const content: string | undefined = json.data?.themes?.nodes?.[0]?.files?.nodes?.[0]?.body?.content;
  if (!content) return null;

  try {
    // settings_data.json may start with a /* ... */ comment.
    const data = JSON.parse(content.replace(/^\s*\/\*[\s\S]*?\*\//, ""));
    const blocks: Record<string, { type?: string; disabled?: boolean }> = data?.current?.blocks ?? {};
    return Object.values(blocks).some(
      (b) => b.type?.includes(`/blocks/${EMBED_HANDLE}/`) && b.disabled !== true,
    );
  } catch {
    return null;
  }
}

/** Deep link that opens the theme editor with our app embed selected. */
export function embedActivationUrl(shop: string, apiKey: string) {
  const store = shop.replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${store}/themes/current/editor?context=apps&activateAppId=${apiKey}/${EMBED_HANDLE}`;
}
