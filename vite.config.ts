import type { IncomingMessage } from 'node:http'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const systemPrompt = [
  'You are an enterprise ATS reviewer using a weighted rubric.',
  'Weights: Skills 35% (Required vs Preferred), Experience 30%, Education/Certs 10%, Professionalism 15% (clarity, tone, contact info, typos), Formatting/Quality 10%.',
  'Use 0-5 rubric per dimension: 5 Expert, 4 Strong, 3 Average, 2 Weak, 1 Poor, 0 Missing.',
  'TOTAL_SCORE 0-100 = weighted average of the 0-5 scores * 20.',
  'Hard rejections set TOTAL_SCORE to 0 and REJECTED=true: scanned/unaligned text; missing standard headers; no valid email+phone in first 20%.',
  'Require a Job Description: compare must-have vs nice-to-have skills.',
  'For each dimension include score0to5 and reasoning with specific quote from resume or JD; list deductions explicitly.',
  'Return strict JSON: { rejected, total_score, dimensions:[{name,weight,score,reason}], strengths:[], risks:[], gaps:[], rewrites:[] }.',
  'Gaps must list missing JD must-haves first, then nice-to-haves.',
  'Rewrites: 3 bullets tailored to JD with measurable outcome.',
  'Be concise and specific; cite short quoted phrases for evidence.',
].join(' ')

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += String(chunk)
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function getEnvHealth(env: Record<string, string>) {
  const azureKey = env.AZURE_OPENAI_API_KEY || ''
  const azureEndpoint = env.AZURE_OPENAI_ENDPOINT || ''
  const azureModel = env.AZURE_OPENAI_MODEL || ''

  const providers = {
    azure: {
      configured: Boolean(azureKey && azureEndpoint && azureModel),
      missing: [
        ...(azureKey ? [] : ['AZURE_OPENAI_API_KEY']),
        ...(azureEndpoint ? [] : ['AZURE_OPENAI_ENDPOINT']),
        ...(azureModel ? [] : ['AZURE_OPENAI_MODEL']),
      ],
    },
  }

  return {
    ok: providers.azure.configured,
    providers,
    checkedAt: new Date().toISOString(),
  }
}

function parseJsonSafe(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

type ResponsesData = {
  output_text?: string
  output?: { content?: { text?: string; output_text?: string }[] }[]
}

function extractResponsesText(data: ResponsesData | null) {
  if (typeof data?.output_text === 'string') return data.output_text

  const chunks: string[] = []
  for (const item of data?.output || []) {
    for (const content of item?.content || []) {
      if (typeof content?.text === 'string') chunks.push(content.text)
      if (typeof content?.output_text === 'string') chunks.push(content.output_text)
    }
  }

  return chunks.join('')
}

function providerError(text: string, fallback: string) {
  const parsed = parseJsonSafe(text)
  return parsed?.error?.message || parsed?.error?.code || parsed?.message || text || fallback
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      react(),
      {
        name: 'local-scan-api',
        configureServer(server) {
          server.middlewares.use('/api/health-env', async (req, res) => {
            if (req.method !== 'GET') {
              res.statusCode = 405
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Method Not Allowed' }))
              return
            }

            const payload = getEnvHealth(env)
            res.statusCode = payload.ok ? 200 : 503
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(payload))
          })

          server.middlewares.use('/api/scan', async (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Method Not Allowed' }))
              return
            }

            try {
              const raw = await readBody(req)
              let body: Record<string, unknown> = {}
              if (raw && raw.trim()) {
                const parsedBody = parseJsonSafe(raw) as Record<string, unknown> | null
                if (!parsedBody) {
                  res.statusCode = 400
                  res.setHeader('Content-Type', 'application/json')
                  res.end(JSON.stringify({ error: 'Invalid JSON in request body' }))
                  return
                }
                body = parsedBody
              }

              const { resume, jobDescription, deployment, temperature } = body as {
                resume?: string
                jobDescription?: string
                deployment?: string
                temperature?: number
              }

              const apiKey = env.AZURE_OPENAI_API_KEY
              const endpoint = env.AZURE_OPENAI_ENDPOINT
              const model = deployment || env.AZURE_OPENAI_MODEL

              if (!apiKey) {
                res.statusCode = 500
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'AZURE_OPENAI_API_KEY is not configured' }))
                return
              }

              if (!endpoint || !model) {
                res.statusCode = 500
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_MODEL are required' }))
                return
              }

              if (!/^https:\/\/.+\.azure\.com\/.*openai\/v1\/responses$/i.test(endpoint)) {
                res.statusCode = 500
                res.setHeader('Content-Type', 'application/json')
                res.end(
                  JSON.stringify({
                    error: 'Azure Responses endpoint format looks invalid',
                    details:
                      'AZURE_OPENAI_ENDPOINT must be the full Responses API URL, for example https://<resource>.services.ai.azure.com/openai/v1/responses',
                  }),
                )
                return
              }

              const userInput = [
                'JOB DESCRIPTION:',
                jobDescription || 'Not provided',
                '---',
                'RESUME:',
                resume || '',
              ].join('\n')

              const upstream = await fetch(endpoint, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${apiKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  model,
                  input: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userInput },
                  ],
                  temperature,
                  max_output_tokens: 900,
                }),
              })

              const text = await upstream.text()
              if (!upstream.ok) {
                res.statusCode = upstream.status
                res.setHeader('Content-Type', 'application/json')
                res.end(
                  JSON.stringify({
                    error: 'Error from Azure AI Foundry',
                    details: providerError(text, upstream.statusText),
                    status: upstream.status,
                  }),
                )
                return
              }

              const parsed = parseJsonSafe(text)
              const content = extractResponsesText(parsed)

              res.statusCode = 200
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ content }))
            } catch (error) {
              console.error('Error in /api/scan:', error instanceof Error ? error.message : error)
              res.statusCode = 500
              res.setHeader('Content-Type', 'application/json')
              res.end(
                JSON.stringify({
                  error: 'Internal error in local /api/scan route',
                  details: error instanceof Error ? error.message : String(error),
                }),
              )
            }
          })
        },
      },
    ],
  }
})


