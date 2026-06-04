import fs from 'fs/promises'
import path from 'path'
import { execFile, spawn } from 'child_process'
import { config } from '../config.js'
import * as fsService from './fileSystem.js'
import { getAssetFile } from './assetCatalogDb.js'
import type { MaterialSource, Project, RefAsset, Shot } from '../types/index.js'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm'])

export interface BlenderStatus {
  configured: boolean
  executable?: string
  message: string
}

export interface BlenderWorkspace {
  workspacePath: string
  sourcePath: string
  outputPath: string
  contextPath: string
  scriptPath: string
  blendPath: string
  backupPath?: string
}

export interface BlenderOpenResult extends BlenderWorkspace {
  opened: boolean
  executable?: string
  reusedExistingBlend?: boolean
  message: string
}

export interface BlenderImportResult {
  imported: boolean
  version?: number
  fileName?: string
  filePath?: string
  mediaType?: 'image' | 'video'
  workspacePath: string
  outputPath: string
  message: string
}

export interface BlenderOutputFile {
  name: string
  path: string
  url: string
  mediaType: 'image' | 'video'
  size: number
  mtimeMs: number
  mtime: string
}

export interface BlenderOutputStatus {
  workspacePath: string
  outputPath: string
  files: BlenderOutputFile[]
  latest: BlenderOutputFile | null
  message: string
}

async function fileExists(filePath: string) {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

function backupTimestamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

async function backupExistingBlend(workspace: BlenderWorkspace) {
  if (!await fileExists(workspace.blendPath)) return undefined
  const backupDir = path.join(workspace.workspacePath, 'backups')
  await fs.mkdir(backupDir, { recursive: true })
  const backupPath = path.join(backupDir, `shot_preview_backup_${backupTimestamp()}.blend`)
  await fs.copyFile(workspace.blendPath, backupPath)
  await fs.unlink(workspace.blendPath)
  return backupPath
}

interface BlenderReferenceMedia {
  id: string
  label: string
  role: string
  copied_filename: string
  copied_path: string
  original_path: string
}

function normalizePath(value: string) {
  return value.replace(/\\/g, path.sep)
}

async function pathExists(filePath: string) {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function listWindowsVersionedCandidates(root: string) {
  try {
    const entries = await fs.readdir(root, { withFileTypes: true })
    return entries
      .filter((item) => item.isDirectory())
      .map((item) => path.join(root, item.name, 'blender.exe'))
  } catch {
    return []
  }
}

async function blenderCandidates() {
  const configured = config.blender.executable ? [normalizePath(config.blender.executable)] : []
  const platformCandidates = process.platform === 'darwin'
    ? [
        '/Applications/Blender.app/Contents/MacOS/Blender',
        path.join(process.env.HOME ?? '', 'Applications/Blender.app/Contents/MacOS/Blender'),
      ]
    : process.platform === 'win32'
      ? [
          'C:/Program Files/Blender Foundation/Blender/blender.exe',
          'C:/Program Files (x86)/Blender Foundation/Blender/blender.exe',
          ...(await listWindowsVersionedCandidates('C:/Program Files/Blender Foundation')),
          ...(await listWindowsVersionedCandidates('C:/Program Files (x86)/Blender Foundation')),
        ]
      : [
          '/usr/bin/blender',
          '/usr/local/bin/blender',
          '/snap/bin/blender',
        ]
  return [...configured, ...platformCandidates].filter(Boolean)
}

export async function findBlenderExecutable() {
  for (const candidate of await blenderCandidates()) {
    if (await pathExists(candidate)) return candidate
  }
  return null
}

export async function blenderStatus(): Promise<BlenderStatus> {
  const executable = await findBlenderExecutable()
  if (executable) {
    return {
      configured: true,
      executable,
      message: '已找到 Blender，可以从平台打开。',
    }
  }
  return {
    configured: false,
    message: '没有找到 Blender。请安装 Blender，或在 backend/.env 配置 BLENDER_EXECUTABLE 为 blender 可执行文件路径。',
  }
}

function assertInside(root: string, target: string) {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  const relative = path.relative(resolvedRoot, resolvedTarget)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('文件路径不在允许的工作目录内')
  }
}

function openFolder(folderPath: string) {
  return new Promise<void>((resolve, reject) => {
    if (process.platform === 'darwin') {
      execFile('open', [folderPath], (error) => error ? reject(error) : resolve())
      return
    }
    if (process.platform === 'win32') {
      execFile('explorer.exe', [folderPath], (error) => error ? reject(error) : resolve())
      return
    }
    execFile('xdg-open', [folderPath], (error) => error ? reject(error) : resolve())
  })
}

export function blenderWorkspace(projectId: string, shotId: string): BlenderWorkspace {
  const workspacePath = path.join(config.projectsDir, projectId, shotId, 'blender')
  return {
    workspacePath,
    sourcePath: path.join(workspacePath, 'source'),
    outputPath: path.join(workspacePath, 'output'),
    contextPath: path.join(workspacePath, 'context.json'),
    scriptPath: path.join(workspacePath, 'open_in_blender.py'),
    blendPath: path.join(workspacePath, 'shot_preview.blend'),
  }
}

function versionMediaUrl(projectId: string, shotId: string, shot: Shot) {
  const current = shot.versions.find((item) => item.version === shot.current_version)
  if (!current) return null
  return {
    version: current.version,
    filename: current.filename,
    path: fsService.getMediaPath(projectId, shotId, current.filename),
    media_type: current.media_type ?? 'image',
  }
}

async function copyCurrentVersion(projectId: string, shotId: string, shot: Shot, workspace: BlenderWorkspace) {
  const current = versionMediaUrl(projectId, shotId, shot)
  if (!current) return null
  const ext = path.extname(current.filename)
  const targetName = `current_version_v${String(current.version).padStart(3, '0')}${ext}`
  const targetPath = path.join(workspace.sourcePath, targetName)
  await fs.copyFile(current.path, targetPath)
  return {
    ...current,
    copied_filename: targetName,
    copied_path: targetPath,
  }
}

function pythonString(value: string) {
  return JSON.stringify(value)
}

function safeSourceName(input: string) {
  const base = path.parse(input).name || input
  return base
    .replace(/[\\/:*?"<>|#%&{}$!'@+=`]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80)
}

async function cleanGeneratedSourceRefs(workspace: BlenderWorkspace) {
  try {
    const entries = await fs.readdir(workspace.sourcePath, { withFileTypes: true })
    await Promise.all(entries
      .filter((entry) => entry.isFile() && entry.name.startsWith('ref_'))
      .map((entry) => fs.unlink(path.join(workspace.sourcePath, entry.name)).catch(() => undefined)))
  } catch {
  }
}

function isImageFilePath(filePath: string) {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

function materialKey(material: MaterialSource) {
  if (material.kind === 'asset') return `asset:${material.asset_id}`
  if (material.kind === 'asset-catalog-file') return `catalog:${material.file_id}`
  return `version:${material.version}`
}

async function copyReferenceToSource(
  workspace: BlenderWorkspace,
  input: {
    id: string
    label: string
    role: string
    filePath: string
  },
  index: number
): Promise<BlenderReferenceMedia | null> {
  if (!isImageFilePath(input.filePath)) return null
  try {
    await fs.access(input.filePath)
    const ext = path.extname(input.filePath)
    const copiedFilename = `ref_${String(index).padStart(2, '0')}_${safeSourceName(input.label)}${ext}`
    const copiedPath = path.join(workspace.sourcePath, copiedFilename)
    await fs.copyFile(input.filePath, copiedPath)
    return {
      id: input.id,
      label: input.label,
      role: input.role,
      copied_filename: copiedFilename,
      copied_path: copiedPath,
      original_path: input.filePath,
    }
  } catch {
    return null
  }
}

function refLabel(ref: RefAsset) {
  const typeLabel = ref.type === 'character' ? '人物' : ref.type === 'scene' ? '场景' : '道具'
  return `${typeLabel}-${ref.name || ref.id}`
}

async function collectBlenderReferences(projectId: string, shotId: string, shot: Shot, workspace: BlenderWorkspace) {
  const refsDir = fsService.globalRefsDir()
  const [globalRefs, globalEntities] = await Promise.all([
    fsService.readGlobalRefs(),
    fsService.readGlobalEntities(),
  ])
  const refMap = new Map(globalRefs.map((item) => [item.id, item]))
  const materials = shot.generation_context?.image.materials ?? []
  const candidates: Array<{ id: string; label: string; role: string; filePath: string }> = []
  const seen = new Set<string>()

  function addCandidate(key: string, candidate: { id: string; label: string; role: string; filePath: string }) {
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(candidate)
  }

  function addRefAsset(assetId: string, role = '绑定资产') {
    const ref = refMap.get(assetId)
    if (!ref) return
    addCandidate(`asset:${assetId}`, {
      id: assetId,
      label: refLabel(ref),
      role,
      filePath: path.join(refsDir, ref.filename),
    })
  }

  function addCatalogFile(fileId: string, role = '资产库') {
    const file = getAssetFile(fileId)
    if (!file || file.file_type !== 'image') return
    addCandidate(`catalog:${fileId}`, {
      id: fileId,
      label: file.display_name || file.original_name || fileId,
      role,
      filePath: file.file_path,
    })
  }

  function addShotVersion(version: number, role = '镜头版本') {
    const target = shot.versions.find((item) => item.version === version)
    if (!target || (target.media_type ?? 'image') !== 'image') return
    addCandidate(`version:${version}`, {
      id: `version_${version}`,
      label: `镜头版本 v${version}`,
      role,
      filePath: fsService.getMediaPath(projectId, shotId, target.filename),
    })
  }

  for (const material of materials) {
    if (material.kind === 'asset') addRefAsset(material.asset_id, '手动参考')
    if (material.kind === 'asset-catalog-file') addCatalogFile(material.file_id, '手动参考')
    if (material.kind === 'shot-version') addShotVersion(material.version, '手动参考')
    seen.add(`manual:${materialKey(material)}`)
  }

  for (const fileId of shot.asset_catalog_file_ids ?? []) addCatalogFile(fileId, '镜头绑定')
  for (const assetId of shot.reference_ids ?? []) addRefAsset(assetId, '镜头绑定')

  if (shot.scene_id) {
    const scene = globalEntities.scenes.find((item) => item.id === shot.scene_id)
    for (const assetId of scene?.asset_ids ?? []) addRefAsset(assetId, '场景绑定')
  }

  for (const binding of shot.character_bindings ?? []) {
    const character = globalEntities.characters.find((item) => item.id === binding.character_id)
    const variant = character?.variants.find((item) => item.id === binding.variant_id) ?? character?.variants[0]
    for (const assetId of variant?.asset_ids ?? []) addRefAsset(assetId, '人物绑定')
  }

  for (const propId of shot.prop_ids ?? []) {
    const prop = globalEntities.props.find((item) => item.id === propId)
    for (const assetId of prop?.asset_ids ?? []) addRefAsset(assetId, '道具绑定')
  }

  const copied: BlenderReferenceMedia[] = []
  for (const candidate of candidates.slice(0, 12)) {
    const item = await copyReferenceToSource(workspace, candidate, copied.length + 1)
    if (item) copied.push(item)
  }
  return copied
}

function buildBlenderScript(contextPath: string, blendPath: string) {
  return `import json
import os
import bpy

context_path = ${pythonString(contextPath)}
blend_path = ${pythonString(blendPath)}

with open(context_path, 'r', encoding='utf-8') as handle:
    ctx = json.load(handle)

output_path = ctx.get('output_path')
render_file = os.path.join(output_path, 'render.png')
preview_video_file = os.path.join(output_path, 'preview.mp4')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()

camera_data = bpy.data.cameras.new('Storyboard Camera')
camera = bpy.data.objects.new('Storyboard Camera', camera_data)
bpy.context.collection.objects.link(camera)
camera.location = (0, -6, 3)
camera.rotation_euler = (1.1, 0, 0)
bpy.context.scene.camera = camera

light_data = bpy.data.lights.new('Key Light', type='AREA')
light = bpy.data.objects.new('Key Light', light_data)
bpy.context.collection.objects.link(light)
light.location = (0, -3, 5)
light.data.energy = 450
light.data.size = 4

bpy.ops.mesh.primitive_plane_add(size=4, location=(0, 0, 0))
plane = bpy.context.object
plane.name = 'Blocking Plane'

text = '\\n'.join([
    'Shot ' + str(ctx.get('shot_code') or ''),
    ctx.get('description') or '',
    '',
    ctx.get('prompt') or '',
])
bpy.ops.object.text_add(location=(-2.6, 1.8, 1.2), rotation=(1.2, 0, 0))
text_obj = bpy.context.object
text_obj.name = 'Storyboard Notes'
text_obj.data.body = text[:900]
text_obj.data.align_x = 'LEFT'
text_obj.data.size = 0.22

def create_reference_plane(item, index):
    file_path = item.get('copied_path')
    if not file_path or not os.path.exists(file_path):
        return
    try:
        image = bpy.data.images.load(file_path)
    except Exception:
        return
    width = max(float(image.size[0] or 1), 1.0)
    height = max(float(image.size[1] or 1), 1.0)
    aspect = width / height
    plane_width = 1.35
    plane_height = plane_width / aspect
    col = index % 4
    row = index // 4
    x = -2.55 + col * 1.7
    y = 2.2
    z = 3.1 - row * 1.15

    bpy.ops.mesh.primitive_plane_add(size=1, location=(x, y, z), rotation=(1.5708, 0, 0))
    plane = bpy.context.object
    plane.name = 'Reference ' + str(index + 1) + ' - ' + str(item.get('label') or '')
    plane.scale = (plane_width, plane_height, 1)

    mat = bpy.data.materials.new('Reference Material ' + str(index + 1))
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    output_node = nodes.new(type='ShaderNodeOutputMaterial')
    emission_node = nodes.new(type='ShaderNodeEmission')
    texture_node = nodes.new(type='ShaderNodeTexImage')
    texture_node.image = image
    emission_node.inputs['Strength'].default_value = 1.0
    mat.node_tree.links.new(texture_node.outputs['Color'], emission_node.inputs['Color'])
    mat.node_tree.links.new(emission_node.outputs['Emission'], output_node.inputs['Surface'])
    plane.data.materials.append(mat)

    label = str(item.get('role') or '') + ' · ' + str(item.get('label') or '')
    bpy.ops.object.text_add(location=(x - 0.65, y, z - plane_height * 0.62 - 0.08), rotation=(1.5708, 0, 0))
    label_obj = bpy.context.object
    label_obj.name = 'Reference Label ' + str(index + 1)
    label_obj.data.body = label[:60]
    label_obj.data.align_x = 'LEFT'
    label_obj.data.size = 0.09

for idx, item in enumerate(ctx.get('reference_media') or []):
    create_reference_plane(item, idx)

bpy.context.scene.render.resolution_x = 1920
bpy.context.scene.render.resolution_y = 1080
bpy.context.scene.render.filepath = render_file
bpy.context.scene.render.image_settings.file_format = 'PNG'
bpy.context.scene.frame_start = 1
bpy.context.scene.frame_end = 75

os.makedirs(output_path, exist_ok=True)

readme_path = os.path.join(output_path, 'README.txt')
with open(readme_path, 'w', encoding='utf-8') as handle:
    handle.write('把 Blender 渲染出来的图片或视频放在这个文件夹，网页里的“导入成果”才会找到。\\n')
    handle.write('导出图片：Blender 右侧 N 面板 > Storyboard Platform > Save Render To Storyboard Output。\\n')
    handle.write('导出视频：Blender 右侧 N 面板 > Storyboard Platform > Save Preview Video To Storyboard Output。\\n')

class STORYBOARD_OT_save_render_to_output(bpy.types.Operator):
    bl_idname = 'storyboard.save_render_to_output'
    bl_label = 'Save Render To Storyboard Output'
    bl_description = '渲染当前镜头并保存到平台 output 文件夹'

    def execute(self, context):
        scene = context.scene
        scene.render.filepath = render_file
        scene.render.image_settings.file_format = 'PNG'
        os.makedirs(output_path, exist_ok=True)
        bpy.ops.render.render(write_still=True)
        self.report({'INFO'}, 'Saved to ' + render_file)
        return {'FINISHED'}

class STORYBOARD_OT_save_preview_video_to_output(bpy.types.Operator):
    bl_idname = 'storyboard.save_preview_video_to_output'
    bl_label = 'Save Preview Video To Storyboard Output'
    bl_description = '渲染当前时间线视频预演并保存到平台 output 文件夹'

    def execute(self, context):
        scene = context.scene
        scene.render.filepath = preview_video_file
        scene.render.image_settings.file_format = 'FFMPEG'
        scene.render.ffmpeg.format = 'MPEG4'
        scene.render.ffmpeg.codec = 'H264'
        scene.render.ffmpeg.audio_codec = 'AAC'
        os.makedirs(output_path, exist_ok=True)
        bpy.ops.render.render(animation=True)
        self.report({'INFO'}, 'Saved preview video to ' + preview_video_file)
        return {'FINISHED'}

class STORYBOARD_PT_platform_panel(bpy.types.Panel):
    bl_label = 'Storyboard Platform'
    bl_idname = 'STORYBOARD_PT_platform_panel'
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = 'Storyboard'

    def draw(self, context):
        layout = self.layout
        layout.label(text='Output')
        layout.label(text=output_path)
        layout.operator('storyboard.save_render_to_output', icon='RENDER_STILL')
        layout.operator('storyboard.save_preview_video_to_output', icon='RENDER_ANIMATION')

for item in (STORYBOARD_OT_save_render_to_output, STORYBOARD_OT_save_preview_video_to_output, STORYBOARD_PT_platform_panel):
    try:
        bpy.utils.unregister_class(item)
    except Exception:
        pass
    bpy.utils.register_class(item)

bpy.ops.wm.save_as_mainfile(filepath=blend_path)
`
}

async function writeWorkspaceContext(
  project: Project,
  shot: Shot,
  workspace: BlenderWorkspace,
  copiedCurrent: Awaited<ReturnType<typeof copyCurrentVersion>>,
  referenceMedia: BlenderReferenceMedia[]
) {
  const context = {
    project_id: project.id,
    project_title: project.title,
    shot_id: shot.id,
    shot_code: shot.shot_code,
    description: shot.description,
    dialogue: shot.dialogue,
    prompt: shot.prompt,
    shot_type: shot.shot_type,
    current_version: shot.current_version,
    approved_version: shot.approved_version,
    current_media: copiedCurrent,
    reference_media: referenceMedia,
    source_path: workspace.sourcePath,
    output_path: workspace.outputPath,
    expected_output_names: [
      'render.png',
      'render.jpg',
      'preview.mp4',
    ],
  }
  await fs.writeFile(workspace.contextPath, JSON.stringify(context, null, 2), 'utf-8')
  await fs.writeFile(workspace.scriptPath, buildBlenderScript(workspace.contextPath, workspace.blendPath), 'utf-8')
}

export async function prepareBlenderWorkspace(projectId: string, shotId: string, options: { writeScript?: boolean } = {}) {
  const writeScript = options.writeScript ?? true
  const [project, shot] = await Promise.all([
    fsService.readProject(projectId),
    fsService.readShot(projectId, shotId),
  ])
  const workspace = blenderWorkspace(projectId, shotId)
  await fs.mkdir(workspace.sourcePath, { recursive: true })
  await fs.mkdir(workspace.outputPath, { recursive: true })
  await cleanGeneratedSourceRefs(workspace)
  await fs.writeFile(
    path.join(workspace.outputPath, 'README.txt'),
    [
      'Blender 成果请保存到这个文件夹。',
      '支持导入：png、jpg、webp、mp4、mov、webm。',
      '重新从平台打开 Blender 后，可在右侧 N 面板 > Storyboard Platform 点击 Save Render To Storyboard Output 导出图片。',
      '也可以点击 Save Preview Video To Storyboard Output 导出 preview.mp4 视频预演。',
      '',
    ].join('\n'),
    'utf-8'
  )
  const copiedCurrent = await copyCurrentVersion(projectId, shotId, shot, workspace)
  const referenceMedia = await collectBlenderReferences(projectId, shotId, shot, workspace)
  if (writeScript) {
    await writeWorkspaceContext(project, shot, workspace, copiedCurrent, referenceMedia)
  } else {
    await fs.writeFile(workspace.contextPath, JSON.stringify({
      project_id: project.id,
      project_title: project.title,
      shot_id: shot.id,
      shot_code: shot.shot_code,
      description: shot.description,
      dialogue: shot.dialogue,
      prompt: shot.prompt,
      shot_type: shot.shot_type,
      current_version: shot.current_version,
      approved_version: shot.approved_version,
      current_media: copiedCurrent,
      reference_media: referenceMedia,
      source_path: workspace.sourcePath,
      output_path: workspace.outputPath,
      existing_blend_preserved: true,
    }, null, 2), 'utf-8')
  }
  return workspace
}

export async function rebuildBlenderWorkspace(projectId: string, shotId: string) {
  const workspace = blenderWorkspace(projectId, shotId)
  await fs.mkdir(workspace.workspacePath, { recursive: true })
  const backupPath = await backupExistingBlend(workspace)
  const prepared = await prepareBlenderWorkspace(projectId, shotId, { writeScript: true })
  return {
    ...prepared,
    backupPath,
    message: backupPath
      ? '已备份旧 Blender 工程，并准备好新的工程脚本。下次打开会创建新工程。'
      : '没有旧 Blender 工程需要备份，已准备好新的工程脚本。',
  }
}

export async function openBlenderForShot(projectId: string, shotId: string): Promise<BlenderOpenResult> {
  const baseWorkspace = blenderWorkspace(projectId, shotId)
  const shouldReuseExistingBlend = await fileExists(baseWorkspace.blendPath)
  // 中文说明：返修时已有 .blend 就只更新 source/context/output，不重新跑初始化脚本，避免覆盖制作人员摆好的场景。
  const workspace = await prepareBlenderWorkspace(projectId, shotId, { writeScript: !shouldReuseExistingBlend })
  const executable = await findBlenderExecutable()
  if (!executable) {
    return {
      ...workspace,
      opened: false,
      message: '已创建 Blender 工作目录，但没有找到 Blender。请配置 BLENDER_EXECUTABLE 后再打开。',
    }
  }

  // 中文说明：第一次没有 .blend 时运行平台脚本创建工程；返修时直接打开旧 .blend，不清空场景。
  const args = shouldReuseExistingBlend
    ? [workspace.blendPath]
    : ['--python', workspace.scriptPath]
  const child = spawn(executable, args, {
    detached: true,
    stdio: 'ignore',
  })
  child.unref()

  return {
    ...workspace,
    opened: true,
    executable,
    reusedExistingBlend: shouldReuseExistingBlend,
    message: shouldReuseExistingBlend
      ? '已打开之前的 Blender 工程，保留上次摆好的场景。参考图和上下文已更新到 source/context。'
      : '已创建并打开新的 Blender 工程。完成后把渲染图片或视频放到 output 文件夹，再回到页面导入成果。',
  }
}

function mimeForOutput(ext: string) {
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.mp4') return 'video/mp4'
  if (ext === '.mov') return 'video/quicktime'
  if (ext === '.webm') return 'video/webm'
  return 'application/octet-stream'
}

async function latestOutputFile(outputPath: string) {
  const files = await listOutputFilesByPath(outputPath)
  return files[0] ?? null
}

async function listOutputFilesByPath(outputPath: string) {
  await fs.mkdir(outputPath, { recursive: true })
  const entries = await fs.readdir(outputPath, { withFileTypes: true })
  const candidates = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!IMAGE_EXTENSIONS.has(ext) && !VIDEO_EXTENSIONS.has(ext)) continue
    const filePath = path.join(outputPath, entry.name)
    assertInside(outputPath, filePath)
    const stat = await fs.stat(filePath)
    candidates.push({ name: entry.name, path: filePath, ext, size: stat.size, mtimeMs: stat.mtimeMs, mtime: stat.mtime.toISOString() })
  }
  return candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
}

export async function importLatestBlenderOutput(projectId: string, shotId: string): Promise<BlenderImportResult> {
  const workspace = blenderWorkspace(projectId, shotId)
  const latest = await latestOutputFile(workspace.outputPath)
  if (!latest) {
    return {
      imported: false,
      workspacePath: workspace.workspacePath,
      outputPath: workspace.outputPath,
      message: 'output 文件夹里还没有可导入的图片或视频。支持 png、jpg、webp、mp4、mov、webm。',
    }
  }

  const buffer = await fs.readFile(latest.path)
  const isImage = IMAGE_EXTENSIONS.has(latest.ext)
  const mediaType = isImage ? 'image' : 'video'
  const version = isImage
    ? await fsService.saveImageVersion(projectId, shotId, buffer, {
        model: 'blender',
        source: 'generated',
      })
    : await fsService.saveMediaVersion(projectId, shotId, buffer, {
        extension: latest.ext.replace(/^\./, ''),
        model: 'blender',
        media_type: 'video',
        mime: mimeForOutput(latest.ext),
        source: 'generated',
      })

  return {
    imported: true,
    version,
    fileName: latest.name,
    filePath: latest.path,
    mediaType,
    workspacePath: workspace.workspacePath,
    outputPath: workspace.outputPath,
    message: `已导入 Blender ${mediaType === 'image' ? '图片' : '视频'}成果为 v${version}。`,
  }
}

export async function blenderOutputStatus(projectId: string, shotId: string): Promise<BlenderOutputStatus> {
  const workspace = blenderWorkspace(projectId, shotId)
  const files = await listOutputFilesByPath(workspace.outputPath)
  const mapped = files.map((item) => {
    const mediaType: 'image' | 'video' = IMAGE_EXTENSIONS.has(item.ext) ? 'image' : 'video'
    return {
      name: item.name,
      path: item.path,
      url: `/images/${encodeURIComponent(projectId)}/${encodeURIComponent(shotId)}/blender/output/${encodeURIComponent(item.name)}?t=${Math.round(item.mtimeMs)}`,
      mediaType,
      size: item.size,
      mtimeMs: item.mtimeMs,
      mtime: item.mtime,
    }
  })
  return {
    workspacePath: workspace.workspacePath,
    outputPath: workspace.outputPath,
    files: mapped,
    latest: mapped[0] ?? null,
    message: mapped[0] ? '已检测到 Blender 成果。' : 'output 文件夹里还没有可导入的图片或视频。',
  }
}

export async function openBlenderOutputFolder(projectId: string, shotId: string) {
  const workspace = blenderWorkspace(projectId, shotId)
  await fs.mkdir(workspace.outputPath, { recursive: true })
  assertInside(workspace.workspacePath, workspace.outputPath)
  await openFolder(workspace.outputPath)
  return {
    workspacePath: workspace.workspacePath,
    outputPath: workspace.outputPath,
    message: '已打开 Blender output 文件夹。',
  }
}
