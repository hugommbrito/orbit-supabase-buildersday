import { draftProject, publicProjectUrl } from "./project-draft.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const embeddingDimensions = 1536;

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store" },
  });
}

function cleanText(value: unknown): string | undefined {
  // PostgreSQL text cannot store NUL or an unpaired UTF-16 surrogate.
  if (typeof value !== "string" || /[\u0000\uD800-\uDFFF]/u.test(value)) {
    return undefined;
  }
  return value.trim();
}

function defaultKey(variable: string): string | undefined {
  const keys = Deno.env.get(variable);
  return keys ? JSON.parse(keys).default : undefined;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    const response = json({ error: "Use POST to submit your star." }, 405);
    response.headers.set("Allow", "POST, OPTIONS");
    return response;
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) {
    return json({ error: "A valid Supabase session is required." }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const publishableKey = defaultKey("SUPABASE_PUBLISHABLE_KEYS") ??
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !publishableKey) {
      console.error("Orbit is missing Supabase Auth configuration.");
      return json({ error: "Orbit is unavailable." }, 500);
    }

    const auth = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: authorization },
      signal: AbortSignal.timeout(8_000),
    });
    if (auth.status === 401 || auth.status === 403 || auth.status === 404) {
      return json({ error: "A valid Supabase session is required." }, 401);
    }
    if (!auth.ok) {
      console.error("Orbit could not reach Supabase Auth.", auth.status);
      return json({ error: "Session validation is unavailable." }, 502);
    }
    const user = await auth.json() as { id?: string } | null;
    if (typeof user?.id !== "string" || !user.id) {
      return json({ error: "A valid Supabase session is required." }, 401);
    }

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Send a JSON object." }, 400);
    }

    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    const serviceKey = defaultKey("SUPABASE_SECRET_KEYS") ??
      Deno.env.get("SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!openAiKey || !serviceKey) {
      console.error("Orbit is missing its OpenAI or Supabase server key.");
      return json({ error: "Orbit is unavailable." }, 500);
    }

    const headers = new Headers({ apikey: serviceKey, "Content-Type": "application/json" });
    if (!serviceKey.startsWith("sb_secret_")) {
      headers.set("Authorization", `Bearer ${serviceKey}`);
    }

    if (body.action === "draft_from_link") {
      const url = publicProjectUrl(body.url);
      if (!url) return json({ error: "Enter a public HTTPS GitHub or application link." }, 400);

      const quota = await fetch(`${supabaseUrl}/rest/v1/rpc/orbit_claim_draft`, {
        method: "POST",
        headers,
        body: JSON.stringify({ p_user_id: user.id }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!quota.ok) {
        console.error("Orbit could not check its draft quota.", quota.status);
        return json({ error: "Drafting is temporarily unavailable. You can still write your description." }, 502);
      }
      if (await quota.json() !== true) {
        return json({ error: "You’ve reached the draft limit. Try again in a few minutes or write your description." }, 429);
      }

      const draft = await draftProject(openAiKey, url);
      return draft
        ? json(draft)
        : json({ error: "We couldn’t read enough about the project. Try its public GitHub repository or write a description." }, 422);
    }

    const name = cleanText(body.name);
    if (!name || [...name].length > 30) {
      return json({ error: "Name must be 1–30 characters." }, 400);
    }
    const building = cleanText(body.building);
    if (!building || [...building].length > 500) {
      return json({ error: "Project description must be 1–500 characters." }, 400);
    }
    const contact = cleanText(body.contact);
    if ((body.contact !== undefined && contact === undefined) || typeof body.shareContact !== "boolean") {
      return json({ error: "Provide a boolean shareContact and, optionally, a contact string." }, 400);
    }

    const embeddings = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "text-embedding-3-small", input: building, dimensions: embeddingDimensions }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!embeddings.ok) {
      console.error("Orbit embedding request failed.", embeddings.status);
      return json({ error: "Could not generate a project embedding." }, 502);
    }
    const result = await embeddings.json().catch(() => null) as { data?: { embedding?: unknown }[] } | null;
    const embedding = result?.data?.[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length !== embeddingDimensions ||
      !embedding.every(Number.isFinite) || !embedding.some((value) => value !== 0)) {
      console.error("Orbit received an invalid project embedding.");
      return json({ error: "Could not generate a project embedding." }, 502);
    }

    const submission = await fetch(`${supabaseUrl}/rest/v1/rpc/orbit_submit`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_user_id: user.id,
        p_name: name,
        p_building: building,
        p_contact: contact || null,
        p_share_contact: body.shareContact,
        p_embedding: JSON.stringify(embedding),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (submission.status === 410) {
      return json({ error: "This star has expired." }, 410);
    }
    if (!submission.ok) {
      console.error("Orbit submission failed.", submission.status);
      return json({ error: "Could not save your star." }, 502);
    }
    return json(await submission.json());
  } catch (error) {
    console.error("Orbit request failed.", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Orbit could not complete your request." }, 502);
  }
});
