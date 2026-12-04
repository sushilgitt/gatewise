import type { MetaFunction } from "react-router";
import { useLoaderData } from "react-router";

export const meta: MetaFunction = () => [{ title: "Gatewise privacy policy" }];

export const loader = () => ({ supportEmail: process.env.SUPPORT_EMAIL || null });

export default function Privacy() {
  const { supportEmail } = useLoaderData<typeof loader>();
  return (
    <main style={{ maxWidth: "48rem", margin: "3rem auto", padding: "0 1rem", fontFamily: "Inter, system-ui, sans-serif", lineHeight: 1.6 }}>
      <h1>Gatewise privacy policy</h1>
      <p>
        Gatewise lets Shopify merchants restrict who can view or buy parts of their store. This
        policy explains what the app stores and why.
      </p>

      <h2>What we store for merchants</h2>
      <ul>
        <li>The store&apos;s domain and the access token Shopify issues to the app.</li>
        <li>The gates, rules, input lists (emails or passcodes the merchant adds) and settings the merchant creates.</li>
        <li>API keys for Klaviyo or Mailchimp, if the merchant connects them, encrypted at rest.</li>
        <li>Hashes of the merchant&apos;s Gatewise REST API keys (never the keys themselves).</li>
      </ul>

      <h2>What we store about shoppers</h2>
      <ul>
        <li>
          An unlock log, shown to the merchant: when a shopper unlocks a gate with a passcode,
          secret link, confirmation, IP address, newsletter signup or Klaviyo membership, we record
          the time, the method, the passcode or IP address used, and the Shopify customer ID if the
          shopper is signed in.
        </li>
        <li>
          Analytics: when a visitor reaches a gated page without access, the storefront sends the
          gate&apos;s ID once per browsing session. We store only a daily count per gate, nothing about
          the visitor.
        </li>
        <li>
          Customer imports: emails, names and tags in a CSV the merchant uploads are kept only
          while the import runs, then deleted. The customers are created in the merchant&apos;s store.
        </li>
        <li>
          Newsletter emails are sent straight to the merchant&apos;s own Klaviyo or Mailchimp account and
          are not kept by Gatewise.
        </li>
        <li>
          If the merchant uses purchase-based conditions, the IDs of products a customer bought are
          kept in a metafield on that customer in the merchant&apos;s Shopify store. Registration
          approval adds tags to customers in the merchant&apos;s store.
        </li>
      </ul>
      <p>
        Other conditions (sign-in state, tags, email, country, cart) are evaluated by Shopify inside
        the merchant&apos;s theme and checkout. Gatewise does not copy customer records to its servers.
      </p>

      <h2>Deletion</h2>
      <p>
        When Shopify asks us to delete a customer&apos;s data, we delete their unlock log entries. When a
        merchant uninstalls Gatewise, Shopify later sends a request to delete the store&apos;s data, and
        we delete everything we hold for that store.
      </p>

      <h2>Contact</h2>
      <p>
        {supportEmail ? (
          <>
            Questions about this policy: <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
          </>
        ) : (
          "Questions about this policy can be sent through the app listing's support contact."
        )}
      </p>
    </main>
  );
}
