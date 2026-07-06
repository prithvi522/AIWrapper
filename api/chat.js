import {
  buildResponsesBody,
  callAzureResponses,
  extractResponsesText,
  getAzureResponsesConfig,
  jsonResponse,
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
      return jsonResponse(azureConfig, 500)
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
      return jsonResponse(
        { error: result.error, details: result.details, status: result.status },
        result.status,
      )
    }

    const content = extractResponsesText(result.data)
    return jsonResponse({
      choices: [
        {
          message: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
    })
  } catch (err) {
    console.error("Error:", err)
    return jsonResponse(
      {
        error: "Error from Azure AI Foundry",
        details: err instanceof Error ? err.message : String(err),
      },
      500,
    )
  }
}
