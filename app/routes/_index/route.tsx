import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect } from "react-router";
import styles from "./styles.module.css";

export const meta: MetaFunction = () => [
  { title: "Gatewise: access control for Shopify stores" },
  {
    name: "description",
    content:
      "Make products, collections, pages or your whole store members-only. Decide who gets in with customer tags, emails and more.",
  },
];

// Public landing page. Installs always start from Shopify, so there is no shop-domain form.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) throw redirect(`/app?${url.searchParams.toString()}`);
  return null;
};

export default function Landing() {
  return (
    <div className={styles.page}>
      <main className={styles.content}>
        <h1>Gatewise</h1>
        <p className={styles.lead}>
          Members-only products, wholesale catalogs and private pages for your Shopify store.
        </p>
        <ul className={styles.features}>
          <li>
            <strong>Gate anything.</strong> Products, collections, pages, blogs or the whole store.
          </li>
          <li>
            <strong>Flexible access rules.</strong> Signed-in customers, customer tags, email lists
            and more.
          </li>
          <li>
            <strong>Enforced at checkout.</strong> Gated products can&apos;t be bought without access.
          </li>
        </ul>
        <p>
          Install Gatewise from the Shopify App Store. <a href="/privacy">Privacy policy</a>
        </p>
      </main>
    </div>
  );
}
