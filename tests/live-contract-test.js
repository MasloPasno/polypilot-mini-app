const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
global.window = {
  location: { href: "https://example.test/app" },
  POLYPILOT_CONFIG: {
    apiBase: "",
    gammaBase: "https://gamma-api.polymarket.com",
    marketPageSize: 20,
    useLiveMarkets: true,
  },
};

global.fetch = async (url) => {
  if (String(url).includes("/public-search")) {
    return {
      ok: true,
      async json() {
        return {
          events: [
            {
              slug: "bitcoin-test-event",
              title: "Bitcoin test event",
              category: "Crypto",
              description: "Resolves from the official source.",
              resolutionSource: "https://example.test/source",
              active: true,
              markets: [
                {
                  id: "market-1",
                  question: "Will Bitcoin rise?",
                  outcomes: '["Yes","No"]',
                  outcomePrices: '["0.62","0.38"]',
                  volumeNum: 1000,
                  liquidityNum: 500,
                  endDate: "2026-12-31T23:59:59Z",
                  closed: false,
                },
              ],
            },
          ],
          pagination: { hasMore: false },
        };
      },
    };
  }

  if (String(url).includes("/markets/market-1")) {
    return {
      ok: true,
      async json() {
        return {
          id: "market-1",
          question: "Will Bitcoin rise?",
          outcomes: '["Yes","No"]',
          outcomePrices: '["1","0"]',
          volumeNum: 1000,
          liquidityNum: 500,
          closed: true,
        };
      },
    };
  }

  throw new Error(`Unexpected URL: ${url}`);
};

vm.runInThisContext(fs.readFileSync(path.join(root, "api.js"), "utf8"));

(async () => {
  const search = await window.PolyPilotAPI.getMarkets({ search: "Bitcoin", limit: 20 });
  if (search.items.length !== 1) throw new Error("Global search did not flatten event markets");
  if (search.items[0].category !== "Crypto") throw new Error("Parent event category was lost");
  if (!search.items[0].description) throw new Error("Market rules were not preserved");

  const resolution = await window.PolyPilotAPI.getMarketResolution("market-1");
  if (!resolution.resolved || resolution.winner !== "Yes") throw new Error("Market settlement contract failed");

  console.log("Live search and settlement contract: OK");
})();
