import fs from 'fs/promises'
import path from 'path'
import { readProject } from './fileSystem.js'
import { getSeedanceCardDir, readSeedanceBoard } from './seedanceStore.js'
import { createZip, type ZipEntryInput } from './zipWriter.js'
import type { Project, SeedanceCard, SeedanceVideoVersion } from '../types/index.js'

const TIMELINE_FPS = 25

export interface SeedanceEditingPackageSummary {
  projectId: string
  projectTitle: string
  cardCount: number
  exportedVideoCount: number
  missingVideoCount: number
  totalDurationSeconds: number
}

export interface SeedanceEditingPackageResult {
  fileName: string
  zip: Buffer
  summary: SeedanceEditingPackageSummary
}

interface ExportCard {
  card: SeedanceCard
  index: number
  code: string
  durationSeconds: number
  selectedVersion?: SeedanceVideoVersion
  mediaFileName?: string
  mediaZipPath?: string
  mediaAbsolutePath?: string
}

function sanitizeFileName(value: string, fallback: string) {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
  return cleaned || fallback
}

function xmlEscape(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`
}

function seconds(value: number) {
  return `${Math.max(1, Math.round(value * TIMELINE_FPS))}/${TIMELINE_FPS}s`
}

function selectedVideo(card: SeedanceCard) {
  const valid = card.video_versions
    .filter((version) => version.filename)
    .sort((a, b) => b.version - a.version)
  if (!valid.length) return undefined
  return valid.find((version) => version.version === card.selected_video_version) ?? valid[0]
}

function cardDurationSeconds(card: SeedanceCard, version?: SeedanceVideoVersion) {
  if (version?.duration_ms && version.duration_ms > 0) return Math.max(1, Math.round(version.duration_ms / 1000))
  return Math.max(1, Math.round(card.duration || 8))
}

function extensionFromVersion(version: SeedanceVideoVersion) {
  const ext = path.extname(version.filename)
  return ext || '.mp4'
}

function buildFcpxml(project: Project, cards: ExportCard[]) {
  const totalDuration = cards.reduce((sum, item) => sum + item.durationSeconds, 0)
  const resources = [
    `    <format id="r1" name="Seedance 1080p25" frameDuration="1/${TIMELINE_FPS}s" width="1920" height="1080"/>`,
    ...cards
      .filter((item) => item.mediaFileName)
      .map((item, assetIndex) => {
        const src = `file://localhost/./media/${encodeURIComponent(item.mediaFileName!)}`
        return `    <asset id="r${assetIndex + 2}" name="${xmlEscape(item.code)}" start="0s" duration="${seconds(item.durationSeconds)}" hasVideo="1" hasAudio="1" format="r1">\n      <media-rep kind="original-media" src="${xmlEscape(src)}"/>\n    </asset>`
      }),
  ].join('\n')

  let offset = 0
  let assetIndex = 2
  const spine = cards.map((item) => {
    const currentOffset = offset
    offset += item.durationSeconds
    if (!item.mediaFileName) {
      return `        <gap name="${xmlEscape(`${item.code}_MISSING_VIDEO`)}" offset="${seconds(currentOffset)}" duration="${seconds(item.durationSeconds)}"/>`
    }
    const ref = `r${assetIndex}`
    assetIndex += 1
    const markerText = `${item.code} ${item.card.title}`.trim()
    return `        <asset-clip name="${xmlEscape(item.code)}" ref="${ref}" offset="${seconds(currentOffset)}" start="0s" duration="${seconds(item.durationSeconds)}">\n          <marker start="0s" duration="1/${TIMELINE_FPS}s" value="${xmlEscape(markerText)}"/>\n        </asset-clip>`
  }).join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">\n  <resources>\n${resources}\n  </resources>\n  <library>\n    <event name="${xmlEscape(project.title)}">\n      <project name="${xmlEscape(project.title)}_seedance_video">\n        <sequence format="r1" duration="${seconds(totalDuration)}" tcStart="0s" tcFormat="NDF">\n          <spine>\n${spine}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`
}

function buildCardList(cards: ExportCard[]) {
  const header = ['sequence_id', 'title', 'duration_seconds', 'video_version', 'media_file', 'description', 'prompt']
  const rows = cards.map((item) => [
    item.code,
    item.card.title,
    item.durationSeconds,
    item.selectedVersion?.version ?? '',
    item.mediaFileName ?? '',
    item.card.description,
    item.card.prompt,
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

function buildReadme(project: Project, summary: SeedanceEditingPackageSummary) {
  return [
    `${project.title} - Seedance 达芬奇剪辑交接包`,
    '',
    '导入建议：',
    '1. 优先打开 timeline.fcpxml 导入 DaVinci Resolve。',
    '2. media 文件夹里是按视频卡片顺序整理的视频文件。',
    '3. 如果软件提示媒体离线，请把媒体目录指向本包的 media 文件夹。',
    '4. sequence_list.csv 保存了卡片标题、时长和提示词，方便剪辑核对。',
    '',
    `视频卡片数：${summary.cardCount}`,
    `已导出视频：${summary.exportedVideoCount}`,
    `缺视频卡片：${summary.missingVideoCount}`,
    `总时长：${summary.totalDurationSeconds} 秒`,
  ].join('\n')
}

async function collectExportCards(project: Project) {
  const board = await readSeedanceBoard(project.id)
  const used = new Set<string>()
  const cards: ExportCard[] = []

  for (const [index, card] of board.cards.entries()) {
    const sequenceBase = sanitizeFileName(card.title || `SEQ${String(index + 1).padStart(2, '0')}`, `SEQ${String(index + 1).padStart(2, '0')}`)
    let code = `${String(index + 1).padStart(2, '0')}_${sequenceBase}`
    let suffix = 2
    while (used.has(code)) {
      code = `${String(index + 1).padStart(2, '0')}_${sequenceBase}_${suffix}`
      suffix += 1
    }
    used.add(code)
    const version = selectedVideo(card)
    const durationSeconds = cardDurationSeconds(card, version)
    const mediaFileName = version
      ? `${sanitizeFileName(project.title, project.id)}_${code}${extensionFromVersion(version)}`
      : undefined
    cards.push({
      card,
      index,
      code,
      durationSeconds,
      selectedVersion: version,
      mediaFileName,
      mediaZipPath: mediaFileName ? `media/${mediaFileName}` : undefined,
      mediaAbsolutePath: version ? path.join(getSeedanceCardDir(project.id, card.id), version.filename) : undefined,
    })
  }

  return cards
}

export async function buildSeedanceEditingPackage(projectId: string): Promise<SeedanceEditingPackageResult> {
  const project = await readProject(projectId)
  const exportCards = await collectExportCards(project)
  const entries: ZipEntryInput[] = []

  for (const item of exportCards) {
    if (!item.mediaZipPath || !item.mediaAbsolutePath) continue
    const data = await fs.readFile(item.mediaAbsolutePath).catch(() => null)
    if (!data) {
      item.mediaFileName = undefined
      item.mediaZipPath = undefined
      item.mediaAbsolutePath = undefined
      continue
    }
    entries.push({ path: item.mediaZipPath, data })
  }

  const summary: SeedanceEditingPackageSummary = {
    projectId: project.id,
    projectTitle: project.title,
    cardCount: exportCards.length,
    exportedVideoCount: exportCards.filter((item) => item.mediaFileName).length,
    missingVideoCount: exportCards.filter((item) => !item.mediaFileName).length,
    totalDurationSeconds: exportCards.reduce((sum, item) => sum + item.durationSeconds, 0),
  }

  entries.push(
    { path: 'timeline.fcpxml', data: buildFcpxml(project, exportCards) },
    { path: 'sequence_list.csv', data: buildCardList(exportCards) },
    { path: 'seedance_board.json', data: JSON.stringify({ board: await readSeedanceBoard(project.id), export_summary: summary }, null, 2) },
    { path: 'README.txt', data: buildReadme(project, summary) }
  )

  const fileName = `${sanitizeFileName(project.title, project.id)}_seedance_davinci_package.zip`
  return {
    fileName,
    zip: createZip(entries),
    summary,
  }
}
