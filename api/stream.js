import {
  buildResponsesBody,
  callAzureResponses,
  extractResponsesText,
  getAzureResponsesConfig,
} from "./azure-responses.js"

export const config = {
  runtime: "edge",
}

export default async function handler(req) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 })
  }

  try {
    const { messages, temperature, deployment } = await req.json()
    const azureConfig = getAzureResponsesConfig(deployment)
    if (azureConfig.error) {
      return new Response(JSON.stringify(azureConfig), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      })
    }

    const result = await callAzureResponses({
      endpoint: azureConfig.endpoint,
      apiKey: azureConfig.apiKey,
      body: buildResponsesBody({
        model: azureConfig.model,
        messages,
        temperature: temperature || 1,
      }),
    })

    if (!result.ok) {
      return new Response(JSON.stringify(result), {
        status: result.status,
        headers: { "Content-Type": "application/json" },
      })
    }

    return new Response(extractResponsesText(result.data), {
      headers: { "Content-Type": "text/plain" },
    })
  } catch (err) {
    console.error("Error:", err)
    return new Response(
      JSON.stringify({
        error: "Error from Azure AI Foundry",
        details: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    )
  }
}
