import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test, { beforeEach } from "node:test"
import { byPrincipal } from "eve/memory/scope"

// Resolve the agent's extensionless TypeScript import under node --test.
registerHooks({
  resolve(name, context, next) {
    return next(name === "../../lib/store-hours" ? name + ".ts" : name, context)
  },
})
const { default: memory } = await import("../agent/memory/supermemory.ts")

beforeEach((t) => {
  const saved = process.env.SUPERMEMORY_API_KEY
  process.env.SUPERMEMORY_API_KEY = "test-only"
  t.after(() => {
    if (saved === undefined) delete process.env.SUPERMEMORY_API_KEY
    else process.env.SUPERMEMORY_API_KEY = saved
  })
})

test("memory stays optional and uses the existing Eve principal scope", () => {
  const caller = {
    principalType: "user",
    authenticator: "supabase",
    principalId: "admin",
  }
  const ctx = { session: { auth: { current: caller } } }
  assert.equal(memory.namespace, undefined)
  assert.equal(memory.scope(ctx), byPrincipal(ctx))
  assert.equal(memory.scope({ session: { auth: { current: null } } }), null)
  delete process.env.SUPERMEMORY_API_KEY
  assert.equal(memory.scope(ctx), null)
})

test("Tune recalls and saves preferences in the same Supermemory v5 namespace", async (t) => {
  const input = [{ role: "user", content: "Keep captions short." }]
  const ctx = {
    session: { id: "chat1" },
    memory: { slot: "supermemory", scope: { key: "memscope1_admin" } },
    turn: { id: "turn1", input },
    messages: input,
    abortSignal: new AbortController().signal,
  }
  // Exercise the installed adapter and SDK. Only the HTTP boundary is mocked.
  const requests = {}
  const replies = {
    "POST profile": {
      profile: { static: [{ memory: "Use plain language." }] },
    },
    "POST list/documents": { documents: [], pagination: { totalItems: 0 } },
    "POST list/memories": { memories: [] },
    "POST search": { results: [{ id: "m1", memory: "Avoid hashtags." }] },
    "POST document": { id: "conv_chat1", status: "queued" },
    "DELETE memories/semantic": {
      matches: [{ id: "m1" }],
      count: 1,
      errors: [],
    },
    "DELETE memories": { matches: [{ id: "m1" }], count: 1, errors: [] },
  }
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const path = new URL(url).pathname.replace(
      "/ns/eve_agent_memscope1_admin/",
      ""
    )
    const route = `${init.method} ${path}`
    requests[route] = JSON.parse(init.body)
    return Response.json(replies[route])
  })

  const { provider } = memory
  const { messages } = await provider.recall["turn.started"](ctx)
  assert.match(messages[0].content, /Use plain language/)
  assert.match(messages[1].content, /Avoid hashtags/)
  assert.equal(requests["POST search"].query, input[0].content)
  await provider.capture["turn.completed"](ctx)
  assert.equal(requests["POST document"].id, "conv_chat1")
  assert.match(
    requests["POST document"].supportingContext,
    /Never record catalog data/
  )

  const tools = await provider.tools(ctx)
  assert.deepEqual(Object.keys(tools).sort(), [
    "forget",
    "forget_matching",
    "read_session",
    "remember",
    "search",
  ])
  await tools.remember.execute({ memory: input[0].content }, ctx)
  assert.equal(requests["POST document"].id, "memory_chat1")
  const preview = await tools.forget_matching.execute(
    { query: "hashtags", dryRun: true },
    ctx
  )
  assert.equal(requests["DELETE memories/semantic"].dryRun, true)
  assert.equal(requests["DELETE memories"], undefined)
  const ids = preview.candidates.map((m) => m.id)
  await tools.forget_matching.execute({ ids, dryRun: false }, ctx)
  assert.deepEqual(requests["DELETE memories"], { ids: ["m1"] })
  assert.deepEqual(Object.keys(requests).sort(), Object.keys(replies).sort())
})
