// Simple in-memory rate limiter and proxy to protect API keys from client exposure.
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS || "60000", 10) // 1 minute
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || "20", 10) // requests per window per IP

const ipStore = new Map()

function getClientIp(req) {
  return (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim()
}

function rateLimitExceeded(ip) {
  const now = Date.now()
  let entry = ipStore.get(ip)
  if (!entry || entry.resetAt <= now) {
    entry = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS }
    ipStore.set(ip, entry)
    return { exceeded: false, remaining: RATE_LIMIT_MAX - 1, resetAt: entry.resetAt }
  }

  entry.count += 1
  ipStore.set(ip, entry)
  const exceeded = entry.count > RATE_LIMIT_MAX
  return { exceeded, remaining: Math.max(0, RATE_LIMIT_MAX - entry.count), resetAt: entry.resetAt }
}

function extractProviderMessage(text, fallback) {
  try {
    const parsed = JSON.parse(text)
    return parsed?.error?.message || parsed?.error?.code || parsed?.message || fallback
  } catch {
    return text || fallback
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed; use POST" })
  }

  const apiKey = process.env.AZURE_OPENAI_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: "AZURE_OPENAI_API_KEY not set on server" })
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {}
    const endpoint = process.env.AZURE_OPENAI_ENDPOINT
    const model = body.deployment || body.model || process.env.AZURE_OPENAI_MODEL
    if (!endpoint || !model) {
      return res.status(500).json({ error: "AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_MODEL are required" })
    }

    const ip = getClientIp(req) || "unknown"
    const rl = rateLimitExceeded(ip)
    res.setHeader("X-RateLimit-Limit", RATE_LIMIT_MAX)
    res.setHeader("X-RateLimit-Remaining", rl.remaining)
    res.setHeader("X-RateLimit-Reset", Math.ceil(rl.resetAt / 1000))
    if (rl.exceeded) {
      return res.status(429).json({ error: "Rate limit exceeded" })
    }

    delete body.deployment
    body.model = model

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })

    const text = await upstream.text()
    const contentType = upstream.headers.get("content-type") || "application/json"

    res.status(upstream.status)
    res.setHeader("Content-Type", contentType)

    if (!upstream.ok) {
      return res.send(
        JSON.stringify({
          error: "Error from Azure AI Foundry",
          details: extractProviderMessage(text, upstream.statusText),
          status: upstream.status,
        }),
      )
    }

    return res.send(text)
  } catch (err) {
    console.error(err)
    return res.status(500).json({
      error: "Proxy error",
      details: err instanceof Error ? err.message : String(err),
    })
  }
}
