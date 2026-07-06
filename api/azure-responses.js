export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

export function getAzureResponsesConfig(modelOverride) {
  const apiKey = process.env.AZURE_OPENAI_API_KEY
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT
  const model = modelOverride || process.env.AZURE_OPENAI_MODEL

  if (!apiKey) {
    return { error: "AZURE_OPENAI_API_KEY is not configured" }
  }

  if (!endpoint || !model) {
    return {
      error: "AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_MODEL are required",
    }
  }

  const endpointHost = endpoint.replace(/^https?:\/\//, "").replace(/\/$/, "")
  if (!/^https:\/\/.+\.azure\.com\/.*openai\/v1\/responses$/i.test(endpoint)) {
    return {
      error: "Azure Responses endpoint format looks invalid",
      details:
        "AZURE_OPENAI_ENDPOINT must be the full Responses API URL, for example https://<resource>.services.ai.azure.com/openai/v1/responses",
    }
  }

  if (!/\.azure\.com(\/|$)/i.test(endpointHost)) {
    return {
      error: "Azure endpoint format looks invalid",
      details: "AZURE_OPENAI_ENDPOINT must point to an azure.com host.",
    }
  }

  return { apiKey, endpoint, model }
}

export function buildResponsesBody({ model, systemPrompt, userInput, messages, temperature }) {
  const input =
    messages ||
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userInput },
    ]

  return {
    model,
    input,
    temperature,
    max_output_tokens: 1600,
  }
}

export async function callAzureResponses({ endpoint, apiKey, body }) {
  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })

  const text = await upstream.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!upstream.ok) {
    const providerMessage =
      data?.error?.message ||
      data?.error?.code ||
      data?.message ||
      text ||
      upstream.statusText

    return {
      ok: false,
      status: upstream.status,
      error: "Error from Azure AI Foundry",
      details: providerMessage,
    }
  }

  return { ok: true, status: upstream.status, data, text }
}

export function extractResponsesText(data) {
  if (typeof data?.output_text === "string") return data.output_text

  const chunks = []
  for (const item of data?.output || []) {
    for (const content of item?.content || []) {
      if (typeof content?.text === "string") chunks.push(content.text)
      if (typeof content?.output_text === "string") chunks.push(content.output_text)
    }
  }

  return chunks.join("")
}

