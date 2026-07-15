const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
global.window = {
  POLYPILOT_CONFIG: {
    apiBase: "",
    gammaBase: "https://gamma-api.polymarket.com",
    marketPageSize: 20,
    useLiveMarkets: false,
  },
};

vm.runInThisContext(fs.readFileSync(path.join(root, "api.js"), "utf8"));

(async () => {
  const trending = await window.PolyPilotAPI.getMarkets({ category: "trending", limit: 20 });
  const crypto = await window.PolyPilotAPI.getMarkets({ category: "crypto", limit: 20 });
  const search = await window.PolyPilotAPI.getMarkets({ category: "trending", search: "Bitcoin", limit: 20 });

  if (trending.items.length < 4) throw new Error("Trending fallback is incomplete");
  if (!crypto.items.every((market) => market.category === "Crypto")) throw new Error("Crypto category filter failed");
  if (!search.items.some((market) => market.question.includes("Bitcoin"))) throw new Error("Search filter failed");
  if (!trending.items.every((market) => market.outcomes.length === 2 && market.prices.length === 2)) throw new Error("Binary market contract failed");

  console.log("API smoke test: OK");
})();
