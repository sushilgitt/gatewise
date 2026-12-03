/*
 * Theme code that secure mode writes into the merchant's published theme.
 *
 * The access-check snippets are copies of the app embed's own snippets, adapted
 * for theme code: themes can't read the extension's `app.metafields` or the
 * `$app:` namespace shorthand, so they read app-owned shop and customer
 * metafields through the full `app--{appId}--gatewise` namespace instead.
 *
 * Pure (sources are passed in), so it can be unit-tested.
 */

export const SNIPPET_PREFIX = "snippets/gatewise";
export const MARK_BEGIN = "{%- comment -%}gatewise:begin{%- endcomment -%}";
export const MARK_END = "{%- comment -%}gatewise:end{%- endcomment -%}";
export const ITEM_BEGIN = "{%- comment -%}gatewise:item{%- endcomment -%}";
export const ITEM_END = "{%- comment -%}/gatewise:item{%- endcomment -%}";

const HEADER =
  "{%- comment -%}\n  Managed by the Gatewise app. Changes here are overwritten; edit gates in the app instead.\n{%- endcomment -%}\n";

const TEMPLATE_ARGS = "product: product, collection: collection, page: page, blog: blog, article: article";

export function namespaceFor(appId: string) {
  return `app--${appId}--gatewise`;
}

/** The embed snippets this module adapts (extensions/gatewise-theme/snippets). */
export interface EmbedSources {
  open: string;
  unlocked: string;
  applies: string;
}

export function forTheme(source: string, ns: string) {
  return (
    HEADER +
    source
      .replaceAll("render 'gw_open'", "render 'gatewise-open'")
      .replaceAll("render 'gw_unlocked'", "render 'gatewise-unlocked'")
      .replaceAll("render 'gw_applies'", "render 'gatewise-applies'")
      .replaceAll("render 'gw_custom'", "render 'gatewise-custom'")
      .replaceAll("app.metafields.gatewise.secret.value", `shop.metafields['${ns}'].secret.value`)
      .replaceAll("customer.metafields['$app:gatewise']", `customer.metafields['${ns}']`)
  );
}

/**
 * Page gate. The layout renders it around content_for_layout and only outputs
 * the page when this snippet renders nothing. The app embed still runs on top
 * and turns the message into passcode / confirm prompts where a gate has them.
 */
function gateSnippet(ns: string) {
  return `${HEADER}{%- liquid
  assign cfg = shop.metafields['${ns}'].config.value
  assign denied = false
  if cfg != blank
    capture unlocked
      render 'gatewise-unlocked'
    endcapture
    for gate in cfg.gates
      if gate.pm != 'page' or gate.type == 'variant'
        continue
      endif
      capture applies
        render 'gatewise-applies', gate: gate, ${TEMPLATE_ARGS}
      endcapture
      unless applies contains '1'
        continue
      endunless
      capture open
        render 'gatewise-open', gate: gate, unlocked: unlocked, ${TEMPLATE_ARGS}
      endcapture
      if open == blank
        assign denied = gate
        break
      endif
    endfor
  endif

  if denied
    assign loc = request.locale.iso_code | downcase
    assign tm = cfg.msgs[loc]
    assign msg = denied.msg
    assign show_login = false
    if denied.act == 'login' and customer == nil
      assign show_login = true
    endif
    if msg == blank
      if show_login
        assign msg = tm.login | default: cfg.msg.login
      else
        assign msg = tm.denied | default: cfg.msg.denied
      endif
    endif
    assign login_label = tm.loginButton | default: cfg.msg.loginButton
  endif
-%}
{%- if denied -%}
  <div class="gatewise-denied gatewise-secure" role="region" style="max-width:36rem;margin:4rem auto;padding:2rem 1rem;text-align:center">
    <p style="margin:0 0 1rem">{{ msg | escape | newline_to_br }}</p>
    {%- if show_login -%}
      <a class="button button--primary btn" href="{{ routes.account_login_url }}?return_url={{ request.path | url_encode }}">{{ login_label | escape }}</a>
    {%- endif -%}
  </div>
{%- endif -%}
`;
}

/** Outputs "1" when a list item (product card, search result or menu link) should be skipped. */
function itemSnippet(ns: string) {
  return `${HEADER}{%- comment -%}
  Secure mode list filter, rendered at the top of product, search and menu loops.
  Params: item (the loop item), kind ("product", "search" or "link").
{%- endcomment -%}
{%- liquid
  # No config (app removed or not synced yet): cfg.gates is empty and nothing is hidden.
  assign cfg = shop.metafields['${ns}'].config.value
  assign otype = kind
  if kind == 'search'
    assign otype = item.object_type
  endif

  assign path = ''
  if kind == 'link'
    assign path = item.url | split: '?' | first
  endif

  assign hit = false
  for gate in cfg.gates
    if kind == 'link'
      unless gate.nav
        continue
      endunless
      assign prefix = '/' | append: gate.type | append: 's/'
      for h in gate.handles
        assign target = prefix | append: h
        assign tail_len = target.size
        assign tail_start = 0 | minus: tail_len
        assign tail = path | slice: tail_start, tail_len
        if tail == target
          assign hit = true
          break
        endif
      endfor
    else
      unless gate.hide
        continue
      endunless
      assign iid = item.id | append: ''
      case gate.type
        when 'product'
          if otype == 'product' and gate.ids contains iid
            assign hit = true
          endif
        when 'collection'
          if otype == 'product'
            for col in item.collections
              assign cid = col.id | append: ''
              if gate.ids contains cid
                assign hit = true
                break
              endif
            endfor
          endif
        when 'vendor'
          if otype == 'product'
            assign vendor = item.vendor | downcase
            if gate.ids contains vendor
              assign hit = true
            endif
          endif
        when 'product_tag'
          if otype == 'product'
            for tg in item.tags
              assign t = tg | downcase
              if gate.ids contains t
                assign hit = true
                break
              endif
            endfor
          endif
        when 'page'
          if otype == 'page' and gate.ids contains iid
            assign hit = true
          endif
        when 'article'
          if otype == 'article' and gate.ids contains iid
            assign hit = true
          endif
        when 'blog'
          if otype == 'article'
            assign bid = item.blog_id | append: ''
            if gate.ids contains bid
              assign hit = true
            endif
          endif
      endcase
    endif

    if hit
      capture unlocked
        render 'gatewise-unlocked'
      endcapture
      capture open
        render 'gatewise-open', gate: gate, unlocked: unlocked
      endcapture
      if open == blank
        echo '1'
        break
      endif
      assign hit = false
    endif
  endfor
-%}
`;
}

/** For theme developers: outputs "1" when the visitor passes the gate with `gate_id`. */
function accessSnippet(ns: string) {
  return `${HEADER}{%- comment -%}
  Outputs "1" when the visitor passes the gate with this ID, or when the gate is
  turned off or deleted. Copy gate IDs from the Gatewise app.

    {%- capture access -%}{%- render 'gatewise-access', gate_id: 'clx123' -%}{%- endcapture -%}
    {%- if access == '1' -%}Members-only content{%- endif -%}
{%- endcomment -%}
{%- liquid
  assign cfg = shop.metafields['${ns}'].config.value
  assign found = false
  for gate in cfg.gates
    if gate.id == gate_id
      assign found = true
      capture unlocked
        render 'gatewise-unlocked'
      endcapture
      capture open
        render 'gatewise-open', gate: gate, unlocked: unlocked
      endcapture
      if open != blank
        echo '1'
      endif
      break
    endif
  endfor
  unless found
    echo '1'
  endunless
-%}
`;
}

export type CustomRule = { kind: "gate" | "cond"; id: string; liquid: string };

/** Merchant-written Liquid for custom Liquid gates and conditions. */
export function customSnippet(rules: CustomRule[]) {
  const branch = (kind: CustomRule["kind"]) => {
    const own = rules.filter((r) => r.kind === kind);
    if (!own.length) return "";
    return (
      `{%- when '${kind}' -%}{%- case id -%}` +
      own.map((r) => `{%- when '${r.id.replace(/[^\w-]/g, "")}' -%}\n${r.liquid}\n`).join("") +
      "{%- endcase -%}"
    );
  };
  return `${HEADER}{%- comment -%}
  Custom Liquid from Gatewise gates. Each rule outputs "true" when it passes.
  Params: kind ("gate" or "cond"), id (gate id or condition uid), and the
  template objects product, collection, page, blog, article.
{%- endcomment -%}
{%- case kind -%}${branch("gate")}${branch("cond")}{%- endcase -%}
`;
}

/** Every snippet secure mode owns, keyed by theme filename. */
export function snippetFiles(appId: string, rules: CustomRule[], sources: EmbedSources) {
  const ns = namespaceFor(appId);
  return {
    "snippets/gatewise.liquid": gateSnippet(ns),
    "snippets/gatewise-item.liquid": itemSnippet(ns),
    "snippets/gatewise-access.liquid": accessSnippet(ns),
    "snippets/gatewise-open.liquid": forTheme(sources.open, ns),
    "snippets/gatewise-unlocked.liquid": forTheme(sources.unlocked, ns),
    "snippets/gatewise-applies.liquid": forTheme(sources.applies, ns),
    "snippets/gatewise-custom.liquid": customSnippet(rules),
  };
}

export function layoutWrap(original: string) {
  return (
    MARK_BEGIN +
    `{%- capture gatewise_gate -%}{%- render 'gatewise', ${TEMPLATE_ARGS} -%}{%- endcapture -%}` +
    "{%- assign gatewise_gate = gatewise_gate | strip -%}" +
    `{%- if gatewise_gate == blank -%}${original}{%- else -%}{{ gatewise_gate }}{%- endif -%}` +
    MARK_END
  );
}

export function itemGuard(variable: string, kind: "product" | "search" | "link") {
  return (
    ITEM_BEGIN +
    `{%- capture gatewise_skip -%}{%- render 'gatewise-item', item: ${variable}, kind: '${kind}' -%}{%- endcapture -%}` +
    "{%- if gatewise_skip != blank -%}{%- continue -%}{%- endif -%}" +
    ITEM_END
  );
}
