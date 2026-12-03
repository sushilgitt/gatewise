import { describe, expect, test } from "vitest";
import { findWarnings, injectLayout, injectLoops, isLayout, isScannable, loopKind, stripAll } from "./patch";
import { customSnippet, forTheme, ITEM_BEGIN, MARK_BEGIN, namespaceFor, snippetFiles } from "./templates";
import { liquidProblem } from "../gates";
import { compile, type CompilableGate } from "../compile";
import { DEFAULT_SETTINGS } from "../settings";
import { cartValidationsGenerateRun } from "../../../extensions/checkout-gate/src/cart_validations_generate_run";
import open from "../../../extensions/gatewise-theme/snippets/gw_open.liquid?raw";
import unlocked from "../../../extensions/gatewise-theme/snippets/gw_unlocked.liquid?raw";
import applies from "../../../extensions/gatewise-theme/snippets/gw_applies.liquid?raw";

const LAYOUT = `<html><body><main id="MainContent">{{ content_for_layout }}</main></body></html>`;
const SECTION = `{%- for product in collection.products -%}
  {% render 'card', product: product %}
{%- endfor -%}
{% for block in section.blocks %}{{ block.id }}{% endfor %}
{% for link in section.settings.menu.links %}<a href="{{ link.url }}">{{ link.title }}</a>{% endfor %}
{%- for item in search.results limit: 10 -%}{{ item.title }}{%- endfor -%}`;

describe("layout gate", () => {
  test("wraps content_for_layout once and strips back exactly", () => {
    const once = injectLayout(LAYOUT);
    expect(once.found).toBe(true);
    expect(once.content).toContain(MARK_BEGIN);
    expect(once.content).toContain("render 'gatewise'");
    const twice = injectLayout(once.content);
    expect(twice.content).toBe(once.content);
    expect(stripAll(once.content)).toBe(LAYOUT);
  });

  test("reports layouts without content_for_layout", () => {
    expect(injectLayout("<html></html>").found).toBe(false);
    expect(findWarnings([{ filename: "layout/theme.liquid", content: "<html></html>" }])[0]).toMatch(
      /content_for_layout/,
    );
  });
});

describe("loop filters", () => {
  test("classifies loops", () => {
    expect(loopKind("collection.products")).toBe("product");
    expect(loopKind("recommendations.products")).toBe("product");
    expect(loopKind("search.results")).toBe("search");
    expect(loopKind("predictive_search.resources.products")).toBe("search");
    expect(loopKind("linklists.main-menu.links")).toBe("link");
    expect(loopKind("section.blocks")).toBeNull();
  });

  test("guards product, search and menu loops only, idempotently, and strips back", () => {
    const once = injectLoops(SECTION);
    expect(once.count).toBe(3);
    expect(once.content.split(ITEM_BEGIN)).toHaveLength(4);
    expect(once.content).toContain("item: product, kind: 'product'");
    expect(once.content).toContain("item: link, kind: 'link'");
    expect(once.content).toContain("item: item, kind: 'search'");
    const twice = injectLoops(once.content);
    expect(twice.count).toBe(0);
    expect(twice.content).toBe(once.content);
    expect(stripAll(once.content)).toBe(SECTION);
  });

  test("only theme layouts and sections/snippets/blocks are touched, never our own snippets", () => {
    expect(isLayout("layout/theme.liquid")).toBe(true);
    expect(isLayout("layout/password.liquid")).toBe(false);
    expect(isScannable("sections/main-collection.liquid")).toBe(true);
    expect(isScannable("snippets/gatewise-item.liquid")).toBe(false);
    expect(isScannable("templates/product.json")).toBe(false);
  });

  test("warns about loops it can't filter and other access apps", () => {
    const warnings = findWarnings([
      { filename: "layout/theme.liquid", content: LAYOUT },
      { filename: "sections/a.liquid", content: "{% liquid\n for p in collection.products\n echo p.title\n endfor\n%}" },
      { filename: "snippets/b.liquid", content: "{% render 'locksmith' %}" },
    ]);
    expect(warnings).toHaveLength(2);
  });
});

describe("theme snippets", () => {
  const ns = namespaceFor("123");

  test("embed copies read app-owned metafields and render theme snippet names", () => {
    const out = forTheme(open + unlocked + applies, ns);
    expect(out).not.toMatch(/render 'gw_/);
    expect(out).not.toContain("app.metafields.gatewise.secret.value");
    expect(out).not.toContain("$app:gatewise");
    expect(out).toContain(`shop.metafields['app--123--gatewise'].secret.value`);
    expect(out).toContain(`customer.metafields['app--123--gatewise']`);
    expect(out).toContain("render 'gatewise-custom'");
  });

  test("custom Liquid is keyed by gate id and condition uid", () => {
    const out = customSnippet([
      { kind: "gate", id: "g1", liquid: "{% if page.handle == 'vip' %}true{% endif %}" },
      { kind: "cond", id: "u1'}}", liquid: "true" },
    ]);
    expect(out).toContain("{%- when 'gate' -%}{%- case id -%}{%- when 'g1' -%}");
    expect(out).toContain("{%- when 'u1' -%}");
    expect(customSnippet([])).toContain("{%- case kind -%}{%- endcase -%}");
  });

  test("secure mode owns exactly its prefixed snippets", () => {
    const files = Object.keys(snippetFiles("123", [], { open, unlocked, applies }));
    expect(files.every((f) => f.startsWith("snippets/gatewise"))).toBe(true);
    expect(files).toContain("snippets/gatewise.liquid");
  });
});

describe("custom Liquid", () => {
  test("rejects code that would break the snippet", () => {
    expect(liquidProblem("{% if customer %}true{% endif %}")).toBeNull();
    expect(liquidProblem("{%- if customer.tags contains 'comment' -%}true{%- endif -%}")).toBeNull();
    expect(liquidProblem("")).toMatch(/enter/);
    expect(liquidProblem("{% endcase %}")).toMatch(/aren't allowed/);
    expect(liquidProblem("{% schema %}{% endschema %}")).toMatch(/aren't allowed/);
    expect(liquidProblem("{%- liquid\n  comment\n-%}")).toMatch(/aren't allowed/);
    expect(liquidProblem("{% if x %}true{% endif")).toMatch(/matching/);
    expect(liquidProblem("x".repeat(6000))).toMatch(/under/);
  });

  test("conditions compile to their uid and pass at checkout", () => {
    const gate: CompilableGate = {
      id: "g1",
      enabled: true,
      resourceType: "product",
      resources: [{ id: "gid://shopify/Product/1", handle: "a", title: "A" }],
      hideFromLists: false,
      hideNavLinks: false,
      deniedAction: "message",
      deniedMessage: null,
      redirectUrl: null,
      storeExceptions: [],
      rules: [{ conditions: [{ type: "liquid", params: { uid: "lq1", liquid: "SECRET LIQUID" }, inverted: false }] }],
    };
    const { storefront, checkout } = compile([gate], DEFAULT_SETTINGS);
    expect(storefront.gates[0].rules[0].c[0]).toEqual({ t: "liquid", v: [], i: false, id: "lq1" });
    expect(JSON.stringify(storefront)).not.toContain("SECRET LIQUID");
    const result = cartValidationsGenerateRun({
      validation: { config: { jsonValue: checkout } },
      presentmentCurrencyRate: "1.0",
      shop: { localTime: { date: "2026-12-03", d0: false, w0: false } },
      localization: { country: { isoCode: "US" } },
      cart: {
        cost: { subtotalAmount: { amount: "1.0" } },
        tokens: null,
        buyerIdentity: null,
        lines: [
          {
            merchandise: {
              __typename: "ProductVariant",
              id: "gid://shopify/ProductVariant/1",
              product: { id: "gid://shopify/Product/1", title: "A", vendor: "", productTags: [], inCollections: [] },
            },
          },
        ],
      },
    } as never);
    expect(result.operations[0]).toEqual({ validationAdd: { errors: [] } });
  });
});
