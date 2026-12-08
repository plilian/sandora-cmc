import "server-only";
import type { CmcGateway, GatewayCallContext } from "../cmc/gateway";
import type { Holding, ResolvedAsset } from "../agents/contract";
import type { TaskIntent } from "./intent";

const STABLES = new Set(["USDT", "USDC", "DAI", "FDUSD", "USDE", "TUSD", "PYUSD", "USDS", "FRAX", "USDD", "RLUSD", "USD1"]);

export interface ResolutionResult {
  assets: ResolvedAsset[];
  holdings: Holding[];
  ambiguities: string[];
  unresolved: string[];
  evidence: Array<{ requestId: string; endpoint: string; fixture: boolean }>;
}

/**
 * Resolves user-mentioned assets to CoinMarketCap identities. Symbols are ambiguous on CMC (many assets share
 * a ticker), so the active asset with the best CMC rank is selected and the alternatives are recorded.
 * Contract addresses are resolved through DEX search and keep their chain.
 */
export async function resolveEntities(gw: CmcGateway, intent: TaskIntent, ctx: GatewayCallContext): Promise<ResolutionResult> {
  const out: ResolutionResult = { assets: [], holdings: [], ambiguities: [], unresolved: [], evidence: [] };
  const symbols = [...new Set(intent.assets.filter((a) => a.symbol && !a.contractAddress).map((a) => a.symbol!.toUpperCase()))];
  for (const c of intent.claimsToCheck) if (!symbols.includes(c.symbol.toUpperCase())) symbols.push(c.symbol.toUpperCase());

  if (symbols.length) {
    const map = await gw.map(symbols, ctx);
    out.evidence.push({ requestId: map.meta.requestId, endpoint: map.meta.endpoint, fixture: map.meta.fixture });
    if (!map.ok) {
      out.ambiguities.push(`Entity resolution unavailable (${map.error.message}); symbols could not be mapped to CoinMarketCap IDs.`);
      out.unresolved.push(...symbols);
    } else {
      for (const sym of symbols) {
        const matches = map.data.filter((m) => m.symbol.toUpperCase() === sym && m.isActive).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
        if (!matches.length) {
          out.unresolved.push(sym);
          continue;
        }
        const best = matches[0];
        if (matches.length > 1) {
          out.ambiguities.push(
            `${sym} matches ${matches.length} assets on CoinMarketCap; using ${best.name} (CMC ID ${best.cmcId}, rank ${best.rank ?? "n/a"}). Others: ${matches
              .slice(1, 4)
              .map((m) => `${m.name} (ID ${m.cmcId})`)
              .join(", ")}.`,
          );
        }
        out.assets.push({
          key: `cmc:${best.cmcId}`,
          cmcId: best.cmcId,
          symbol: best.symbol,
          name: best.name,
          slug: best.slug,
          kind: STABLES.has(best.symbol.toUpperCase()) ? "stablecoin" : best.platform ? "token" : "coin",
          chain: best.platform?.slug ?? null,
          contractAddress: best.platform?.tokenAddress?.toLowerCase() ?? null,
          pegTarget: STABLES.has(best.symbol.toUpperCase()) ? 1 : null,
        });
      }
    }
  }

  for (const a of intent.assets.filter((x) => x.contractAddress)) {
    const chain = a.chain ?? "ethereum";
    const s = await gw.dexSearch(a.contractAddress!, ctx, undefined);
    out.evidence.push({ requestId: s.meta.requestId, endpoint: s.meta.endpoint, fixture: s.meta.fixture });
    const hit = s.ok ? s.data.find((t) => t.address?.toLowerCase() === a.contractAddress!.toLowerCase()) : undefined;
    if (!s.ok) out.ambiguities.push(`Token lookup unavailable (${s.error.message}); continuing with the address as given.`);
    out.assets.push({
      key: `dex:${hit?.chain ?? chain}:${a.contractAddress!.toLowerCase()}`,
      cmcId: hit?.cmcId ?? null,
      symbol: hit?.symbol ?? a.symbol ?? "TOKEN",
      name: hit?.name ?? a.name,
      slug: null,
      kind: "token",
      chain: hit?.chain ?? chain,
      contractAddress: a.contractAddress!.toLowerCase(),
      pegTarget: null,
    });
    if (hit?.chain && a.chain && hit.chain !== a.chain) out.ambiguities.push(`Contract ${a.contractAddress} was found on ${hit.chain}, not ${a.chain}.`);
  }

  for (const a of intent.assets) {
    if (!a.quantity) continue;
    const resolved = a.contractAddress
      ? out.assets.find((r) => r.contractAddress === a.contractAddress!.toLowerCase())
      : out.assets.find((r) => r.symbol.toUpperCase() === a.symbol?.toUpperCase());
    if (resolved && /^\d+(\.\d+)?$/.test(a.quantity)) out.holdings.push({ assetKey: resolved.key, quantity: a.quantity });
  }
  return out;
}
