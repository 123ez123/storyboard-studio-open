import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { readSystemSettings, DEFAULT_PROMPTS } from './systemSettings.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const promptsDir = path.resolve(__dirname, '../../prompts')

const FALLBACKS: Record<string, string> = {
  'parse-script-system.md': DEFAULT_PROMPTS.parse_script_system,
  'analyze-script-system.md': DEFAULT_PROMPTS.analyze_script_system,
  'user-prompt.md': DEFAULT_PROMPTS.user_prompt_template,
}

function readPrompt(filename: string): string {
  const filePath = path.join(promptsDir, filename)
  try {
    return fs.readFileSync(filePath, 'utf-8').trim()
  } catch {
    return FALLBACKS[filename] ?? ''
  }
}

export function getParseScriptSystemPrompt(): string {
  // 中文说明：管理员在前端保存的提示词优先级最高；文件提示词只作为旧版本兜底。
  return readSystemSettings().prompts.parse_script_system || readPrompt('parse-script-system.md')
}

export function getAnalyzeScriptSystemPrompt(): string {
  return readSystemSettings().prompts.analyze_script_system || readPrompt('analyze-script-system.md')
}

export function getUserPrompt(stylePreset: string, script: string): string {
  const template = readSystemSettings().prompts.user_prompt_template || readPrompt('user-prompt.md')
  return template.replace(/\{\{stylePreset\}\}/g, stylePreset).replace(/\{\{script\}\}/g, script)
}
