import supermemory from "@supermemory/eve"
import { defineMemory } from "eve/memory"
import { byPrincipal } from "eve/memory/scope"
import { STORE_TIME_ZONE } from "../../lib/store-hours"

// Resolve at runtime so builds need no key and unconfigured chats skip memory.
const apiKey = () => process.env.SUPERMEMORY_API_KEY?.trim() ?? ""

const provider = supermemory({
  apiKey,
  // Keep the old container tag as the v5 namespace for each Eve scope.
  namespacePrefix: "eve_agent",
  profileContext: { timeZone: STORE_TIME_ZONE },
  capture: {
    supportingContext:
      "Learn only lasting preferences and decisions the owner states: how product copy, news posts, and deals should read (tone, length, spelling, how brands and models are named), how photos and alt text should be handled, recurring patterns to assume, and corrections to the assistant's work. Never record catalog data, prices, specs, store hours, dates, deal or news content (the site stores those), photo paths or sizes, one-off requests, approvals, or credentials.",
  },
})

export default defineMemory({
  description:
    "The owner's lasting preferences and conventions for running the site. Never catalog, hours, deal, or news data: the site stores those.",
  scope: (ctx) => (apiKey() ? byPrincipal(ctx) : null),
  provider: {
    ...provider,
    async tools(ctx) {
      // Chat photos stay in private storage. Never offer file extraction or reads.
      const tools = await provider.tools?.(ctx)
      if (!tools) return null
      const { search, read_session, remember, forget, forget_matching } = tools
      return { search, read_session, remember, forget, forget_matching }
    },
  },
})
