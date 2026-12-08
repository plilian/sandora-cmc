import { handle, json, limit } from "@/lib/http";
import { getGateway } from "@/lib/cmc";

/** Fixed BTC/ETH snapshot for the home page. Not a general CMC proxy: no user-controlled parameters. */
export const GET = handle(async () => {
  await limit("snapshot", 60);
  const r = await getGateway().quotes([1, 1027]);
  if (!r.ok) return json({ ok: false, error: r.error.message, attribution: "Data provided by CoinMarketCap" }, { status: 200 });
  return json({
    ok: true,
    fixture: r.meta.fixture,
    notice: r.meta.notice ?? null,
    attribution: r.meta.attribution,
    sourceTimestamp: r.meta.sourceTimestamp,
    rows: r.data.map((q) => ({ cmcId: q.cmcId, symbol: q.symbol, name: q.name, price: q.priceUsd, change24h: q.percentChange24h, volume24h: q.volume24hUsd, marketCap: q.marketCapUsd, lastUpdated: q.lastUpdated })),
  });
});
