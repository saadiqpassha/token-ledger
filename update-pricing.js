/**
 * Weekly pricing refresh.
 *
 * Data source: OpenRouter's public models endpoint. It's a free, no-auth,
 * CORS-friendly JSON API that aggregates current per-token pricing for
 * hundreds of models across OpenAI, Anthropic, Google, DeepSeek, Meta,
 * Mistral, and more — sourced from those providers' own rate cards.
 * https://openrouter.ai/api/v1/models
 *
 * This script runs inside GitHub Actions (server-side, on GitHub's runners),
 * NOT in any visitor's browser — so this has nothing to do with user privacy,
 * it's just how we keep the public pricing table fresh without a backend.
 *
 * IMPORTANT LIMITATION: OpenRouter's catalog doesn't 1:1 match every model
 * name/id we display (naming conventions differ, and OpenRouter's price can
 * include a small pass-through margin vs. a provider's own direct API).
 * Treat this as a "keep things roughly current automatically" mechanism,
 * not a guarantee of exact official pricing. Do a manual spot-check against
 * each vendor's pricing page every month or two (see README).
 */

const fs = require("fs");
const path = require("path");

const PRICING_PATH = path.join(__dirname, "..", "data", "pricing.json");
const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

// Map our internal model ids to the OpenRouter model id we should pull
// input/output pricing from. Add/adjust entries here as models change.
const ID_MAP = {
  gpt41nano: "openai/gpt-4.1-nano",
  gpt41mini: "openai/gpt-4.1-mini",
  gpt5mini: "openai/gpt-5-mini",
  gpt5: "openai/gpt-5",
  o4mini: "openai/o4-mini",
  gpt54: "openai/gpt-5.4",
  gpt55: "openai/gpt-5.5",
  haiku45: "anthropic/claude-haiku-4.5",
  sonnet5: "anthropic/claude-sonnet-5",
  opus48: "anthropic/claude-opus-4.8",
  fable5: "anthropic/claude-fable-5",
  flashlite: "google/gemini-2.5-flash-lite",
  flash: "google/gemini-2.5-flash",
  gproF: "google/gemini-2.5-pro",
  g3pro: "google/gemini-3-pro",
  deepseek: "deepseek/deepseek-v3.1", // update if/when OpenRouter lists the V4 Flash alias
  llama8bgroq: "meta-llama/llama-3.1-8b-instruct",
  llama70groq: "meta-llama/llama-3.3-70b-instruct",
  gptoss120b: "openai/gpt-oss-120b",
  qwen3_32b: "qwen/qwen3-32b",
  r1distill70b: "deepseek/deepseek-r1-distill-llama-70b",
  grok41fast: "x-ai/grok-4.1-fast",
  grok420: "x-ai/grok-4.20",
  commandr7b: "cohere/command-r7b",
  commandr: "cohere/command-r",
  commandrplus: "cohere/command-r-plus",
  mistrallg: "mistralai/mistral-large-2",
  // Amazon Nova (novamicro, novalite) intentionally has no mapping — it's a
  // Bedrock-only product and isn't listed on OpenRouter, so those two rows
  // stay manually maintained. Update them by hand if Amazon changes pricing.
};

async function main() {
  const pricing = JSON.parse(fs.readFileSync(PRICING_PATH, "utf8"));

  let openRouterModels = [];
  try {
    const res = await fetch(OPENROUTER_MODELS_URL);
    if (!res.ok) throw new Error(`OpenRouter API returned ${res.status}`);
    const json = await res.json();
    openRouterModels = json.data || [];
  } catch (err) {
    console.error("Could not fetch OpenRouter pricing, leaving pricing.json unchanged:", err.message);
    process.exit(0); // don't fail the whole workflow — just skip this run
  }

  const byId = Object.fromEntries(openRouterModels.map(m => [m.id, m]));
  let changed = false;

  pricing.models = pricing.models.map(m => {
    const orId = ID_MAP[m.id];
    const match = orId && byId[orId];
    if (!match || !match.pricing) return m; // no mapping / not found, keep existing value

    // OpenRouter prices are USD per token; our table is USD per 1M tokens.
    const newIn = Number(match.pricing.prompt) * 1_000_000;
    const newOut = Number(match.pricing.completion) * 1_000_000;

    if (!isFinite(newIn) || !isFinite(newOut) || newIn <= 0 || newOut <= 0) return m;

    if (Math.abs(newIn - m.in) > 0.001 || Math.abs(newOut - m.out) > 0.001) {
      changed = true;
      console.log(`Updated ${m.id}: $${m.in}/$${m.out} -> $${newIn.toFixed(3)}/$${newOut.toFixed(3)}`);
    }
    return { ...m, in: Number(newIn.toFixed(4)), out: Number(newOut.toFixed(4)) };
  });

  pricing.synced = new Date().toISOString().slice(0, 10);
  pricing.source = "Auto-refreshed weekly from OpenRouter's public models API (openrouter.ai/api/v1/models). Spot-check against vendor pricing pages periodically.";

  fs.writeFileSync(PRICING_PATH, JSON.stringify(pricing, null, 2) + "\n");
  console.log(changed ? "pricing.json updated." : "pricing.json refreshed (no price changes detected).");
}

main();
