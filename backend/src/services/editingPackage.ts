import fs from 'fs/promises'
import path from 'path'
import { pathToFileURL } from 'url'
import * as fsService from './fileSystem.js'
import { createZip, type ZipEntryInput } from './zipWriter.js'
import type { Project, Shot, ShotVersion } from '../types/index.js'

const DEFAULT_SHOT_DURATION_SECONDS = 3
const TIMELINE_FPS = 25

export interface EditingPackageOptions {
  durationSeconds?: number
  mediaRootPath?: string
}

export interface SaveEditingPackageOptions {
  durationSeconds?: number
  savePath?: string
}

export interface EditingPackageResult {
  fileName: string
  zip: Buffer
  summary: EditingPackageSummary
}

export interface SavedEditingPackageResult {
  fileName: string
  filePath: string
  directoryPath: string
  summary: EditingPackageSummary
}

export interface EditingPackageSummary {
  projectId: string
  projectTitle: string
  shotCount: number
  exportedShotCount: number
  missingShotCount: number
  durationSeconds: number
}

interface ExportShot {
  shot: Shot
  index: number
  shotCode: string
  selectedVersion?: ShotVersion
  mediaFileName?: string
  mediaZipPath?: string
  mediaAbsolutePath?: string
  selectionReason: string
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

function srtTime(totalSeconds: number) {
  const ms = Math.round(totalSeconds * 1000)
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor((ms % 3600000) / 60000)
  const seconds = Math.floor((ms % 60000) / 1000)
  const millis = ms % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`
}

function seconds(value: number) {
  return `${Math.round(value * TIMELINE_FPS)}/${TIMELINE_FPS}s`
}

function pickImageVersion(shot: Shot) {
  const imageVersions = shot.versions
    .filter((version) => (version.media_type ?? 'image') === 'image' && version.status !== 'failed')
    .sort((a, b) => b.version - a.version)

  const approved = shot.approved_version > 0
    ? imageVersions.find((version) => version.version === shot.approved_version)
    : undefined
  if (approved) return { version: approved, reason: 'director_approved' }

  const currentReview = shot.review_status === 'review' && shot.current_version > 0
    ? imageVersions.find((version) => version.version === shot.current_version)
    : undefined
  if (currentReview) return { version: currentReview, reason: 'latest_review' }

  const current = shot.current_version > 0
    ? imageVersions.find((version) => version.version === shot.current_version)
    : undefined
  if (current) return { version: current, reason: 'current_version' }

  return imageVersions[0]
    ? { version: imageVersions[0], reason: 'latest_available' }
    : { version: undefined, reason: 'missing_image' }
}

function extensionFromVersion(version: ShotVersion) {
  const ext = path.extname(version.filename)
  if (ext) return ext.toLowerCase()
  if (version.mime === 'image/png') return '.png'
  if (version.mime === 'image/webp') return '.webp'
  return '.jpg'
}

function uniqueShotCode(shot: Shot, index: number, used: Set<string>) {
  const base = sanitizeFileName(shot.shot_code || String((index + 1) * 10).padStart(4, '0'), `shot_${index + 1}`)
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}_${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

function makeFileUrl(value: string) {
  return pathToFileURL(value).href
}

function buildFcpxml(project: Project, shots: ExportShot[], durationSeconds: number, savedRoot?: string) {
  const totalDuration = shots.length * durationSeconds
  const mediaRoot = savedRoot ? path.join(savedRoot, 'media') : null
  const resources = [
    `    <format id="r1" name="Storyboard 1080p25" frameDuration="1/${TIMELINE_FPS}s" width="1920" height="1080"/>`,
    ...shots
      .filter((item) => item.mediaFileName)
      .map((item, assetIndex) => {
        const src = mediaRoot
          ? makeFileUrl(path.join(mediaRoot, item.mediaFileName!))
          : `file://localhost/./media/${encodeURIComponent(item.mediaFileName!)}`
        return `    <asset id="r${assetIndex + 2}" name="${xmlEscape(item.shotCode)}" start="0s" duration="${seconds(durationSeconds)}" hasVideo="1" format="r1">\n      <media-rep kind="original-media" src="${xmlEscape(src)}"/>\n    </asset>`
      }),
  ].join('\n')

  let assetIndex = 2
  const spine = shots.map((item, index) => {
    if (!item.mediaFileName) {
      return `        <gap name="${xmlEscape(`${item.shotCode}_MISSING`)}" offset="${seconds(index * durationSeconds)}" duration="${seconds(durationSeconds)}"/>`
    }
    const ref = `r${assetIndex}`
    assetIndex += 1
    const marker = item.shot.dialogue?.trim()
      ? `\n          <marker start="0s" duration="1/${TIMELINE_FPS}s" value="${xmlEscape(`${item.shotCode} ${item.shot.dialogue}`)}"/>`
      : ''
    return `        <asset-clip name="${xmlEscape(item.shotCode)}" ref="${ref}" offset="${seconds(index * durationSeconds)}" start="0s" duration="${seconds(durationSeconds)}">${marker}\n        </asset-clip>`
  }).join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">\n  <resources>\n${resources}\n  </resources>\n  <library>\n    <event name="${xmlEscape(project.title)}">\n      <project name="${xmlEscape(project.title)}_storyboard">\n        <sequence format="r1" duration="${seconds(totalDuration)}" tcStart="0s" tcFormat="NDF">\n          <spine>\n${spine}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`
}

function buildShotList(shots: ExportShot[], durationSeconds: number) {
  const header = ['shot_code', 'duration_seconds', 'version', 'selection', 'media_file', 'dialogue', 'description', 'review_status', 'task_status']
  const rows = shots.map((item) => [
    item.shotCode,
    durationSeconds,
    item.selectedVersion?.version ?? '',
    item.selectionReason,
    item.mediaFileName ?? '',
    item.shot.dialogue ?? '',
    item.shot.description ?? '',
    item.shot.review_status ?? '',
    item.shot.task_status ?? '',
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

function buildSrt(shots: ExportShot[], durationSeconds: number) {
  return shots
    .filter((item) => item.shot.dialogue?.trim())
    .map((item, index) => {
      const start = item.index * durationSeconds
      const end = start + durationSeconds
      return `${index + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${item.shotCode} ${item.shot.dialogue.trim()}\n`
    })
    .join('\n')
}

function buildReadme(project: Project, summary: EditingPackageSummary) {
  return [
    `${project.title} - 达芬奇剪辑交接包`,
    '',
    '导入建议：',
    '1. 优先打开本文件夹里的 timeline.fcpxml 导入 DaVinci Resolve。',
    '2. media 文件夹里是按镜头号命名的故事卡片图片。',
    '3. 如果软件提示媒体离线，请把媒体目录指向本包的 media 文件夹。',
    '4. 同目录的 zip 是备份包，方便复制给其他剪辑电脑。',
    '5. subtitles.srt 是台词字幕，可按需要单独导入。',
    '',
    `默认镜头时长：${summary.durationSeconds} 秒`,
    `总镜头数：${summary.shotCount}`,
    `已导出图片镜头：${summary.exportedShotCount}`,
    `缺图镜头：${summary.missingShotCount}`,
    '',
    '图片选择规则：优先导演通过版本；没有通过版本时，优先使用最新待审核/当前可用版本。',
  ].join('\n')
}

async function collectExportShots(project: Project, shots: Shot[]) {
  const used = new Set<string>()
  const exportShots: ExportShot[] = []

  for (const [index, shot] of shots.entries()) {
    const shotCode = uniqueShotCode(shot, index, used)
    const picked = pickImageVersion(shot)
    const selectedVersion = picked.version
    const mediaFileName = selectedVersion ? `${shotCode}${extensionFromVersion(selectedVersion)}` : undefined
    exportShots.push({
      shot,
      index,
      shotCode,
      selectedVersion,
      mediaFileName,
      mediaZipPath: mediaFileName ? `media/${mediaFileName}` : undefined,
      mediaAbsolutePath: selectedVersion ? fsService.getMediaPath(project.id, shot.id, selectedVersion.filename) : undefined,
      selectionReason: picked.reason,
    })
  }

  return exportShots
}

async function buildEntries(project: Project, exportShots: ExportShot[], durationSeconds: number, mediaRootPath?: string) {
  const entries: ZipEntryInput[] = []
  for (const item of exportShots) {
    if (!item.mediaZipPath || !item.mediaAbsolutePath) continue
    entries.push({
      path: item.mediaZipPath,
      data: await fs.readFile(item.mediaAbsolutePath),
    })
  }

  const summary: EditingPackageSummary = {
    projectId: project.id,
    projectTitle: project.title,
    shotCount: exportShots.length,
    exportedShotCount: exportShots.filter((item) => item.mediaFileName).length,
    missingShotCount: exportShots.filter((item) => !item.mediaFileName).length,
    durationSeconds,
  }

  entries.push(
    { path: 'timeline.fcpxml', data: buildFcpxml(project, exportShots, durationSeconds, mediaRootPath) },
    { path: 'shot_list.csv', data: buildShotList(exportShots, durationSeconds) },
    { path: 'subtitles.srt', data: buildSrt(exportShots, durationSeconds) },
    { path: 'project.json', data: JSON.stringify({ project, shots: exportShots.map((item) => item.shot), export_summary: summary }, null, 2) },
    { path: 'README.txt', data: buildReadme(project, summary) }
  )

  return { entries, summary }
}

function packageBaseName(project: Project) {
  return `${sanitizeFileName(project.title, project.id)}_davinci_package`
}

function resolveSaveTargets(savePath: string, baseName: string, fileName: string) {
  const normalized = savePath.trim()
  if (!normalized) throw new Error('保存路径不能为空')
  if (path.extname(normalized).toLowerCase() === '.zip') {
    const filePath = path.resolve(normalized)
    return {
      filePath,
      directoryPath: path.join(path.dirname(filePath), path.basename(filePath, '.zip')),
    }
  }
  const directoryPath = path.resolve(normalized, baseName)
  return {
    filePath: path.join(directoryPath, fileName),
    directoryPath,
  }
}

async function writeEntriesToDirectory(directoryPath: string, entries: ZipEntryInput[]) {
  const root = path.resolve(directoryPath)
  await fs.mkdir(root, { recursive: true })
  for (const entry of entries) {
    const target = path.resolve(root, entry.path)
    // 防止 zip 内部路径误写到交接文件夹外面。
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error(`非法导出路径：${entry.path}`)
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, entry.data)
  }
}

export async function buildEditingPackage(projectId: string, options: EditingPackageOptions = {}): Promise<EditingPackageResult> {
  const project = await fsService.readProject(projectId)
  const shots = await fsService.readAllShots(projectId)
  const durationSeconds = Math.max(1, Math.min(60, options.durationSeconds ?? DEFAULT_SHOT_DURATION_SECONDS))
  const exportShots = await collectExportShots(project, shots)
  const fileName = `${packageBaseName(project)}.zip`
  const mediaRootPath = options.mediaRootPath ? path.resolve(options.mediaRootPath) : undefined
  const { entries, summary } = await buildEntries(project, exportShots, durationSeconds, mediaRootPath)
  return {
    fileName,
    zip: createZip(entries),
    summary,
  }
}

export async function saveEditingPackage(projectId: string, options: SaveEditingPackageOptions): Promise<SavedEditingPackageResult> {
  const project = await fsService.readProject(projectId)
  const fileName = `${packageBaseName(project)}.zip`
  const targets = resolveSaveTargets(options.savePath ?? '', packageBaseName(project), fileName)
  const shots = await fsService.readAllShots(projectId)
  const durationSeconds = Math.max(1, Math.min(60, options.durationSeconds ?? DEFAULT_SHOT_DURATION_SECONDS))
  const exportShots = await collectExportShots(project, shots)
  const { entries, summary } = await buildEntries(project, exportShots, durationSeconds, targets.directoryPath)
  const zip = createZip(entries)

  // 保存到共享盘时直接写出展开目录，剪辑同事不用先解压也能导入 FCPXML。
  await writeEntriesToDirectory(targets.directoryPath, entries)
  const filePath = targets.filePath
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, zip)
  return {
    fileName,
    filePath,
    directoryPath: targets.directoryPath,
    summary,
  }
}
