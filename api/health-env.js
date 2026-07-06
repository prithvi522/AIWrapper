export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" })
  }

  const azureKey = process.env.AZURE_OPENAI_API_KEY || ""
  const azureEndpoint = process.env.AZURE_OPENAI_ENDPOINT || ""
  const azureModel = process.env.AZURE_OPENAI_MODEL || ""

  const providers = {
    azure: {
      configured: Boolean(azureKey && azureEndpoint && azureModel),
      missing: [
        ...(azureKey ? [] : ["AZURE_OPENAI_API_KEY"]),
        ...(azureEndpoint ? [] : ["AZURE_OPENAI_ENDPOINT"]),
        ...(azureModel ? [] : ["AZURE_OPENAI_MODEL"]),
      ],
    },
  }

  const ok = providers.azure.configured

  return res.status(ok ? 200 : 503).json({
    ok,
    providers,
    checkedAt: new Date().toISOString(),
  })
}
