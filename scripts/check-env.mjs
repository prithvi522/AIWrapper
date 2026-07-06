import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const envPath = fs.existsSync(path.join(root, ".env"))
  ? path.join(root, ".env")
  : path.join(root, ".env.local")

function parseEnv(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const idx = trimmed.indexOf("=")
    if (idx === -1) continue

    const key = trimmed.slice(0, idx).trim()
    const value = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "")
    out[key] = value
  }
  return out
}

function maskedLength(val) {
  return val ? `present(len=${val.length})` : "missing"
}

if (!fs.existsSync(envPath)) {
  console.error(".env not found. Create it from .env.example first.")
  process.exit(1)
}

const env = parseEnv(fs.readFileSync(envPath, "utf8"))

const azureKey = env.AZURE_OPENAI_API_KEY || ""
const azureEndpoint = env.AZURE_OPENAI_ENDPOINT || ""
const azureModel = env.AZURE_OPENAI_MODEL || ""
const azureReady = Boolean(azureKey && azureEndpoint && azureModel)

console.log("Environment summary:")
console.log(`- AZURE_OPENAI_API_KEY: ${maskedLength(azureKey)}`)
console.log(`- AZURE_OPENAI_ENDPOINT: ${maskedLength(azureEndpoint)}`)
console.log(`- AZURE_OPENAI_MODEL: ${maskedLength(azureModel)}`)

const warnings = []

if (azureEndpoint && !/^https:\/\//.test(azureEndpoint)) {
  warnings.push("AZURE_OPENAI_ENDPOINT should start with https://")
}

if (azureEndpoint && !/\/openai\/v1\/responses$/i.test(azureEndpoint)) {
  warnings.push("AZURE_OPENAI_ENDPOINT should be the full Azure AI Foundry Responses API URL ending in /openai/v1/responses")
}

if (warnings.length) {
  console.log("\nWarnings:")
  for (const warning of warnings) {
    console.log(`- ${warning}`)
  }
}

console.log("\nAzure AI Foundry readiness:")
console.log(`- Azure AI Foundry: ${azureReady ? "ready" : "not ready"}`)

if (!azureReady) {
  console.error("\nAzure AI Foundry is not fully configured. Add AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_MODEL to .env.")
  process.exit(1)
}

console.log("\nAzure AI Foundry is configured.")
