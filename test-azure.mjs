async function test() {
  const apiKey = process.env.AZURE_OPENAI_API_KEY
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT
  const model = process.env.AZURE_OPENAI_MODEL

  if (!apiKey) {
    console.error("AZURE_OPENAI_API_KEY not set. Add it to .env or your environment variables.")
    process.exit(1)
  }
  if (!endpoint) {
    console.error("AZURE_OPENAI_ENDPOINT not set. Add it to .env or your environment variables.")
    process.exit(1)
  }
  if (!model) {
    console.error("AZURE_OPENAI_MODEL not set. Add it to .env or your environment variables.")
    process.exit(1)
  }

  console.log("Testing Azure AI Foundry Responses API...")
  console.log("Endpoint:", endpoint)
  console.log("Model:", model)

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: [
          { role: "system", content: "You are a helpful assistant." },
          { role: "user", content: "Say hello!" },
        ],
        max_output_tokens: 100,
      }),
    })

    const text = await response.text()
    if (!response.ok) {
      console.error("\nError:")
      console.error(text || `${response.status} ${response.statusText}`)
      process.exit(1)
    }

    const data = JSON.parse(text)
    const content =
      data.output_text ||
      (data.output || [])
        .flatMap((item) => item.content || [])
        .map((item) => item.text || item.output_text || "")
        .join("")

    console.log("\nSuccess! Response:")
    console.log(content)
  } catch (error) {
    console.error("\nError:")
    console.error(error)
    process.exit(1)
  }
}

test()
