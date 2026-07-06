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

const systemPrompt = [
  "You are an ATS resume analyst. Always complete the analysis and assign an ATS score from 0-100.",
  "Score mainly against the provided Job Description. Distribution: 60% Job Description Match, 20% Skills Match, 10% ATS Formatting, 10% Contact Information.",
  "Convert missing items into capped score deductions only: missing phone -5, missing email -5, missing LinkedIn -2, missing address -2, missing Experience -10, missing Skills -8, missing Education -5, missing Projects -5, poor formatting -5, missing certifications -2, no measurable achievements -8, no GitHub for tech roles -3, no portfolio if required -3.",
  "Extract from the Job Description: required_skills, preferred_skills, technologies, years_of_experience, responsibilities, keywords, soft_skills.",
  "Compare resume to JD and calculate keyword_match_percent, skill_match_percent, job_match_percent, missing_skills, missing_keywords, and overall_fit.",
  "Improvement suggestions must be prioritized by impact and prefixed with star ratings such as '★★★★★ Add React experience', '★★★★ Add TypeScript keywords', down to '★ Minor formatting improvements'.",
  "Use Azure AI analysis to explain the ATS score internally, list missing skills/keywords, recommend improvements, and estimate interview probability.",
  "Return strict JSON only with this schema: { ats_score, total_score, job_match_percent, keyword_match_percent, skill_match_percent, overall_fit, interview_probability, strengths:[], missing_skills:[], missing_keywords:[], top_improvements:[] }.",
  "Return only the requested dashboard schema and no extra diagnostic fields. Reflect ATS issues through score only.",
  "Keep scores realistic and evidence-based. Do not stop analysis because of missing fields.",
].join(" ")

export default async function handler(req) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 })
  }

  try {
    const { resume, jobDescription, deployment, temperature } = await req.json()


    const userInput = [
      "JOB DESCRIPTION:",
      jobDescription && jobDescription.trim().length > 0
        ? jobDescription
        : "(Not provided — score should emphasize resume quality, skills, structure, and ATS formatting; note that JD match confidence is lower.)",
      "---",
      "RESUME:",
      resume || "",
    ].join("\n")

    const azureConfig = getAzureResponsesConfig(deployment)
    if (azureConfig.error) {
      return jsonResponse(azureConfig, 500)
    }

    const result = await callAzureResponses({
      endpoint: azureConfig.endpoint,
      apiKey: azureConfig.apiKey,
      body: buildResponsesBody({
        model: azureConfig.model,
        systemPrompt,
        userInput,
        temperature,
      }),
    })

    if (!result.ok) {
      console.error("Azure AI Foundry error:", result.details)
      return jsonResponse(
        {
          error: result.error,
          details: result.details,
          status: result.status,
        },
        result.status,
      )
    }

    const content = extractResponsesText(result.data)
    return jsonResponse({ content })
  } catch (err) {
    console.error(err)
    return jsonResponse(
      {
        error: "Internal error",
        details: err instanceof Error ? err.message : String(err),
      },
      500,
    )
  }
}



