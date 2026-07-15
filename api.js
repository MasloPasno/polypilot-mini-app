(function attachPolyPilotApi() {
  const config = window.POLYPILOT_CONFIG || {};
  const fallbackMarkets = [
    { id: "preview-btc-100k", question: "Will Bitcoin reach $100,000 before the end of 2026?", category: "Crypto", outcomes: ["Yes", "No"], prices: [0.64, 0.36], volume: 18400000, liquidity: 950000, endDate: "2026-12-31T23:59:59Z", image: "", slug: "bitcoin-100k-preview", source: "preview" },
    { id: "preview-fed", question: "Will the Federal Reserve cut rates at its next meeting?", category: "Politics", outcomes: ["Yes", "No"], prices: [0.43, 0.57], volume: 12700000, liquidity: 710000, endDate: "2026-09-16T18:00:00Z", image: "", slug: "fed-rate-cut-preview", source: "preview" },
    { id: "preview-world-cup", question: "Will Spain win the 2026 FIFA World Cup?", category: "Sports", outcomes: ["Yes", "No"], prices: [0.2, 0.8], volume: 9200000, liquidity: 680000, endDate: "2026-07-19T23:00:00Z", image: "", slug: "spain-world-cup-preview", source: "preview" },
    { id: "preview-ai", question: "Will a new frontier AI model launch before September?", category: "Tech", outcomes: ["Yes", "No"], prices: [0.71, 0.29], volume: 5100000, liquidity: 390000, endDate: "2026-08-31T23:59:59Z", image: "", slug: "frontier-ai-preview", source: "preview" },
    { id: "preview-eth", question: "Will Ethereum outperform Bitcoin this month?", category: "Crypto", outcomes: ["Yes", "No"], prices: [0.38, 0.62], volume: 4600000, liquidity: 340000, endDate: "2026-07-31T23:59:59Z", image: "", slug: "eth-outperform-preview", source: "preview" },
  ];

  function parseArray(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string") return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function inferCategory(market, parentEvent = null) {
    const event = parentEvent || (Array.isArray(market.events) ? market.events[0] : null);
    const raw = market.category || event?.category || event?.tags?.[0]?.label || "Market";
    return String(raw || "Market");
  }

  function normalizeMarket(market, parentEvent = null) {
    const outcomes = parseArray(market.outcomes).map(String);
    const prices = parseArray(market.outcomePrices).map(Number);
    if (outcomes.length !== 2 || prices.length !== 2 || prices.some((price) => !Number.isFinite(price))) return null;
    const event = parentEvent || (Array.isArray(market.events) ? market.events[0] : null);
    return {
      id: String(market.id || market.conditionId || market.slug),
      question: String(market.question || event?.title || "Untitled market"),
      category: inferCategory(market, event),
      outcomes,
      prices: prices.map((price) => Math.max(0.001, Math.min(0.999, price))),
      volume: Number(market.volumeNum ?? market.volume ?? 0),
      liquidity: Number(market.liquidityNum ?? market.liquidity ?? 0),
      endDate: market.endDate || market.endDateIso || event?.endDate || null,
      image: market.image || market.icon || event?.image || event?.icon || "",
      slug: event?.slug || market.slug || "",
      description: String(market.description || event?.description || ""),
      resolutionSource: market.resolutionSource || event?.resolutionSource || "",
      active: Boolean(market.active ?? event?.active),
      closed: Boolean(market.closed ?? event?.closed),
      url: event?.slug ? `https://polymarket.com/event/${event.slug}` : market.slug ? `https://polymarket.com/event/${market.slug}` : "https://polymarket.com",
      source: "live",
    };
  }

  function matchesCategory(market, category) {
    if (category === "trending") return true;
    const haystack = `${market.category} ${market.question}`.toLowerCase();
    const keywords = {
      crypto: ["crypto", "bitcoin", "btc", "ethereum", "eth", "solana", "sol", "dogecoin", "doge"],
      politics: ["politic", "president", "election", "congress", "senate", "government", "minister", "trump"],
      sports: ["sport", "world cup", "nba", "nfl", "nhl", "mlb", "fifa", "championship", "win the"],
      tech: ["tech", "ai ", "artificial intelligence", "openai", "apple", "google", "microsoft", "tesla", "spacex"],
    }[category] || [category];
    return keywords.some((keyword) => haystack.includes(keyword));
  }

  function telegramHeaders() {
    const initData = window.Telegram?.WebApp?.initData;
    return initData ? { "X-Telegram-Init-Data": initData } : {};
  }

  async function backendRequest(path, options = {}) {
    if (!config.apiBase) throw new Error("BACKEND_NOT_CONFIGURED");
    const response = await fetch(`${String(config.apiBase).replace(/\/$/, "")}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...telegramHeaders(), ...(options.headers || {}) },
    });
    if (!response.ok) throw new Error(`BACKEND_${response.status}`);
    return response.json();
  }

  async function getMarkets({ category = "trending", search = "", offset = 0, limit = 20 } = {}) {
    if (config.apiBase) {
      const query = new URLSearchParams({ category, search, offset: String(offset), limit: String(limit) });
      const data = await backendRequest(`/api/markets?${query}`);
      return { items: data.items || data.markets || [], hasMore: Boolean(data.has_more ?? data.hasMore), source: "backend" };
    }

    if (config.useLiveMarkets !== false) {
      try {
        if (search.trim()) {
          const page = Math.floor(offset / limit) + 1;
          const searchQuery = new URLSearchParams({ q: search.trim(), limit_per_type: String(limit), page: String(page), events_status: "active", keep_closed_markets: "0", search_profiles: "false", search_tags: "false", optimized: "true" });
          const searchResponse = await fetch(`${config.gammaBase}/public-search?${searchQuery}`);
          if (!searchResponse.ok) throw new Error(`SEARCH_${searchResponse.status}`);
          const searchData = await searchResponse.json();
          const seen = new Set();
          const items = (searchData.events || []).flatMap((event) => (event.markets || []).map((market) => normalizeMarket(market, event))).filter((market) => market && !seen.has(market.id) && seen.add(market.id));
          return { items: items.slice(0, limit), hasMore: Boolean(searchData.pagination?.hasMore), source: "polymarket" };
        }
        const needsLocalFilter = Boolean(search.trim()) || category !== "trending";
        const fetchLimit = needsLocalFilter ? Math.max(100, limit) : limit;
        const fetchOffset = needsLocalFilter ? 0 : offset;
        const query = new URLSearchParams({ closed: "false", limit: String(fetchLimit), offset: String(fetchOffset), order: "volumeNum", ascending: "false" });
        const response = await fetch(`${config.gammaBase}/markets?${query}`);
        if (!response.ok) throw new Error(`GAMMA_${response.status}`);
        let items = (await response.json()).map(normalizeMarket).filter(Boolean);
        const needle = search.trim().toLowerCase();
        if (needle) items = items.filter((market) => market.question.toLowerCase().includes(needle));
        if (category !== "trending") items = items.filter((market) => matchesCategory(market, category));
        if (needsLocalFilter) {
          const page = items.slice(offset, offset + limit);
          return { items: page, hasMore: items.length > offset + limit, source: "polymarket" };
        }
        return { items, hasMore: items.length === limit, source: "polymarket" };
      } catch (error) {
        console.warn("Live market feed unavailable", error);
      }
    }

    const needle = search.trim().toLowerCase();
    const filtered = fallbackMarkets.filter((market) => {
      const matchesSearch = !needle || market.question.toLowerCase().includes(needle);
      const matchesCategory = category === "trending" || market.category.toLowerCase() === category.toLowerCase();
      return matchesSearch && matchesCategory;
    });
    return { items: filtered.slice(offset, offset + limit), hasMore: false, source: "preview" };
  }

  async function getMarket(marketId) {
    if (config.apiBase) return backendRequest(`/api/markets/${encodeURIComponent(marketId)}`);
    const response = await fetch(`${config.gammaBase}/markets/${encodeURIComponent(marketId)}`);
    if (!response.ok) throw new Error(`MARKET_${response.status}`);
    const market = normalizeMarket(await response.json());
    if (!market) throw new Error("MARKET_NOT_BINARY");
    return market;
  }

  async function getMarketResolution(marketId) {
    const market = await getMarket(marketId);
    const winnerIndex = market.prices.findIndex((price) => price >= .99);
    return {
      resolved: winnerIndex >= 0,
      winner: winnerIndex >= 0 ? market.outcomes[winnerIndex] : null,
      closed: market.closed,
      prices: market.prices,
      market,
    };
  }

  window.PolyPilotAPI = Object.freeze({
    config,
    getMarkets,
    getMarket,
    getMarketResolution,
    backendRequest,
    placeDemoOrder(payload) { return backendRequest("/api/demo/orders", { method: "POST", body: JSON.stringify(payload) }); },
  });
})();
