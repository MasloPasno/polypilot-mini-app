const tg = window.Telegram?.WebApp;
const API = window.PolyPilotAPI;
const DAY_MS = 86400000;
const STORAGE_KEY = "polypilot_mini_app_v5";

if (tg) {
  tg.ready();
  tg.expand();
  tg.setHeaderColor?.("#020817");
  tg.setBackgroundColor?.("#020817");
}

const PLAN_RULES = {
  free: { label: "Free", trialDays: 3, topUp: "trial" },
  standard: { label: "Standard", trialDays: null, topUp: false },
  pro: { label: "Pro", trialDays: null, topUp: true },
  unlimited: { label: "Unlimited", trialDays: null, topUp: true },
};

function loadState() {
  const initial = { version: 5, plan: "free", trialStartedAt: Date.now(), balance: 5000, pnl: 0, positions: [], nftNotify: false };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved?.version === 5) return { ...initial, ...saved, positions: Array.isArray(saved.positions) ? saved.positions : [] };
    const legacy = JSON.parse(localStorage.getItem("polypilot_mini_app_v4") || "null");
    if (legacy?.version === 4) {
      const legacyPositions = Array.isArray(legacy.positions) ? legacy.positions : [];
      const cryptoRefund = legacyPositions.filter((item) => item.kind === "crypto" && item.status === "open").reduce((sum, item) => sum + Number(item.amount || 0), 0);
      return { ...initial, plan: legacy.plan || "free", trialStartedAt: legacy.trialStartedAt || Date.now(), balance: Number(legacy.balance || 0) + cryptoRefund, pnl: Number(legacy.pnl || 0), positions: legacyPositions.filter((item) => item.kind !== "crypto"), nftNotify: Boolean(legacy.nftNotify) };
    }
  } catch (_) {
    return initial;
  }
  return initial;
}

const state = loadState();
const telegramUser = tg?.initDataUnsafe?.user;
const displayName = telegramUser?.first_name || telegramUser?.username || "Trader";
const username = telegramUser?.username ? `@${telegramUser.username}` : "Telegram user";
document.querySelector("#profileName").textContent = displayName;
document.querySelector("#profileUsername").textContent = username;
document.querySelector("#avatarInitial").textContent = displayName.slice(0, 1).toUpperCase();

function saveState() {
  if (!API.config.apiBase) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function money(value, decimals = 2) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Number(value) || 0);
}

function compactMoney(value) {
  const number = Number(value) || 0;
  if (number >= 1e9) return `$${(number / 1e9).toFixed(1)}B`;
  if (number >= 1e6) return `$${(number / 1e6).toFixed(1)}M`;
  if (number >= 1e3) return `$${(number / 1e3).toFixed(1)}K`;
  return money(number, 0);
}

function safeExternalUrl(value, fallback = "https://polymarket.com") {
  try {
    const url = new URL(String(value || ""), window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : fallback;
  } catch (_) {
    return fallback;
  }
}

function trialInfo() {
  const rule = PLAN_RULES[state.plan] || PLAN_RULES.free;
  if (!rule.trialDays) return { active: true, daysLeft: null, progress: 100 };
  const total = rule.trialDays * DAY_MS;
  const remaining = Math.max(0, total - (Date.now() - state.trialStartedAt));
  return { active: remaining > 0, daysLeft: Math.max(0, Math.ceil(remaining / DAY_MS)), progress: Math.max(0, Math.min(100, remaining / total * 100)) };
}

function canTrade() { return state.plan !== "free" || trialInfo().active; }
function canTopUp() {
  const rule = (PLAN_RULES[state.plan] || PLAN_RULES.free).topUp;
  return rule === true || (rule === "trial" && trialInfo().active);
}

const toast = document.querySelector("#toast");
let toastTimer;
function showToast(message, type = "success") {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
  tg?.HapticFeedback?.notificationOccurred(type);
}

const pages = [...document.querySelectorAll("[data-page]")];
const navButtons = [...document.querySelectorAll("[data-nav]")];
function openPage(name) {
  pages.forEach((page) => page.classList.toggle("active", page.dataset.page === name));
  navButtons.forEach((button) => button.classList.toggle("active", button.dataset.nav === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
  tg?.HapticFeedback?.selectionChanged();
  if (name === "demo" && !marketState.loaded) loadMarkets(true);
  if (name === "home") settlePositions(false);
}
navButtons.forEach((button) => button.addEventListener("click", () => openPage(button.dataset.nav)));
document.querySelectorAll("[data-open-page]").forEach((button) => button.addEventListener("click", () => openPage(button.dataset.openPage)));

const upgradeSheet = document.querySelector("#upgradeSheet");
function openUpgrade(title, text) {
  document.querySelector("#upgradeTitle").textContent = title;
  document.querySelector("#upgradeText").textContent = text;
  upgradeSheet.classList.add("open");
  upgradeSheet.setAttribute("aria-hidden", "false");
}
function closeUpgrade() { upgradeSheet.classList.remove("open"); upgradeSheet.setAttribute("aria-hidden", "true"); }
document.querySelectorAll("[data-close-upgrade]").forEach((button) => button.addEventListener("click", closeUpgrade));

function requireDemoAccess(amount) {
  if (!canTrade()) { openUpgrade("Free trial finished", "Upgrade your plan to continue using the Demo account."); return false; }
  if (!Number.isFinite(amount) || amount < 1) { showToast("Enter an amount of at least $1.", "error"); return false; }
  if (amount > state.balance) {
    if (state.balance <= 0 && !canTopUp()) openUpgrade("Demo balance empty", "Upgrade to Pro or Unlimited to refill your Demo balance.");
    else showToast("Your Demo balance is too low for this order.", "error");
    return false;
  }
  return true;
}

function renderAccount() {
  const rule = PLAN_RULES[state.plan] || PLAN_RULES.free;
  const trial = trialInfo();
  const openPositions = state.positions.filter((position) => position.status === "open");
  const openStake = openPositions.reduce((sum, position) => sum + Number(position.amount || 0), 0);
  const portfolioValue = state.balance + openStake;
  const trialText = state.plan === "free" ? (trial.active ? `${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"} of Demo access left` : "Demo trial expired") : `${rule.label} Demo access active`;
  document.querySelector("#headerBalance").textContent = money(state.balance, 0);
  document.querySelector("#homeBalance").textContent = money(state.balance);
  document.querySelector("#demoPageBalance").textContent = money(state.balance, 0);
  document.querySelector("#homePlan").textContent = `${rule.label.toUpperCase()} PLAN`;
  document.querySelector("#planMessage").textContent = trialText;
  document.querySelector("#portfolioValue").textContent = money(portfolioValue);
  document.querySelector("#homePnl").textContent = `${state.pnl >= 0 ? "+" : ""}${money(state.pnl)}`;
  document.querySelector("#homePnl").className = state.pnl >= 0 ? "positive" : "negative";
  document.querySelector("#homeOpenCount").textContent = String(openPositions.length);
  document.querySelector("#usageTitle").textContent = state.plan === "free" ? "Free Demo Trial" : `${rule.label} Plan`;
  document.querySelector("#usageDescription").textContent = state.plan === "standard" ? "One $5,000 Demo balance. Refills are not included." : state.plan === "free" ? "Unlimited paper trading and refills during your first 3 days." : "Demo trading and balance refills are enabled.";
  document.querySelector("#trialRemaining").textContent = state.plan === "free" ? (trial.active ? `${trial.daysLeft} days left` : "Expired") : "Active";
  document.querySelector("#trialProgress").style.width = `${state.plan === "free" ? trial.progress : 100}%`;
  renderHomePositions();
  saveState();
}

function positionResult(position) {
  if (position.status === "won") return { label: `WON +${money(position.profit || 0)}`, className: "won", sub: `Paid ${money(position.payout || 0)}` };
  if (position.status === "lost") return { label: `LOST ${money(-Math.abs(position.amount || 0))}`, className: "lost", sub: "Market resolved" };
  if (position.status === "refunded") return { label: "REFUNDED", className: "refunded", sub: `Returned ${money(position.payout || position.amount || 0)}` };
  return { label: `${String(position.outcome).toUpperCase()} ${money(position.amount || 0)}`, className: String(position.outcome).toLowerCase(), sub: `Potential ${money(position.potentialPayout || position.potential_payout || 0)}` };
}

function renderHomePositions() {
  const list = document.querySelector("#homePositionList");
  const positions = [...state.positions].sort((a, b) => new Date(b.createdAt || b.created_at || 0) - new Date(a.createdAt || a.created_at || 0));
  list.replaceChildren(...positions.slice(0, 12).map((position) => {
    const card = document.createElement("article");
    card.className = "home-position-card";
    const icon = document.createElement("span"); icon.className = "position-market-image"; icon.textContent = String(position.category || "M").slice(0, 1).toUpperCase();
    if (position.image) { const image = document.createElement("img"); image.src = position.image; image.alt = ""; image.onerror = () => image.remove(); icon.append(image); }
    const copy = document.createElement("div"); copy.className = "home-position-copy";
    const question = document.createElement("h3"); question.textContent = position.question;
    const meta = document.createElement("small"); meta.textContent = position.status === "open" ? `${Math.round(Number(position.price || 0) * 100)}c entry - ${closeLabel(position.endDate || position.end_date)}` : `Resolved ${position.settledAt ? new Date(position.settledAt).toLocaleDateString() : ""}`;
    copy.append(question, meta);
    const resultData = positionResult(position);
    const result = document.createElement("div"); result.className = `position-result ${resultData.className}`;
    const main = document.createElement("b"); main.textContent = resultData.label;
    const sub = document.createElement("small"); sub.textContent = resultData.sub;
    result.append(main, sub); card.append(icon, copy, result); return card;
  }));
  document.querySelector("#homePositionEmpty").classList.toggle("hidden", positions.length > 0);
}

const fundsSheet = document.querySelector("#fundsSheet");
let selectedFundAmount = 5000;
let fundsPending = false;
function openFunds() {
  if (!canTopUp()) {
    const text = state.plan === "standard" ? "Standard includes one Demo balance. Upgrade to Pro or Unlimited for refills." : "Your Free trial has ended. Upgrade to refill the Demo balance.";
    openUpgrade("Refill unavailable", text); return;
  }
  fundsSheet.classList.add("open"); fundsSheet.setAttribute("aria-hidden", "false");
}
function closeFunds() { fundsSheet.classList.remove("open"); fundsSheet.setAttribute("aria-hidden", "true"); }
document.querySelectorAll("[data-open-funds]").forEach((button) => button.addEventListener("click", openFunds));
document.querySelectorAll("[data-close-funds]").forEach((button) => button.addEventListener("click", closeFunds));
document.querySelectorAll("[data-fund]").forEach((button) => button.addEventListener("click", () => {
  selectedFundAmount = Number(button.dataset.fund);
  document.querySelector("#customFundAmount").value = "";
  document.querySelectorAll("[data-fund]").forEach((item) => item.classList.toggle("active", item === button));
  document.querySelector("#confirmFunds").textContent = `Add ${money(selectedFundAmount, 0)} to Demo`;
}));
document.querySelector("#customFundAmount").addEventListener("input", (event) => {
  selectedFundAmount = Math.max(0, Number(event.target.value) || 0);
  document.querySelectorAll("[data-fund]").forEach((item) => item.classList.remove("active"));
  document.querySelector("#confirmFunds").textContent = selectedFundAmount ? `Add ${money(selectedFundAmount, 0)} to Demo` : "Enter an amount";
});
document.querySelector("#confirmFunds").addEventListener("click", async () => {
  if (fundsPending || selectedFundAmount < 1) return showToast("Choose a valid amount.", "error");
  fundsPending = true; document.querySelector("#confirmFunds").disabled = true;
  try {
    if (API.config.apiBase) {
      await API.backendRequest("/api/demo/top-up", { method: "POST", body: JSON.stringify({ amount: selectedFundAmount, idempotency_key: `topup-${Date.now()}` }) });
      await syncBackendAccount();
    } else { state.balance += selectedFundAmount; saveState(); }
    closeFunds(); renderAccount(); showToast(`${money(selectedFundAmount, 0)} added to Demo balance.`);
  } catch (_) { showToast("Balance refill is temporarily unavailable.", "error"); }
  finally { fundsPending = false; document.querySelector("#confirmFunds").disabled = false; }
});

const marketState = { items: [], category: "trending", search: "", offset: 0, loaded: false, hasMore: false, requestId: 0 };
function marketInitial(category) { return String(category || "M").trim().slice(0, 1).toUpperCase(); }
function closeLabel(endDate) {
  if (!endDate) return "Open market";
  const diff = new Date(endDate).getTime() - Date.now();
  if (!Number.isFinite(diff)) return "Open market";
  if (diff <= 0) return "Awaiting resolution";
  const days = Math.ceil(diff / DAY_MS);
  if (days <= 1) return "Closes today";
  if (days < 30) return `${days}d left`;
  return new Date(endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function renderMarketCard(market) {
  const card = document.createElement("article"); card.className = "market-card";
  const head = document.createElement("button"); head.className = "market-card-head market-detail-trigger"; head.type = "button"; head.addEventListener("click", () => openMarketDetails(market));
  const imageWrap = document.createElement("span"); imageWrap.className = "market-image"; imageWrap.textContent = marketInitial(market.category);
  if (market.image) { const image = document.createElement("img"); image.src = market.image; image.alt = ""; image.loading = "lazy"; image.onerror = () => image.remove(); imageWrap.append(image); }
  const copy = document.createElement("div"); copy.className = "market-copy";
  const category = document.createElement("span"); category.className = "market-category"; category.textContent = String(market.category || "Market").toUpperCase();
  const question = document.createElement("h3"); question.textContent = market.question;
  const meta = document.createElement("div"); meta.className = "market-meta";
  const volume = document.createElement("span"); volume.textContent = `Volume ${compactMoney(market.volume)}`;
  const liquidity = document.createElement("span"); liquidity.textContent = `Liquidity ${compactMoney(market.liquidity)}`;
  meta.append(volume, liquidity); copy.append(category, question, meta);
  const arrow = document.createElement("i"); arrow.textContent = ">"; head.append(imageWrap, copy, arrow);
  const outcomes = document.createElement("div"); outcomes.className = "market-outcomes";
  market.outcomes.forEach((outcome, index) => { const button = document.createElement("button"); button.className = index === 0 ? "outcome-yes" : "outcome-no"; const label = document.createElement("span"); label.textContent = outcome; const price = document.createElement("b"); price.textContent = `${Math.round(market.prices[index] * 100)}c`; button.append(label, price); button.addEventListener("click", () => openMarketOrder(market, index)); outcomes.append(button); });
  const footer = document.createElement("footer"); const close = document.createElement("span"); close.textContent = closeLabel(market.endDate); const details = document.createElement("button"); details.textContent = "Rules & details"; details.addEventListener("click", () => openMarketDetails(market)); footer.append(close, details);
  card.append(head, outcomes, footer); return card;
}

function renderMarkets() {
  document.querySelector("#marketList").replaceChildren(...marketState.items.map(renderMarketCard));
  document.querySelector("#marketEmpty").classList.toggle("hidden", marketState.items.length > 0);
  document.querySelector("#loadMoreMarkets").classList.toggle("hidden", !marketState.hasMore);
}

async function loadMarkets(reset = false) {
  const requestId = ++marketState.requestId;
  if (reset) { marketState.offset = 0; marketState.items = []; }
  document.querySelector("#marketLoading").classList.remove("hidden"); document.querySelector("#marketEmpty").classList.add("hidden");
  try {
    const result = await API.getMarkets({ category: marketState.category, search: marketState.search, offset: marketState.offset, limit: API.config.marketPageSize || 20 });
    if (requestId !== marketState.requestId) return;
    marketState.items = reset ? result.items : [...marketState.items, ...result.items]; marketState.offset += result.items.length; marketState.hasMore = result.hasMore; marketState.loaded = true;
    document.querySelector("#marketSource").textContent = result.source === "polymarket" ? (marketState.search ? "Search results from Polymarket" : "Live Polymarket markets") : result.source === "backend" ? "Live PolyPilot market feed" : "Preview markets - backend not connected";
    renderMarkets();
  } catch (_) { if (requestId === marketState.requestId) { document.querySelector("#marketSource").textContent = "Market feed unavailable"; document.querySelector("#marketEmpty").classList.remove("hidden"); showToast("Could not load markets. Try Refresh.", "error"); } }
  finally { if (requestId === marketState.requestId) document.querySelector("#marketLoading").classList.add("hidden"); }
}

document.querySelectorAll("[data-category]").forEach((button) => button.addEventListener("click", () => { document.querySelectorAll("[data-category]").forEach((item) => item.classList.toggle("active", item === button)); marketState.category = button.dataset.category; loadMarkets(true); }));
let searchTimer;
document.querySelector("#marketSearch").addEventListener("input", (event) => { marketState.search = event.target.value.trim(); clearTimeout(searchTimer); searchTimer = setTimeout(() => loadMarkets(true), 400); });
document.querySelector("#clearSearch").addEventListener("click", () => { document.querySelector("#marketSearch").value = ""; marketState.search = ""; loadMarkets(true); });
document.querySelector("#refreshMarkets").addEventListener("click", () => loadMarkets(true));
document.querySelector("#loadMoreMarkets").addEventListener("click", () => loadMarkets(false));

const detailSheet = document.querySelector("#marketDetailSheet");
let detailMarket = null;
function fillMarketDetails(market) {
  detailMarket = market;
  document.querySelector("#detailCategory").textContent = String(market.category || "Market").toUpperCase();
  document.querySelector("#detailQuestion").textContent = market.question;
  const image = document.querySelector("#detailImage"); image.src = market.image || ""; image.classList.toggle("has-image", Boolean(market.image)); image.onerror = () => image.classList.remove("has-image");
  document.querySelector("#detailOutcomeA").textContent = market.outcomes[0]; document.querySelector("#detailOutcomeB").textContent = market.outcomes[1];
  document.querySelector("#detailPriceA").textContent = `${(market.prices[0] * 100).toFixed(1)}%`; document.querySelector("#detailPriceB").textContent = `${(market.prices[1] * 100).toFixed(1)}%`;
  document.querySelector("#detailVolume").textContent = compactMoney(market.volume); document.querySelector("#detailLiquidity").textContent = compactMoney(market.liquidity);
  document.querySelector("#detailEndDate").textContent = market.endDate ? new Date(market.endDate).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Not specified";
  document.querySelector("#detailDescription").textContent = market.description || "This market resolves according to the official Polymarket rules and resolution source. Open the original market for the complete conditions.";
  const resolution = document.querySelector("#detailResolution"); resolution.href = safeExternalUrl(market.resolutionSource, market.url); resolution.textContent = market.resolutionSource ? "View official resolution source" : "View source on Polymarket";
  document.querySelector("#detailPolymarketLink").href = safeExternalUrl(market.url);
  document.querySelector("#detailBuyA").textContent = `Buy ${market.outcomes[0]} ${Math.round(market.prices[0] * 100)}c`; document.querySelector("#detailBuyB").textContent = `Buy ${market.outcomes[1]} ${Math.round(market.prices[1] * 100)}c`;
}
async function openMarketDetails(market) {
  fillMarketDetails(market); detailSheet.classList.add("open"); detailSheet.setAttribute("aria-hidden", "false");
  if (market.source === "live" || market.source === "polymarket") { try { const fresh = await API.getMarket(market.id); if (detailSheet.classList.contains("open")) fillMarketDetails(fresh); } catch (_) {} }
}
function closeMarketDetails() { detailSheet.classList.remove("open"); detailSheet.setAttribute("aria-hidden", "true"); }
document.querySelectorAll("[data-close-detail]").forEach((button) => button.addEventListener("click", closeMarketDetails));
document.querySelector("#detailBuyA").addEventListener("click", () => { if (detailMarket) { closeMarketDetails(); openMarketOrder(detailMarket, 0); } });
document.querySelector("#detailBuyB").addEventListener("click", () => { if (detailMarket) { closeMarketDetails(); openMarketOrder(detailMarket, 1); } });

const orderSheet = document.querySelector("#marketOrderSheet");
let selectedMarket = null, selectedOutcomeIndex = 0, marketOrderPending = false;
function openMarketOrder(market, index) {
  selectedMarket = market; selectedOutcomeIndex = index;
  document.querySelector("#sheetCategory").textContent = String(market.category || "Market").toUpperCase(); document.querySelector("#sheetQuestion").textContent = market.question;
  const image = document.querySelector("#sheetImage"); image.classList.toggle("has-image", Boolean(market.image)); image.src = market.image || ""; image.onerror = () => image.classList.remove("has-image");
  document.querySelectorAll("[data-outcome-index]").forEach((button) => button.classList.toggle("active", Number(button.dataset.outcomeIndex) === index));
  document.querySelector("#sheetOutcomeA").textContent = `${market.outcomes[0].toUpperCase()} ${Math.round(market.prices[0] * 100)}c`; document.querySelector("#sheetOutcomeB").textContent = `${market.outcomes[1].toUpperCase()} ${Math.round(market.prices[1] * 100)}c`;
  updateMarketEstimate(); orderSheet.classList.add("open"); orderSheet.setAttribute("aria-hidden", "false"); tg?.HapticFeedback?.impactOccurred("light");
}
function closeMarketOrder() { orderSheet.classList.remove("open"); orderSheet.setAttribute("aria-hidden", "true"); }
document.querySelectorAll("[data-close-order]").forEach((button) => button.addEventListener("click", closeMarketOrder));
document.querySelectorAll("[data-outcome-index]").forEach((button) => button.addEventListener("click", () => { selectedOutcomeIndex = Number(button.dataset.outcomeIndex); document.querySelectorAll("[data-outcome-index]").forEach((item) => item.classList.toggle("active", item === button)); updateMarketEstimate(); }));
document.querySelectorAll(".amount-chips").forEach((container) => { const input = document.querySelector(`#${container.dataset.for}`); if (!input) return; container.querySelectorAll("[data-amount]").forEach((button) => button.addEventListener("click", () => { input.value = button.dataset.amount; container.querySelectorAll("[data-amount]").forEach((item) => item.classList.toggle("active", item === button)); input.dispatchEvent(new Event("input")); })); });
document.querySelector("#marketAmount").addEventListener("input", updateMarketEstimate);
function updateMarketEstimate() {
  if (!selectedMarket) return;
  const amount = Math.max(0, Number(document.querySelector("#marketAmount").value) || 0), price = selectedMarket.prices[selectedOutcomeIndex], shares = price > 0 ? amount / price : 0, payout = shares, profit = payout - amount, outcome = selectedMarket.outcomes[selectedOutcomeIndex];
  document.querySelector("#sheetEntry").textContent = money(price); document.querySelector("#sheetShares").textContent = shares.toFixed(2); document.querySelector("#sheetPayout").textContent = money(payout); document.querySelector("#sheetProfit").textContent = `+${money(profit)}`; document.querySelector("#confirmMarketOrder").textContent = `Buy ${outcome.toUpperCase()} with Demo Balance`;
}

async function persistOrder(position, payload) {
  if (API.config.apiBase) { await API.placeDemoOrder(payload); await syncBackendAccount(); }
  else { state.balance = Math.round((state.balance - position.amount) * 100) / 100; state.positions.unshift(position); saveState(); }
  renderAccount();
}
document.querySelector("#confirmMarketOrder").addEventListener("click", async () => {
  if (!selectedMarket || marketOrderPending) return;
  const amount = Math.round((Number(document.querySelector("#marketAmount").value) || 0) * 100) / 100;
  if (!requireDemoAccess(amount)) return;
  const price = selectedMarket.prices[selectedOutcomeIndex], outcome = selectedMarket.outcomes[selectedOutcomeIndex], idempotencyKey = `market-${selectedMarket.id}-${Date.now()}`;
  const position = { id: idempotencyKey, kind: "market", marketId: selectedMarket.id, question: selectedMarket.question, category: selectedMarket.category, image: selectedMarket.image, outcome, price, shares: amount / price, amount, potentialPayout: amount / price, endDate: selectedMarket.endDate, status: "open", createdAt: new Date().toISOString() };
  marketOrderPending = true; document.querySelector("#confirmMarketOrder").disabled = true;
  try { await persistOrder(position, { idempotency_key: idempotencyKey, market_id: selectedMarket.id, outcome, amount, expected_price: price }); closeMarketOrder(); openPage("home"); showToast(`${outcome} position opened for ${money(amount)}.`); }
  catch (_) { showToast("The Demo order could not be created.", "error"); }
  finally { marketOrderPending = false; document.querySelector("#confirmMarketOrder").disabled = false; }
});

let settlementPending = false;
async function settlePositions(notify = true) {
  if (settlementPending) return;
  settlementPending = true; document.querySelector("#settlementState").textContent = "Checking results...";
  try {
    if (API.config.apiBase) {
      try { await API.backendRequest("/api/demo/settle", { method: "POST", body: "{}" }); } catch (_) {}
      await syncBackendAccount(); renderAccount();
    } else {
      const open = state.positions.filter((position) => {
        if (position.kind !== "market" || position.status !== "open") return false;
        const endTime = new Date(position.endDate || position.end_date || 0).getTime();
        return !Number.isFinite(endTime) || endTime <= Date.now();
      }).slice(0, 20);
      const marketIds = [...new Set(open.map((position) => position.marketId).filter((id) => id && !String(id).startsWith("preview-")))];
      const checks = await Promise.allSettled(marketIds.map(async (id) => [id, await API.getMarketResolution(id)]));
      let changed = false;
      for (const check of checks) {
        if (check.status !== "fulfilled") continue;
        const [marketId, resolution] = check.value;
        if (!resolution.resolved) continue;
        state.positions.filter((position) => position.marketId === marketId && position.status === "open").forEach((position) => {
          const won = String(position.outcome).toLowerCase() === String(resolution.winner).toLowerCase();
          const payout = won ? Number(position.shares || 0) : 0;
          const profit = payout - Number(position.amount || 0);
          position.status = won ? "won" : "lost"; position.winner = resolution.winner; position.payout = Math.round(payout * 100) / 100; position.profit = Math.round(profit * 100) / 100; position.settledAt = new Date().toISOString();
          state.balance = Math.round((state.balance + payout) * 100) / 100; state.pnl = Math.round((state.pnl + profit) * 100) / 100; changed = true;
          if (notify) showToast(won ? `You won ${money(payout)} on a resolved market.` : `Market resolved ${resolution.winner}. Your position lost.`);
        });
      }
      if (changed) saveState(); renderAccount();
    }
    document.querySelector("#settlementState").textContent = "Results up to date";
  } catch (_) { document.querySelector("#settlementState").textContent = "Check pending"; }
  finally { settlementPending = false; }
}
setInterval(() => settlePositions(true), 60000);

async function syncBackendAccount() {
  if (!API.config.apiBase) return;
  const [account, positions] = await Promise.all([API.backendRequest("/api/demo/account"), API.backendRequest("/api/demo/positions")]);
  state.plan = account.plan_key || account.plan || "free"; state.balance = Number(account.balance ?? account.demo_balance ?? 0); state.pnl = Number(account.pnl ?? account.total_pnl ?? 0); state.trialStartedAt = account.trial_started_at ? new Date(account.trial_started_at).getTime() : state.trialStartedAt;
  const raw = positions.items || positions.positions || positions || [];
  state.positions = Array.isArray(raw) ? raw.map((position) => ({ ...position, marketId: position.marketId || position.market_id, potentialPayout: position.potentialPayout || position.potential_payout, endDate: position.endDate || position.end_date, createdAt: position.createdAt || position.created_at, status: String(position.status || "open").toLowerCase() })) : [];
}

document.querySelector("#notificationButton").addEventListener("click", () => showToast("No new alerts right now."));
document.querySelector("#subscriptionButton").addEventListener("click", () => showToast("Open Settings -> Subscriptions in the PolyPilot bot."));
document.querySelector("#upgradeButton").addEventListener("click", () => { closeUpgrade(); showToast("Open Settings -> Subscriptions in the PolyPilot bot."); });
document.querySelector("#supportButton").addEventListener("click", () => { const url = "https://t.me/xtkez"; if (tg?.openTelegramLink) tg.openTelegramLink(url); else window.open(url, "_blank", "noopener,noreferrer"); });
document.querySelector("#notifyNft").addEventListener("click", () => { state.nftNotify = !state.nftNotify; saveState(); document.querySelector("#notifyNft").textContent = state.nftNotify ? "Launch notification enabled" : "Notify me at launch"; showToast(state.nftNotify ? "NFT launch notification enabled." : "NFT launch notification disabled."); });

async function startApp() {
  if (API.config.apiBase) { try { await syncBackendAccount(); } catch (_) { showToast("Backend is offline. Account data may be outdated.", "error"); } }
  if (state.nftNotify) document.querySelector("#notifyNft").textContent = "Launch notification enabled";
  renderAccount(); await settlePositions(false);
}
startApp();
