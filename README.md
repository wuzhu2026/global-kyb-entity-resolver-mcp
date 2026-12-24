# Global KYB Entity Resolver MCP — by Wuzhu

[![Apify Store](https://img.shields.io/badge/Apify%20Store-wuzhu%2Fglobal--kyb--entity--resolver--mcp-00B2FF?logo=apify&logoColor=white)](https://apify.com/wuzhu/global-kyb-entity-resolver-mcp)

Part of the [Wuzhu MCP Hub](https://wuzhu2026.github.io/mcp.html) (`io.github.wuzhu2026/global-kyb-entity-resolver-mcp`).

Resolve a supplier, identify its reported corporate parents, find public US filings and surface possible sanctions matches in one Apify Actor run. Each input gets one JSON record, including unsuccessful searches. No browser or registry API keys are required.

[LEI to SEC CIK sample](https://wuzhu2026.github.io/notes/lei-to-sec-cik-lookup.html) — View the table for free. The resolver uses public data from GLEIF, the SEC and OFAC. Hosted lookups are billed per matched entity.

## Quick Try — 1 entity lookup

1. Open the [Apify Store listing](https://apify.com/wuzhu/global-kyb-entity-resolver-mcp), click **Try** or **Start** and sign in to Apify. No MCP setup is needed.
2. In **Input → JSON**, replace the entire input with this query. Remove the prefilled `queries` list because it takes precedence over `query`.

```json
{"query":"Apple Distribution International","countryCode":"IE","maxFilings":2}
```

**Base price** (pay per event) — $0.015/entity ($15/1,000 matched entities). Eligible Apify subscribers may see Store rates starting at $10.50/1,000. The live Store price for your account applies. No matches means no event charge.

Click **Start** and open **Output → Entity records** or the default dataset. Look for one row. Check `legalName` and `secProfile.matchedVia` to see whose filings you received. If data is missing, inspect `sourceErrors`.

### Real candidate match — Apple Distribution International

The Irish supplier is the candidate. The AAPL filings belong to its US parent. Live results may change.

```json
{
  "query": "Apple Distribution International",
  "lei": "54930027SQL2KPSDBM58",
  "legalName": "APPLE DISTRIBUTION INTERNATIONAL LIMITED",
  "countryCode": "IE",
  "matchConfidence": 0.95,
  "ultimateParent": { "lei": "HWUPKR0MPOU8FGXBT394", "legalName": "Apple Inc.", "countryCode": "US" },
  "secProfile": { "matchedVia": "ultimate_parent", "cik": "0000320193", "tickers": ["AAPL"] },
  "riskFlags": ["SEC_MATCHED_VIA_PARENT"],
  "sourceErrors": {}
}
```

Review entity and sanctions candidates against the original sources before acting. Even a low-confidence match can trigger a charge.

## MCP quick start

**Official MCP Registry ID** [`io.github.wuzhu2026/global-kyb-entity-resolver-mcp`](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.wuzhu2026/global-kyb-entity-resolver-mcp)

The Apify **Streamable HTTP** endpoint requires `Authorization: Bearer <token>`. Anonymous calls are not supported. OAuth clients supply the token after sign-in. Never put tokens in the URL.

After setup, call `tools/list` to find `wuzhu--global-kyb-entity-resolver-mcp`, then run it with the Quick Try JSON above.

## Quick Setup (Claude Desktop / Cursor / Windsurf / Claude Code)

Choose one client. For token-based setup, replace `<YOUR_APIFY_TOKEN>` with your [Apify API token](https://console.apify.com/settings/integrations) locally. Keep credentials out of version control. If you already have `mcpServers`, merge only the new entry.

### Claude Desktop

For token access, install Node.js with `npx`. Open **Settings → Developer → Edit Config**, add this to `claude_desktop_config.json` and fully restart Claude Desktop. The local `mcp-remote` bridge connects to Apify over Streamable HTTP.

```json
{
  "mcpServers": {
    "global-kyb-entity-resolver": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://mcp.apify.com/?actors=wuzhu/global-kyb-entity-resolver-mcp",
        "--transport", "http-only",
        "--header", "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer <YOUR_APIFY_TOKEN>" }
    }
  }
}
```

Alternatively, for OAuth, in **Settings → Connectors**, add a custom connector named `global-kyb-entity-resolver`. Paste this URL and sign in with Apify via OAuth.

```text
https://mcp.apify.com/?actors=wuzhu/global-kyb-entity-resolver-mcp
```

### Cursor (native remote HTTP)

Save in `~/.cursor/mcp.json` and enable the server in Cursor.

```json
{
  "mcpServers": {
    "global-kyb-entity-resolver": {
      "url": "https://mcp.apify.com/?actors=wuzhu/global-kyb-entity-resolver-mcp",
      "headers": { "Authorization": "Bearer <YOUR_APIFY_TOKEN>" }
    }
  }
}
```

### Windsurf

Save in `~/.codeium/windsurf/mcp_config.json` and refresh Cascade’s MCP servers.

```json
{
  "mcpServers": {
    "global-kyb-entity-resolver": {
      "serverUrl": "https://mcp.apify.com/?actors=wuzhu/global-kyb-entity-resolver-mcp",
      "headers": { "Authorization": "Bearer <YOUR_APIFY_TOKEN>" }
    }
  }
}
```

### Claude Code

Run from your project directory, then check the connection with `/mcp` in Claude Code.

```sh
claude mcp add --transport http global-kyb-entity-resolver "https://mcp.apify.com/?actors=wuzhu/global-kyb-entity-resolver-mcp" --header "Authorization: Bearer <YOUR_APIFY_TOKEN>"
```

## Input

Example prompt — “Screen Apple Distribution International in Ireland. Show its ultimate parent, two SEC filings and any SDN candidates. Report any source errors.”

For a batch, use the same tool with a list.

```json
{
  "queries": ["Siemens AG", "BANCO NACIONAL DE CUBA", "54930027SQL2KPSDBM58", "CIK320193"],
  "ofacMinScore": 0.9
}
```

| Field | Type and default | Meaning |
| --- | --- | --- |
| `queries` | 1–100 nonempty strings | Company names, LEIs, CIKs or ticker symbols. Takes precedence over `query`. |
| `query` | string | Single input when the list is omitted. |
| `countryCode` | optional ISO-2 | Restrict GLEIF name searches by legal address. |
| `includeParentOwnership` | boolean, true | Follow available direct and ultimate parent links. |
| `includeSecFilings` | boolean, true | Enable issuer matching and filings. |
| `includeOfacScreening` | boolean, true | Screen the input, GLEIF names and available parent names. |
| `ofacMinScore` | number, 0.84 | Minimum similarity, 0.5–1 inclusive. |
| `maxFilings` | integer, 5 | Return 1–20 recent filings when available. |

## Read the output

| Fields | Interpretation |
| --- | --- |
| `query`, `fetchedAt`, `disclaimer` | Original search term, UTC resolution time and scope of use. |
| `lei`, `legalName`, `otherNames`, `countryCode`, `entityStatus`, `registrationStatus`, `matchConfidence` | [GLEIF](https://api.gleif.org/) candidate. A direct LEI or exact normalized match scores 1, equal name cores score 0.95. Scores measure similarity, not probability. |
| `directParent`, `ultimateParent` | Each contains LEI, legal name and country when reported. Missing links return null. These relationships do not establish beneficial ownership. |
| `secProfile` | [SEC EDGAR](https://www.sec.gov/edgar/search/) CIK, entityName, tickers, exchanges, SIC, sicDescription, category and latestFilings with form, filingDate, accessionNumber and archive URL. Check matchedVia for entity, ultimate_parent or direct_parent. |
| `sanctionsScreening` | Minimum score and up to five [OFAC SDN](https://www.treasury.gov/ofac/downloads/sdn.csv) matches with uid, name, matchedTerm, score, program and sdnType. An empty matches array means screening completed without candidates above the threshold. |
| `sourceErrors` | Errors keyed by gleif, directParent, ultimateParent, sec or ofac. A null profile or screening can reflect a disabled or unavailable source. Check errors before relying on a result. |

GLEIF searches legal names first, then full text and the suffix-stripped core name for weak or missing results (requiring at least 0.65 similarity), bridging abbreviated legal forms such as `CORP`, `LTD`, and `AG`. SEC accepts direct CIKs, exact tickers and names scoring at least 0.90. When a ticker or CIK resolves directly in SEC while GLEIF is missing or below 0.85 confidence, the resolver re-queries GLEIF using the SEC issuer legal name and includes that legal name in OFAC screening. Filings prioritize 10-K, 10-Q, 8-K, 20-F, 6-K, D and S-1, newest first within each priority group.

Review `INACTIVE_ENTITY`, `LAPSED_LEI_RENEWAL`, `NO_GLEIF_RECORD_FOUND` and `LOW_MATCH_CONFIDENCE` (below 0.85) before accepting an identity. `SEC_MATCHED_VIA_PARENT` indicates indirect filing attribution. `OFAC_POTENTIAL_HIT` requires manual review, including which input or parent name generated the hit.

## Pay per event pricing

**No match, no charge.** Base rate on [Apify Store](https://apify.com/wuzhu/global-kyb-entity-resolver-mcp): **$0.015 per `entity-verified`** event. The Actor attempts one charge after storing a row with a GLEIF result, SEC profile or SDN candidate, even when multiple sources match. Rows with no matches incur no event charge. A low-confidence candidate can count. The event name is a billing identifier only. Billing failures are logged and do not discard saved records. Local CLI runs incur no Apify event charges.

## Local development

Use Node.js 20+ and npm. The Dockerfile builds and runs on Node 22.

```sh
npm install
npm test
npm run smoke:live
npm run --silent cli -- --queries "Apple Distribution International,Siemens AG"
npm run --silent cli -- --query "Apple, Inc." --countryCode US
npm run --silent cli -- --queries '["Apple, Inc.","AAPL"]'
```

For the SDK entry point, save input JSON in `storage/key_value_stores/default/INPUT.json`, run `npm run build && npm start` and inspect `storage/datasets/default/`. The CLI prints JSON without invoking billing. The SEC directory and SDN CSV are cached for six hours in memory and in `.tmp_cache` locally or the named Apify store `global-kyb-public-cache`. SEC and GLEIF requests are paced per process at 8 and 10 requests per second respectively.

## Limitations

This public registry screening aid does not provide legal advice or statutory compliance certification. Coverage varies by jurisdiction. The SDN index covers primary names and aliases extracted from CSV remarks, and may miss transliterations, short variants or names without shared index terms. It does not cover every sanctions list or ownership rule. Cached records may lag updates. Confirm identities, current list status and relevant parent relationships with the official sources before making a decision.
