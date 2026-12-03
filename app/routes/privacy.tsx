import type { MetaFunction } from "react-router";

export const meta: MetaFunction = () => [{ title: "Gatewise privacy policy" }];

export default function Privacy() {
  return (
    <main style={{ maxWidth: "48rem", margin: "3rem auto", padding: "0 1rem", fontFamily: "Inter, system-ui, sans-serif", lineHeight: 1.6 }}>
      <h1>Gatewise privacy policy</h1>
      <p>
        Gatewise lets Shopify merchants restrict who can view or buy parts of their store. This
        policy explains what the app stores when a merchant installs it.
      </p>
      <h2>What we store</h2>
      <ul>
        <li>The store&apos;s domain and the access token Shopify issues to the app.</li>
        <li>The access rules the merchant creates and their storefront settings.</li>
      </ul>
      <p>
        Customer conditions (sign-in state, tags, email) are evaluated by Shopify inside the
        merchant&apos;s theme and checkout. Gatewise does not copy customer records to its servers.
      </p>
      <h2>Deletion</h2>
      <p>
        When a merchant uninstalls Gatewise, Shopify sends a request to delete the store&apos;s data,
        and we delete everything we hold for that store.
      </p>
      <h2>Contact</h2>
      <p>Questions about this policy can be sent through the app listing&apos;s support contact.</p>
    </main>
  );
}
