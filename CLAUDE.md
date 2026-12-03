# Gatewise

Shopify access-control app. Read ROADMAP.md for the architecture and the current phase.

- React Router 7 app, Polaris web components (`s-*`), Prisma/Postgres.
- Condition codes must stay in sync across three places: the compiler (`app/lib/compile.server.ts`),
  the Liquid evaluator (`extensions/gatewise-theme`) and the checkout function (`extensions/checkout-gate`).
- Use the Shopify Dev MCP / shopify skill to validate GraphQL and Liquid before relying on it.
