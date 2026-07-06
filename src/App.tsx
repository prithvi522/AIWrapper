import { useMemo, useRef, useState, useEffect } from "react"
import * as pdfjsLib from "pdfjs-dist"
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url"
import { createWorker } from "tesseract.js"
import "./App.css"

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

type Experience = "fresher" | "experienced"

type LineRender =
  | { type: "blank"; text: string }
  | { type: "bullet"; text: string }
  | { type: "kv"; key: string; value: string }
  | { type: "text"; text: string }

type ParsedResult = {
  ats_score?: number
  total_score?: number
  job_match_percent?: number
  keyword_match_percent?: number
  skill_match_percent?: number
  overall_fit?: string
  interview_probability?: string
  strengths?: string[]
  missing_skills?: string[]
  missing_keywords?: string[]
  top_improvements?: string[]
}

function App() {
  const [resumeText, setResumeText] = useState(defaultResume)
  const [jobDescription, setJobDescription] = useState(defaultJD)
  const [experience, setExperience] = useState<Experience>("experienced")
  const [deployment, setDeployment] = useState("")
  const [temperature, setTemperature] = useState(0.1)
  const [status, setStatus] = useState("Ready")
  const [output, setOutput] = useState("Run a scan to see results here.")
  const [loading, setLoading] = useState(false)
  const [fileName, setFileName] = useState("")
  const [fileNote, setFileNote] = useState(
    "Accepts any file type; text extraction is best-effort.",
  )
  const [hasResult, setHasResult] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [mobileStep, setMobileStep] = useState<0 | 1>(0) // 0=resume, 1=JD

  const handleFile = async (file: File) => {
    setFileName(file.name)
    setFileNote("Reading file...")

    try {
      const { text, note } = await extractFileText(file, setFileNote)


      setFileNote(note)
      setResumeText(text)
    } catch (err) {
      console.error(err)
      const message = err instanceof Error ? err.message : "File extraction failed. Paste resume text instead."
      setFileNote(message)
    }
  }
  const run = async () => {
    setLoading(true)
    setStatus("Matching resume to job description...")
    setHasResult(false)
    try {
      const payload = {
        jobDescription,
        resume: resumeText,
        deployment,
        temperature,
      }

      const res = await fetch("/api/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      })

      const responseText = await res.text()

      if (!res.ok) {
        let serverMessage = responseText.trim()

        if (responseText) {
          try {
            const parsed = JSON.parse(responseText) as { error?: string; details?: string }
            serverMessage = parsed.details
              ? `${parsed.error || "Request failed"}: ${parsed.details}`
              : parsed.error || serverMessage
          } catch {
            // Keep the raw text response when the server does not return JSON.
          }
        }

        throw new Error(serverMessage || `HTTP ${res.status} ${res.statusText}`)
      }

      const data = JSON.parse(responseText) as {
        content?: string
      }
      const content = normalizeScanContent(data?.content, resumeText, jobDescription, experience)
      setOutput(content)
      setStatus("Scan complete")
      setHasResult(true)
    } catch (err) {
      console.error(err)
      const fallback = buildLocalAnalysis(resumeText, jobDescription, experience)
      setOutput(JSON.stringify(fallback, null, 2))
      setStatus("Local scan complete")
      setHasResult(true)
    } finally {
      setLoading(false)
    }
  }

  const resultsRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (hasResult && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }, [hasResult])

  useEffect(() => {
    const saved = localStorage.getItem("resume-wrapper-state")
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as {
          resumeText?: string
          jobDescription?: string
          experience?: Experience
        }
        if (parsed.resumeText) setResumeText(parsed.resumeText)
        if (parsed.jobDescription) setJobDescription(parsed.jobDescription)
        if (parsed.experience) setExperience(parsed.experience)
      } catch (err) {
        console.error("Could not load saved state", err)
      }
    }
  }, [])

  useEffect(() => {
    const payload = JSON.stringify({ resumeText, jobDescription, experience })
    localStorage.setItem("resume-wrapper-state", payload)
  }, [resumeText, jobDescription, experience])

  const formattedLines: LineRender[] = useMemo(() => {
    return output.split("\n").map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return { type: "blank", text: "" }
      if (trimmed.startsWith("- ")) {
        return { type: "bullet", text: trimmed.slice(2) }
      }
      const colonIndex = trimmed.indexOf(":")
      if (colonIndex > 0) {
        return {
          type: "kv",
          key: trimmed.slice(0, colonIndex).trim(),
          value: trimmed.slice(colonIndex + 1).trim(),
        }
      }
      return { type: "text", text: trimmed }
    })
  }, [output])

  const parsedResult: ParsedResult | null = useMemo(() => {
    try {
      const obj = JSON.parse(output)
      if (typeof obj === "object" && obj !== null) {
        return obj as ParsedResult
      }
    } catch {
      return null
    }
    return null
  }, [output])

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 720px)")
    const handler = (e: MediaQueryListEvent | MediaQueryList) => {
      const mobile = "matches" in e ? e.matches : (e as MediaQueryList).matches
      setIsMobile(mobile)
      if (!mobile) setMobileStep(0)
    }
    handler(mq)
    mq.addEventListener("change", handler)
    return () => mq.removeEventListener("change", handler)
  }, [])

  return (
    <div className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">✨ AI Resume Scanner</p>
          <h1>Weighted, explainable scoring</h1>
          <p className="lede">
            Upload a text-based PDF or DOCX. Optionally add a job description to compare against. Every readable resume receives an ATS score. The analysis weighs job-description fit first, then skills, structure, contact info, and ATS formatting deductions.
          </p>
          <div className="tags">
            <span>✓ Weighted deductions</span>
            <span>📊 Weighted rubric</span>
            <span>🔍 Explainable JSON</span>
          </div>
        </div>
        <div className="connect card">
          <div className="row two">
            <label>
              <span>Azure deployment override</span>
              <input
                type="text"
                value={deployment}
                onChange={(e) => setDeployment(e.target.value)}
                placeholder="Optional: use the server default deployment"
              />
            </label>
            <label>
              <span>Temperature: {temperature.toFixed(2)}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="row">
            <label><span>Experience level</span></label>
            <select
              value={experience}
              onChange={(e) => setExperience(e.target.value as Experience)}
            >
              <option value="fresher">Fresher (max 1 page)</option>
              <option value="experienced">Experienced (max 2 pages)</option>
            </select>
          </div>
          <div className="status">
            <strong>Status:</strong> {status}
          </div>
          <p className="note">
            🔐 Azure uses server env vars: AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_MODEL.
          </p>
        </div>
      </header>

      <main className="layout">
        <section className="card">
          <div className="inputs">
            {(!isMobile || mobileStep === 0) && (
              <div className="block">
                <div className="head">
                  <span>📄 Resume</span>
                  <div className="actions">
                    <label className="upload">
                      📤 Upload file
                      <input
                        type="file"
                        accept="*/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) handleFile(f)
                        }}
                      />
                    </label>
                    <button onClick={() => setResumeText(defaultResume)} className="ghost">
                      📋 Load sample
                    </button>
                  </div>
                </div>
                <p className="note">{fileName ? `${fileName} • ${fileNote}` : fileNote}</p>
                <textarea
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  rows={14}
                  placeholder="Paste your resume text here..."
                />
              </div>
            )}
            {(!isMobile || mobileStep === 1) && (
              <div className="block">
                <div className="head">
                  <span>💼 Job Description (required)</span>
                  <button onClick={() => setJobDescription(defaultJD)} className="ghost">
                    📋 Load sample JD
                  </button>
                </div>
                <textarea
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  rows={14}
                  placeholder="Paste job description here — required for weighted scoring..."
                />
              </div>
            )}
          </div>
          {isMobile ? (
            <div className="wizard-nav">
              <div className="wizard-buttons">
                {mobileStep === 1 && (
                  <button className="ghost" onClick={() => setMobileStep(0)}>
                    ← Previous (Resume)
                  </button>
                )}
                {mobileStep === 0 && (
                  <button className="primary" onClick={() => setMobileStep(1)}>
                    Next → JD
                  </button>
                )}
                {mobileStep === 1 && (
                  <button
                    className="primary"
                    onClick={run}
                    disabled={loading}
                  >
                    {loading ? "⏳ Running..." : "🚀 Run scan"}
                  </button>
                )}
              </div>
              <span className="note">
                Weighted deductions are applied locally. Configure Azure AI env vars to run live scans.
              </span>
            </div>
          ) : (
            <div className="run-row">
              <button
                className="primary"
                onClick={run}
                disabled={loading}
              >
                {loading ? "⏳ Running..." : "🚀 Run scan"}
              </button>
              <span className="note">
                Weighted deductions are applied locally. Configure Azure AI env vars to run live scans.
              </span>
            </div>
          )}
        </section>

        <section className="card" ref={resultsRef}>
          <div className="head">
            <span>📊 Scan Results</span>
            <button
              className="ghost"
              onClick={() => navigator.clipboard.writeText(output)}
              title="Copy results to clipboard"
            >
              📋 Copy
            </button>
          </div>
          <div className="output-box pretty">
            {parsedResult ? (
              <div className="result-grid">
                <div className="score-card">
                  <div className="score-label">✅ ATS Score</div>
                  <div className="score-value">
                    {parsedResult.ats_score ?? parsedResult.total_score ?? "—"}
                  </div>
                </div>

                <div className="metric-row">
                  <span className="score-chip">Job Match: {formatPercent(parsedResult.job_match_percent)}</span>
                  <span className="score-chip">Keyword Match: {formatPercent(parsedResult.keyword_match_percent)}</span>
                  <span className="score-chip">Skill Match: {formatPercent(parsedResult.skill_match_percent)}</span>
                  {parsedResult.interview_probability && (
                    <span className="score-chip">Interview: {parsedResult.interview_probability}</span>
                  )}
                </div>

                {parsedResult.strengths && (
                  <div className="chips">
                    <div className="section-title">Strengths</div>
                    <div className="chip-row">
                      {parsedResult.strengths.map((s, i) => (
                        <span key={i} className="chip good">✓ {s}</span>
                      ))}
                    </div>
                  </div>
                )}

                {parsedResult.missing_skills && (
                  <div className="chips">
                    <div className="section-title">Missing Skills</div>
                    <div className="chip-row">
                      {parsedResult.missing_skills.map((s, i) => (
                        <span key={i} className="chip gap">{s}</span>
                      ))}
                    </div>
                  </div>
                )}

                {parsedResult.missing_keywords && (
                  <div className="chips">
                    <div className="section-title">Missing Keywords</div>
                    <div className="chip-row">
                      {parsedResult.missing_keywords.map((s, i) => (
                        <span key={i} className="chip gap">{s}</span>
                      ))}
                    </div>
                  </div>
                )}

                {parsedResult.top_improvements && (
                  <div className="rewrites">
                    <div className="section-title">Improvement Suggestions</div>
                    <ul>
                      {parsedResult.top_improvements.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              formattedLines.map((line, idx) => {
                if (line.type === "blank") return <div key={idx} className="result-blank" />
                if (line.type === "bullet")
                  return (
                    <div key={idx} className="result-line bullet">
                      <span className="dot-bullet">•</span>
                      <span className="result-value">{line.text}</span>
                    </div>
                  )
                if (line.type === "kv")
                  return (
                    <div key={idx} className="result-line kv">
                      <span className="result-key">{line.key}</span>
                      {line.value && <span className="result-value"> {line.value}</span>}
                    </div>
                  )
                return (
                  <div key={idx} className="result-line text">
                    <span className="result-value">{line.text}</span>
                  </div>
                )
              })
            )}
          </div>
        </section>
        <section className="card manual">
          <div className="head">
            <span>📘 Quick User Guide</span>
          </div>
          <ol className="manual-list">
            <li><strong>Upload resume:</strong> Use "Upload file" or tap "Load sample" to get started.</li>
            <li><strong>Add job description:</strong> Paste the job description (required for scoring).</li>
            <li><strong>Score deductions:</strong> Missing items reduce the score silently, but resumes are still analyzed.</li>
            <li><strong>Run scan:</strong> On mobile: Next → JD → Run. On desktop: click "Run scan" directly.</li>
            <li><strong>Review results:</strong> Scroll to Results, copy JSON output, and share your score.</li>
          </ol>
        </section>
      </main>
    </div>
  )
}

const EXTRACTION_FAILURE_MESSAGE = "Unable to extract text from this PDF. Please upload a searchable PDF or use OCR."

type ExtractionResult = {
  text: string
  note: string
}

type PdfTextItem = {
  str?: string
  transform?: number[]
  width?: number
  hasEOL?: boolean
}

async function extractFileText(
  file: File,
  setProgress: (message: string) => void,
): Promise<ExtractionResult> {
  const lower = file.name.toLowerCase()
  const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf")

  if (isPdf) {
    setProgress("Checking PDF text layer...")
    const pdfText = await extractPdfSelectableText(file)
    if (isReadableText(pdfText)) {
      return {
        text: normalizeExtractedText(pdfText),
        note: "PDF text extracted successfully."
      }
    }

    setProgress("No readable PDF text layer found. Running OCR...")
    const ocrText = await extractPdfWithOcr(file, setProgress)
    if (isReadableText(ocrText)) {
      return {
        text: normalizeExtractedText(ocrText),
        note: "Scanned PDF extracted with OCR.",
      }
    }

    return {
      text: "",
      note: EXTRACTION_FAILURE_MESSAGE,
    }
  }

  const decoded = await decodeTextFile(file)
  if (!isReadableText(decoded)) {
    return {
      text: "",
      note: "Uploaded file had little or no readable text; paste the resume text if available.",
    }
  }

  return {
    text: normalizeExtractedText(decoded),
    note: "File loaded. Verify content below.",
  }
}

async function extractPdfSelectableText(file: File) {
  const data = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const pages: string[] = []

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent({ includeMarkedContent: true })
    const items = content.items
      .map((item) => item as PdfTextItem)
      .filter((item) => typeof item.str === "string" && item.str.trim().length > 0)

    pages.push(rebuildPdfPageText(items))
  }

  pdf.cleanup()
  return pages.join("\n\n")
}

function rebuildPdfPageText(items: PdfTextItem[]) {
  const sorted = [...items].sort((a, b) => {
    const ay = a.transform?.[5] ?? 0
    const by = b.transform?.[5] ?? 0
    if (Math.abs(by - ay) > 3) return by - ay
    return (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0)
  })

  const lines: PdfTextItem[][] = []
  for (const item of sorted) {
    const y = item.transform?.[5] ?? 0
    const current = lines[lines.length - 1]
    const currentY = current?.[0]?.transform?.[5] ?? Number.NaN
    if (!current || Math.abs(currentY - y) > 3) {
      lines.push([item])
    } else {
      current.push(item)
    }
  }

  return lines
    .map((line) => {
      const ordered = [...line].sort((a, b) => (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0))
      let out = ""
      let previousEnd = 0

      for (const item of ordered) {
        const x = item.transform?.[4] ?? previousEnd
        const width = item.width ?? Math.max(4, (item.str || "").length * 4)
        const gap = x - previousEnd
        if (out && gap > 4) {
          out += " ".repeat(Math.min(8, Math.max(1, Math.round(gap / 5))))
        }
        out += item.str || ""
        previousEnd = x + width
        if (item.hasEOL) out += "\n"
      }

      return out.trimEnd()
    })
    .filter(Boolean)
    .join("\n")
}

async function extractPdfWithOcr(file: File, setProgress: (message: string) => void) {
  const data = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const worker = await createWorker("eng")
  const pages: string[] = []

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      setProgress(`Running OCR on page ${pageNumber} of ${pdf.numPages}...`)
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement("canvas")
      const context = canvas.getContext("2d")
      if (!context) continue

      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, canvasContext: context, viewport }).promise

      const result = await worker.recognize(canvas)
      pages.push(result.data.text)
    }
  } finally {
    await worker.terminate()
    pdf.cleanup()
  }

  return pages.join("\n\n")
}

async function decodeTextFile(file: File) {
  const buffer = await file.arrayBuffer()
  const encodings = ["utf-8", "utf-16le", "utf-16be", "windows-1252", "iso-8859-1"]
  let best = ""
  let bestScore = Number.POSITIVE_INFINITY

  for (const encoding of encodings) {
    try {
      const decoded = new TextDecoder(encoding).decode(buffer)
      const score = corruptionScore(decoded)
      if (score < bestScore) {
        best = decoded
        bestScore = score
      }
    } catch {
      // Some browsers may not support every legacy encoding.
    }
  }

  return best
}

function corruptionScore(text: string) {
  const replacementChars = (text.match(/\uFFFD/g) || []).length
  const controlChars = (text.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length
  return replacementChars * 5 + controlChars * 2 + (text.length < 20 ? 100 : 0)
}

function isReadableText(text: string) {
  const trimmed = text.trim()
  if (trimmed.length < 20) return false
  const replacementRatio = (trimmed.match(/\uFFFD/g) || []).length / trimmed.length
  const letters = trimmed.replace(/[^\p{L}\p{N}]/gu, "")
  return replacementRatio < 0.01 && letters.length / trimmed.length > 0.25
}

function normalizeExtractedText(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[\uFFFD]+/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
}

function hasAnyHeading(text: string, groups: string[][]) {
  const lines = text
    .toLowerCase()
    .split(/\n+/)
    .map((line) => line.replace(/^[\s•\-–—|:]+|[\s:|]+$/g, "").trim())
    .filter(Boolean)

  return groups.some((group) =>
    lines.some((line) =>
      group.some((heading) => {
        const normalizedHeading = heading.toLowerCase()
        return (
          line === normalizedHeading ||
          line.startsWith(`${normalizedHeading}:`) ||
          line.includes(normalizedHeading)
        )
      }),
    ),
  )
}

function containsAny(text: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(text))
}
function isLikelyScanned(text: string) {
  const printable = text.replace(/\s+/g, "")
  const letters = printable.replace(/[^A-Za-z0-9]/g, "")
  const ratio = letters.length / Math.max(1, printable.length)
  return ratio < 0.15
}



const SECTION_GROUPS = {
  experience: ["professional experience", "employment", "work history", "career", "work experience", "experience"],
  skills: ["technical skills", "core skills", "skills", "technologies", "tools", "tooling"],
  education: ["academic background", "education", "academics"],
  projects: ["projects", "selected projects", "project experience"],
  certifications: ["certifications", "certificates", "licenses"],
  summary: ["summary", "profile", "professional summary", "career summary"],
}

const KNOWN_SKILLS = [
  "react", "typescript", "javascript", "node", "node.js", "graphql", "rest", "html", "css", "tailwind",
  "next.js", "vite", "redux", "testing", "jest", "playwright", "cypress", "accessibility", "performance",
  "design systems", "figma", "python", "java", "c#", "sql", "postgresql", "mongodb", "azure", "aws",
  "docker", "kubernetes", "git", "ci/cd", "agile", "scrum", "mentoring", "leadership", "communication",
]

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "you", "your", "are", "will", "from", "have", "has", "our", "job",
  "role", "work", "team", "teams", "using", "use", "build", "building", "candidate", "experience", "years",
  "strong", "good", "must", "nice", "plus", "required", "preferred", "responsibilities", "responsible", "ability",
])

type JobComponents = {
  requiredSkills: string[]
  preferredSkills: string[]
  technologies: string[]
  yearsOfExperience: string[]
  responsibilities: string[]
  keywords: string[]
  softSkills: string[]
}

function normalizeScanContent(content: string | undefined, resume: string, jd: string, experience: Experience) {
  if (!content?.trim()) {
    return JSON.stringify(buildLocalAnalysis(resume, jd, experience), null, 2)
  }

  try {
    const parsed = JSON.parse(content) as ParsedResult
    const local = buildLocalAnalysis(resume, jd, experience)
    const safe: ParsedResult = {
      ats_score: clampScore(parsed.ats_score ?? parsed.total_score ?? local.ats_score ?? 0),
      total_score: clampScore(parsed.ats_score ?? parsed.total_score ?? local.total_score ?? 0),
      job_match_percent: parsed.job_match_percent ?? local.job_match_percent,
      keyword_match_percent: parsed.keyword_match_percent ?? local.keyword_match_percent,
      skill_match_percent: parsed.skill_match_percent ?? local.skill_match_percent,
      overall_fit: parsed.overall_fit ?? local.overall_fit,
      interview_probability: parsed.interview_probability ?? local.interview_probability,
      strengths: parsed.strengths ?? local.strengths,
      missing_skills: parsed.missing_skills ?? local.missing_skills,
      missing_keywords: parsed.missing_keywords ?? local.missing_keywords,
      top_improvements: parsed.top_improvements ?? local.top_improvements,
    }
    return JSON.stringify(safe, null, 2)
  } catch {
    return JSON.stringify(buildLocalAnalysis(resume, jd, experience), null, 2)
  }
}

function buildLocalAnalysis(
  resume: string,
  jd: string,
  experience: Experience,
): ParsedResult {
  const resumeLower = resume.toLowerCase()
  const components = extractJobComponents(jd)
  const jdKeywords = components.keywords
  const resumeTokens = new Set(tokenize(resumeLower))
  const keywordMatches = jdKeywords.filter((keyword) => resumeTokens.has(keyword.toLowerCase()))
  const requiredSkills = unique([...components.requiredSkills, ...components.technologies])
  const skillMatches = requiredSkills.filter((skill) => includesPhrase(resumeLower, skill))
  const missingSkills = requiredSkills.filter((skill) => !includesPhrase(resumeLower, skill)).slice(0, 12)
  const missingKeywords = jdKeywords.filter((keyword) => !resumeTokens.has(keyword.toLowerCase())).slice(0, 12)
  const keywordMatch = percent(keywordMatches.length, jdKeywords.length || 1)
  const skillMatch = percent(skillMatches.length, requiredSkills.length || 1)
  const formatting = atsFormattingScore(resume, experience, components)
  const contact = contactScore(resume)
  const jdMatch = jd.trim() ? Math.round(keywordMatch * 0.55 + skillMatch * 0.35 + responsibilityScore(resumeLower, components) * 0.1) : 45
  const atsScore = clampScore(jdMatch * 0.6 + skillMatch * 0.2 + formatting.score * 0.1 + contact.score * 0.1)
  const topImprovements = buildImprovements(missingSkills, missingKeywords, formatting.deductions, contact.deductions)

  return {
    ats_score: atsScore,
    total_score: atsScore,
    job_match_percent: jdMatch,
    keyword_match_percent: keywordMatch,
    skill_match_percent: skillMatch,
    overall_fit: summarizeFit(atsScore, missingSkills, missingKeywords),
    interview_probability: estimateInterviewProbability(atsScore),
    strengths: buildStrengths(skillMatches, keywordMatches, formatting.deductions),
    missing_skills: missingSkills,
    missing_keywords: missingKeywords,
    top_improvements: topImprovements,
  }
}

function extractJobComponents(jd: string): JobComponents {
  const lines = jd.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const lower = jd.toLowerCase()
  const requiredText = lines.filter((line) => /\b(required|must|minimum|need|qualification)/i.test(line)).join(" ") || jd
  const preferredText = lines.filter((line) => /\b(preferred|nice|plus|bonus)/i.test(line)).join(" ")
  const responsibilityLines = lines.filter((line) => /\b(responsib|deliver|build|lead|own|develop|design|manage|collaborate)/i.test(line))
  const allSkills = KNOWN_SKILLS.filter((skill) => includesPhrase(lower, skill))

  return {
    requiredSkills: KNOWN_SKILLS.filter((skill) => includesPhrase(requiredText.toLowerCase(), skill)),
    preferredSkills: KNOWN_SKILLS.filter((skill) => includesPhrase(preferredText.toLowerCase(), skill)),
    technologies: allSkills,
    yearsOfExperience: Array.from(jd.matchAll(/\b\d+\+?\s*(?:-|to)?\s*\d*\+?\s*years?\b/gi)).map((match) => match[0]),
    responsibilities: responsibilityLines.slice(0, 8),
    keywords: extractKeywords(jd),
    softSkills: ["communication", "leadership", "collaboration", "mentoring", "ownership"].filter((skill) => includesPhrase(lower, skill)),
  }
}

function extractKeywords(text: string) {
  return unique(tokenize(text).filter((word) => word.length > 2 && !STOP_WORDS.has(word))).slice(0, 35)
}

function tokenize(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.+#/-]*/gu) ?? []
}

function unique(items: string[]) {
  return Array.from(new Set(items.map((item) => item.trim()).filter(Boolean)))
}

function includesPhrase(text: string, phrase: string) {
  return text.includes(phrase.toLowerCase())
}

function percent(matches: number, total: number) {
  if (total <= 0) return 0
  return Math.round((matches / total) * 100)
}

function clampScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function formatPercent(value: number | undefined) {
  return typeof value === "number" ? `${value}%` : "-"
}

function atsFormattingScore(text: string, experience: Experience, components: JobComponents) {
  const deductions: string[] = []
  let deduction = 0
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const pages = words / 500

  if (!hasAnyHeading(text, [SECTION_GROUPS.experience])) { deduction += 10; deductions.push("Add a clear Experience section") }
  if (!hasAnyHeading(text, [SECTION_GROUPS.skills])) { deduction += 8; deductions.push("Add a clear Skills section") }
  if (!hasAnyHeading(text, [SECTION_GROUPS.education])) { deduction += 5; deductions.push("Add Education details") }
  if (!hasAnyHeading(text, [SECTION_GROUPS.projects])) { deduction += 5; deductions.push("Add relevant Projects") }
  if (experience === "fresher" && pages > 1.1) { deduction += 5; deductions.push("Tighten resume length") }
  if (experience === "experienced" && pages > 2.1) { deduction += 5; deductions.push("Tighten resume length") }
  if (containsAny(text, [/[★⭐✪✰✵➤➔➜➥➣✔✓✕✖❌]/, /\t{3,}/]) || isLikelyScanned(text)) {
    deduction += 5
    deductions.push("Use simpler ATS-friendly formatting")
  }
  if (!containsAny(text, [/\b\d+%\b/, /\$\d+/, /\b\d+x\b/i, /\b\d+\+\b/, /\b\d+\s*(users|clients|teams|projects|hours|days|weeks|months)\b/i])) {
    deduction += 8
    deductions.push("Add measurable achievements")
  }

  if (!hasAnyHeading(text, [SECTION_GROUPS.certifications])) { deduction += 2; deductions.push("Add certifications if relevant") }
  if (isTechRole(components) && !/github\.com\/[\w-]+|github:/i.test(text)) { deduction += 3; deductions.push("Add GitHub for technical roles") }
  if (components.keywords.includes("portfolio") && !/portfolio|behance|dribbble|personal site|website/i.test(text)) { deduction += 3; deductions.push("Add portfolio link") }

  return { score: clampScore(100 - Math.min(deduction, 30)), deductions }
}

function contactScore(text: string) {
  const deductions: string[] = []
  let deduction = 0
  const firstSlice = text.slice(0, Math.ceil(text.length * 0.25))

  if (!/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(firstSlice)) { deduction += 5; deductions.push("Add email") }
  if (!/(\+?\d[\d\s\-()]{6,}\d)/.test(firstSlice)) { deduction += 5; deductions.push("Add phone") }
  if (!/linkedin\.com\/in\/[\w-]+|linkedin:/i.test(text)) { deduction += 2; deductions.push("Add LinkedIn") }
  if (!/\b\d{5,6}\b|\b[A-Z][a-z]+,\s*[A-Z]{2}\b|\b[A-Z][a-z]+,\s*[A-Z][a-z]+\b/.test(firstSlice)) { deduction += 2; deductions.push("Add address or location") }

  return { score: clampScore(100 - Math.min(deduction, 14)), deductions }
}

function responsibilityScore(resumeLower: string, components: JobComponents) {
  const responsibilityKeywords = extractKeywords(components.responsibilities.join(" ")).slice(0, 12)
  if (responsibilityKeywords.length === 0) return 60
  return percent(responsibilityKeywords.filter((keyword) => resumeLower.includes(keyword)).length, responsibilityKeywords.length)
}

function buildStrengths(skillMatches: string[], keywordMatches: string[], formattingDeductions: string[]) {
  const strengths = [
    ...skillMatches.slice(0, 4).map((skill) => `Matches required skill: ${skill}`),
    ...keywordMatches.slice(0, 3).map((keyword) => `Includes JD keyword: ${keyword}`),
  ]
  if (formattingDeductions.length === 0) strengths.push("Resume includes the expected ATS sections.")
  return strengths.length ? strengths : ["Readable resume text was extracted and scored with weighted deductions."]
}

function buildImprovements(missingSkills: string[], missingKeywords: string[], formattingDeductions: string[], contactDeductions: string[]) {
  const improvements = [
    ...missingSkills.slice(0, 2).map((skill) => `★★★★★ Add ${skill} experience or project evidence`),
    ...missingKeywords.slice(0, 2).map((keyword) => `★★★★ Add ${keyword} keyword where truthful`),
  ]
  if (formattingDeductions.some((item) => item.toLowerCase().includes("measurable"))) improvements.push("★★★ Improve achievements with numbers and outcomes")
  if (contactDeductions.some((item) => item.includes("LinkedIn"))) improvements.push("★★ Add LinkedIn profile")
  if (formattingDeductions.length || contactDeductions.length) improvements.push("★ Minor formatting improvements for ATS parsing")
  return improvements.slice(0, 8)
}

function isTechRole(components: JobComponents) {
  return [...components.requiredSkills, ...components.technologies, ...components.keywords].some((item) => /react|typescript|javascript|node|python|java|developer|engineer|software|frontend|backend|fullstack|cloud|devops/i.test(item))
}

function summarizeFit(score: number, missingSkills: string[], missingKeywords: string[]) {
  if (score >= 80) return "Strong fit: the resume aligns well with the job description and needs mostly keyword/impact tuning."
  if (score >= 60) return `Moderate fit: close enough to improve quickly; prioritize ${missingSkills[0] || missingKeywords[0] || "missing JD language"}.`
  return `Low-to-moderate fit: add concrete evidence for ${missingSkills.slice(0, 2).join(", ") || "the required skills"} before applying.`
}

function estimateInterviewProbability(score: number) {
  if (score >= 85) return "High"
  if (score >= 70) return "Medium-high"
  if (score >= 55) return "Medium"
  return "Low-medium"
}

const defaultResume = `NAME: Jordan Patel
EMAIL: jordan.patel@example.com | PHONE: 555-123-9876

WORK EXPERIENCE
Senior Frontend Engineer | Acme Corp | 2021–Present
- Led design system rollout across 9 squads; cut feature lead time 40%.
- Improved TTI by 180ms via route-splitting, memoized hooks, bundle audits.
- Mentored 4 engineers; introduced visual regression pipeline and Storybook a11y checks.

EDUCATION
B.S. Computer Science, State University, 2018

SKILLS
React, TypeScript, Node, Design Systems, Accessibility, Testing, GraphQL, Performance
`

const defaultJD = `ROLE: Staff Frontend Engineer
MUST: React, TypeScript, performance optimization, design systems, accessibility, testing
NICE: Node, GraphQL, mentoring
`

export default App





