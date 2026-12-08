/**
 * Catalog of official CoinMarketCap Skills that creators can enable in Agent Studio.
 *
 * Skills are pinned to a reviewed commit of coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap.
 * Sandora does not download or execute skill files at runtime. Enabling a skill grants the agent the
 * gateway tools listed in `grants` and adds the short, reviewed guidance below to its instructions.
 */

export const SKILLS_REPO = "https://github.com/coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap";
export const SKILLS_PINNED_COMMIT = "a1eb84fc6015e389ebffe14440b9bc39d02ae604";
export const SKILLS_LICENSE = "MIT";

export interface SkillDef {
  id: string;
  name: string;
  family: "api" | "mcp" | "x402";
  description: string;
  grants: string[];
  guidance: string;
  status: "supported" | "unsupported";
  unsupportedReason?: string;
}

export const CMC_SKILLS: SkillDef[] = [
  {
    id: "cmc-api-crypto",
    name: "Cryptocurrency API",
    family: "api",
    description: "Listings, quotes, market context for cryptocurrencies by CMC ID.",
    grants: ["cmc.quotes", "cmc.listings"],
    guidance: "Resolve assets to CMC IDs before requesting quotes. Never rely on ambiguous symbols. Quote values in USD with their source timestamp.",
    status: "supported",
  },
  {
    id: "cmc-api-dex",
    name: "DEX API",
    family: "api",
    description: "On-chain token data: search, pools, liquidity history and security indicators.",
    grants: ["cmc.dex_search", "cmc.dex_pools", "cmc.dex_liquidity", "cmc.dex_security", "cmc.dex_pair"],
    guidance: "Identify tokens by chain and contract address. Security indicators are signals, never a guarantee of safety.",
    status: "supported",
  },
  {
    id: "cmc-api-market",
    name: "Market API",
    family: "api",
    description: "Global market metrics: total market cap, volume, dominance and the CMC Fear & Greed index.",
    grants: ["cmc.global", "cmc.fear_greed"],
    guidance: "Use global metrics for market-wide context. Do not present correlations as causes.",
    status: "supported",
  },
  {
    id: "cmc-api-derivatives",
    name: "Derivatives (Pro API)",
    family: "api",
    description: "Perpetual markets, open interest, funding rates and liquidations (Pro API v5 derivatives endpoints).",
    grants: ["cmc.derivatives", "cmc.liquidations", "cmc.liquidations_total"],
    guidance: "Report funding rates as provided. Never assume a funding interval or exchange fee that the data does not include.",
    status: "supported",
  },
  {
    id: "cmc-mcp",
    name: "CMC MCP",
    family: "mcp",
    description: "Technical analysis, narratives and global derivatives via CoinMarketCap's MCP server.",
    grants: ["mcp.get_global_crypto_derivatives_metrics", "mcp.get_crypto_technical_analysis", "mcp.trending_crypto_narratives"],
    guidance: "MCP tools are called through the Sandora gateway; results are attributed to CoinMarketCap with their timestamp.",
    status: "supported",
  },
  {
    id: "cmc-x402",
    name: "CMC x402",
    family: "x402",
    description: "Pay-per-request CMC data. Payments are made by the platform gateway, never by the agent.",
    grants: [],
    guidance: "",
    status: "unsupported",
    unsupportedReason:
      "Agents cannot hold wallets on Sandora. The platform gateway uses x402 on the agent's behalf when it is the configured access method.",
  },
  {
    id: "cmc-api-exchange",
    name: "Exchange API",
    family: "api",
    description: "Exchange metadata and volumes.",
    grants: [],
    guidance: "",
    status: "unsupported",
    unsupportedReason: "No Sandora capability currently requires exchange endpoints; not exposed to avoid unnecessary credit use.",
  },
];

export function skillById(id: string) {
  return CMC_SKILLS.find((s) => s.id === id);
}
