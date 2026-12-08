import type { MetaFunction } from "react-router";
import { useLoaderData } from "react-router";

export const meta: MetaFunction = () => [{ title: "Gatewise privacy policy" }];

export const loader = () => ({ supportEmail: process.env.SUPPORT_EMAIL || null });

const LAST_UPDATED = "December 8, 2026";

export default function Privacy() {
  const { supportEmail } = useLoaderData<typeof loader>();
  const email = supportEmail ? <a href={`mailto:${supportEmail}`}>{supportEmail}</a> : "the support contact on our app listing";

  return (
    <main
      style={{
        maxWidth: "48rem",
        margin: "3rem auto",
        padding: "0 1rem",
        fontFamily: "Inter, system-ui, sans-serif",
        lineHeight: 1.6,
      }}
    >
      <h1>Gatewise privacy policy</h1>
      <p>
        <strong>Last updated:</strong> {LAST_UPDATED}
      </p>

      <h2>1. Introduction</h2>
      <p>
        Gatewise (&quot;we&quot;, &quot;us&quot;, &quot;our&quot;) is a Shopify app that lets merchants control who can
        view or buy products, collections, pages, blogs or an entire store. This policy explains what information
        Gatewise collects, why we collect it, and how we protect and delete it.
      </p>
      <p>This policy covers:</p>
      <ul>
        <li>
          <strong>Merchants:</strong> Shopify store owners and staff who install Gatewise.
        </li>
        <li>
          <strong>Shoppers:</strong> customers and visitors of a store that uses Gatewise.
        </li>
      </ul>
      <p>
        For shopper data, the merchant is the data controller and Gatewise processes that data on the merchant&apos;s
        behalf. Shoppers should also read the privacy policy of the store they are visiting.
      </p>

      <h2>2. Information we collect</h2>
      <h3>From merchants</h3>
      <p>When a merchant installs Gatewise, we receive and store:</p>
      <ul>
        <li>The store&apos;s Shopify domain and the access token Shopify issues to the app.</li>
        <li>
          Gates, access rules, conditions and settings the merchant creates, including storefront messages and
          translations.
        </li>
        <li>Input lists the merchant adds, which can include passcodes and shopper email addresses.</li>
        <li>
          Klaviyo or Mailchimp API keys, if the merchant connects those services. They are encrypted at rest with
          AES-256-GCM.
        </li>
        <li>Hashes (SHA-256) of the merchant&apos;s Gatewise REST API keys. We never store the keys themselves.</li>
        <li>The store&apos;s current subscription plan, read from Shopify Billing.</li>
      </ul>

      <h3>About shoppers</h3>
      <p>
        Gatewise is built so that most shopper data never leaves Shopify. Conditions such as sign-in status, customer
        tags, email, country, market, cart contents and order count are checked by Shopify itself, inside the
        merchant&apos;s theme and checkout. Gatewise does not copy customer records to its servers.
      </p>
      <p>We store only the following shopper-related data:</p>
      <ul>
        <li>
          <strong>Unlock log.</strong> When a shopper unlocks a gate with a passcode, secret link, confirmation prompt,
          IP address check, newsletter signup or Klaviyo membership check, we record the time, the gate, the unlock
          method, the passcode or IP address used (where relevant), and the shopper&apos;s Shopify customer ID if they
          are signed in. The merchant sees this log in the app.
        </li>
        <li>
          <strong>Analytics.</strong> When a visitor reaches a gated page without access, the storefront sends us the
          gate&apos;s ID once per browsing session. We store only a daily count per gate, with no information about the
          visitor.
        </li>
        <li>
          <strong>Customer imports.</strong> If a merchant uploads a CSV of customers, the emails, names and tags in it
          are kept only while the import runs and are deleted when it finishes. The customers are created in the
          merchant&apos;s Shopify store.
        </li>
        <li>
          <strong>Newsletter signups.</strong> Emails a shopper enters to subscribe are sent directly to the
          merchant&apos;s own Klaviyo or Mailchimp account. Gatewise does not keep them.
        </li>
      </ul>
      <p>Gatewise also writes some data into the merchant&apos;s own Shopify store, not to our servers:</p>
      <ul>
        <li>
          The IDs of products a customer has bought, saved in an app-owned metafield on that customer, if the merchant
          uses purchase-based conditions.
        </li>
        <li>
          Customer tags (for example &quot;pending-approval&quot;, &quot;approved&quot;, &quot;rejected&quot;) if the
          merchant uses customer registration approval or bulk import.
        </li>
      </ul>

      <h2>3. How we use information</h2>
      <p>We use the information only to provide the app&apos;s features to the merchant:</p>
      <ul>
        <li>Compile the merchant&apos;s gates into Shopify metafields so the storefront and checkout can enforce them.</li>
        <li>Verify passcodes, secret links, prompts and IP addresses, and issue signed unlock tokens.</li>
        <li>Show the merchant their unlock log, analytics and access debugger results.</li>
        <li>Connect to the merchant&apos;s email marketing account when they ask us to.</li>
        <li>Determine the merchant&apos;s plan and feature limits.</li>
        <li>Provide support and keep the service secure, for example by rate-limiting passcode guesses.</li>
      </ul>
      <p>We do not sell personal information, use it for advertising, or build profiles of shoppers.</p>

      <h2>4. Sharing and service providers</h2>
      <p>We share information only as needed to run the app:</p>
      <ul>
        <li>
          <strong>Shopify:</strong> all store data is read from and written to Shopify through its APIs.
        </li>
        <li>
          <strong>Hosting:</strong> the app and its database run on a dedicated cloud server operated by a third-party
          hosting provider.
        </li>
        <li>
          <strong>Klaviyo and Mailchimp:</strong> only when a merchant connects them. A shopper&apos;s email is sent to
          the merchant&apos;s account for newsletter signups and membership checks.
        </li>
      </ul>
      <p>
        We may also disclose information if the law requires it, or to protect the rights, safety or property of
        Gatewise, merchants or shoppers.
      </p>

      <h2>5. Storage, security and retention</h2>
      <ul>
        <li>Data is stored in a PostgreSQL database on our server and sent only over HTTPS.</li>
        <li>Third-party API keys are encrypted at rest, and REST API keys are stored only as hashes.</li>
        <li>Unlock tokens are signed with a per-store secret (HMAC-SHA256) so shoppers cannot forge them.</li>
        <li>Access to the server is limited to authorized personnel using SSH keys.</li>
        <li>Database backups are kept for 14 days.</li>
      </ul>
      <p>
        <strong>Retention:</strong>
      </p>
      <ul>
        <li>
          Unlock log entries are kept while the app is installed, until the merchant uninstalls or Shopify sends a
          deletion request.
        </li>
        <li>Customer import data is deleted when the import finishes.</li>
        <li>
          When a merchant uninstalls Gatewise, we delete the store&apos;s access tokens right away. Shopify then sends a
          shop deletion request (normally 48 hours later), and we delete all data we hold for that store. Deleted data
          is removed from backups within 14 days.
        </li>
      </ul>

      <h2>6. Cookies and storefront data</h2>
      <p>Gatewise does not set its own tracking cookies. On the storefront it uses:</p>
      <ul>
        <li>
          <strong>
            A cart attribute named <code>_gw</code>
          </strong>
          , which holds signed unlock tokens after a shopper unlocks a gate. It is part of the shopper&apos;s Shopify
          cart and is used to keep the gate open at checkout.
        </li>
        <li>
          <strong>
            Browser session storage (<code>gw_seen</code>)
          </strong>
          , so that a denied page is counted only once per browsing session in analytics.
        </li>
      </ul>
      <p>Shopify itself sets cookies to run the store. See Shopify&apos;s privacy policy for details.</p>

      <h2>7. Your rights</h2>
      <p>
        Depending on where you live (for example under the GDPR in the EU/UK or the CCPA in California), you may have
        the right to access, correct, delete or object to the processing of your personal information.
      </p>
      <ul>
        <li>
          <strong>Shoppers:</strong> please contact the store you shopped with. Merchants handle these requests through
          Shopify, which forwards them to us. We respond to Shopify&apos;s mandatory privacy webhooks:
          <ul>
            <li>
              <em>Customer data request:</em> the merchant can see all data we hold about a customer (their unlock log
              entries) in the app.
            </li>
            <li>
              <em>Customer deletion request:</em> we delete that customer&apos;s unlock log entries.
            </li>
            <li>
              <em>Shop deletion request:</em> we delete all data for the store.
            </li>
          </ul>
        </li>
        <li>
          <strong>Merchants:</strong> email us at {email} to access or delete your data.
        </li>
      </ul>

      <h2>8. Children</h2>
      <p>
        Gatewise is a business tool for merchants and is not directed at children under 16. We do not knowingly
        collect children&apos;s personal information.
      </p>

      <h2>9. Changes to this policy</h2>
      <p>
        We may update this policy when the app or the law changes. The updated policy is posted on this page, and the
        &quot;Last updated&quot; date shows when it last changed.
      </p>

      <h2>10. Contact</h2>
      <p>Questions about this policy or your data: {email}</p>
    </main>
  );
}
