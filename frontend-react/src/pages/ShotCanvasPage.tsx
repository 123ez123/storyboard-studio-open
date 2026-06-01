import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addEdge,
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
  type Viewport,
  type XYPosition,
} from '@xyflow/react'
import { CheckCircle2, Copy, Download, Eye, FileText, Film, FolderOpen, ImagePlus, Layers, Maximize2, MessageSquareText, MousePointer2, Sparkles, SquarePlus, Trash2, Users, WandSparkles, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useParams } from 'react-router-dom'
import { getShot } from '../api/projects'
import { listReferences } from '../api/references'
import { generateShotImage } from '../api/shots'
import { listTasks } from '../api/tasks'
import type { AssetType, MaterialSource, RefAsset, ReferenceMode, Shot, TaskRecord } from '../api/types'
import { useShotRealtime } from '../hooks/useShotRealtime'

type ImageModel = 'nano-banana' | 'gpt-image-2'
type ImageAspectRatio = '1:1' | '3:2' | '2:3' | '4:3' | '3:4' | '16:9' | '9:16' | '21:9'

type ShotFlowNode = Node<{ shot: Shot }, 'shot'>
type PromptFlowNode = Node<{
  prompt: string
  onPromptChange: (nodeId: string, prompt: string) => void
  onDelete: (nodeId: string) => void
  onDuplicate: (nodeId: string) => void
  onOptimize: (nodeId: string) => void
}, 'prompt'>
type ImageGenerateFlowNode = Node<{
  task?: TaskRecord
  disabled: boolean
  model: ImageModel
  imageSize: string
  aspectRatio: ImageAspectRatio
  executionCount: number
  onModelChange: (nodeId: string, model: ImageModel) => void
  onImageSizeChange: (nodeId: string, imageSize: string) => void
  onAspectRatioChange: (nodeId: string, aspectRatio: ImageAspectRatio) => void
  onExecutionCountChange: (nodeId: string, executionCount: number) => void
  onGenerate: (nodeId: string) => void
  onDelete: (nodeId: string) => void
  onDuplicate: (nodeId: string) => void
}, 'imageGenerate'>
type ImageResultFlowNode = Node<{ shot: Shot; imageUrl: string | null }, 'imageResult'>
type AssetFlowNode = Node<{ asset: RefAsset; imageUrl: string }, 'asset'>
type CanvasNode = ShotFlowNode | PromptFlowNode | ImageGenerateFlowNode | ImageResultFlowNode | AssetFlowNode
type CommandPaletteState = {
  open: boolean
  screenX: number
  screenY: number
  flowPosition: XYPosition
  query: string
}
type NodeContextMenuState = {
  nodeId: string
  screenX: number
  screenY: number
}

function NodeActions({ onDelete, onDuplicate, onOptimize }: {
  onDelete?: () => void
  onDuplicate?: () => void
  onOptimize?: () => void
}) {
  return (
    <div className="node-actions nodrag">
      {onOptimize ? <button title="优化提示词" onClick={onOptimize}><WandSparkles size={14} /></button> : null}
      {onDuplicate ? <button title="复制节点" onClick={onDuplicate}><Copy size={14} /></button> : null}
      {onDelete ? <button title="删除节点" onClick={onDelete}><Trash2 size={14} /></button> : null}
    </div>
  )
}

function ShotNode({ data, selected }: NodeProps<ShotFlowNode>) {
  const imageUrl = getCurrentImageUrl(data.shot)
  const approved = data.shot.approved_version > 0
  return (
    <div className={`canvas-node shot-node content-shot-card ${approved ? 'approved-card' : ''}`}>
      {selected ? <div className="node-selected-dot" /> : null}
      <Handle type="source" position={Position.Right} />
      <div className="node-card-head">
        <p className="node-kicker">分镜卡</p>
        <span className={approved ? 'status-pill approved' : 'status-pill review'}>{approved ? '导演已通过' : '待审核'}</span>
      </div>
      <h3>{data.shot.description || '未命名镜头'}</h3>
      {imageUrl ? <img className="shot-card-thumb" src={imageUrl} alt={data.shot.description || '分镜图'} /> : null}
      <p>{data.shot.dialogue || '暂无对白'}</p>
      <div className="continue-dot" title="基于这个分镜继续生成">+</div>
    </div>
  )
}

function PromptNode({ id, data, selected }: NodeProps<PromptFlowNode>) {
  return (
    <div className="canvas-node prompt-node">
      {selected ? (
        <NodeActions
          onOptimize={() => data.onOptimize(id)}
          onDuplicate={() => data.onDuplicate(id)}
          onDelete={() => data.onDelete(id)}
        />
      ) : null}
      <Handle className="node-handle" type="target" position={Position.Left} />
      <Handle className="node-handle" type="source" position={Position.Right} />
      <div className="node-card-head">
        <p className="node-kicker">精修指令</p>
        <span className="status-pill draft">可编辑</span>
      </div>
      <textarea value={data.prompt} onChange={(event) => data.onPromptChange(id, event.target.value)} placeholder="写下这次要怎么改，比如：保留角色，强化夕阳逆光，加一点紧张情绪。" />
    </div>
  )
}

function ImageGenerateNode({ id, data, selected }: NodeProps<ImageGenerateFlowNode>) {
  const task = data.task
  const running = task?.status === 'pending' || task?.status === 'running'

  return (
    <div className="canvas-node generate-node">
      {selected ? (
        <NodeActions
          onDuplicate={() => data.onDuplicate(id)}
          onDelete={() => data.onDelete(id)}
        />
      ) : null}
      <Handle className="node-handle" type="target" position={Position.Left} />
      <Handle className="node-handle" type="source" position={Position.Right} />
      <div className="node-card-head">
        <p className="node-kicker">生成控制</p>
        <span className={running ? 'status-pill running' : 'status-pill draft'}>{running ? '生成中' : '就绪'}</span>
      </div>
      <label>
        模型
        <select value={data.model} onChange={(event) => data.onModelChange(id, event.target.value as ImageModel)}>
          <option value="nano-banana">Nano Banana</option>
          <option value="gpt-image-2">GPT Image 2</option>
        </select>
      </label>
      {data.model === 'nano-banana' ? (
        <div className="node-grid-2">
          <label>
            清晰度
            <select value={data.imageSize} onChange={(event) => data.onImageSizeChange(id, event.target.value)}>
              <option value="1K">1K</option>
              <option value="2K">2K</option>
              <option value="4K">4K</option>
            </select>
          </label>
          <label>
            画幅
            <select value={data.aspectRatio} onChange={(event) => data.onAspectRatioChange(id, event.target.value as ImageAspectRatio)}>
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
              <option value="4:3">4:3</option>
              <option value="3:4">3:4</option>
              <option value="21:9">21:9</option>
            </select>
          </label>
        </div>
      ) : (
        <label>
          尺寸
          <select value={data.imageSize} onChange={(event) => data.onImageSizeChange(id, event.target.value)}>
            <option value="1024x1024">1024 x 1024</option>
            <option value="1536x1024">1536 x 1024</option>
            <option value="1024x1536">1024 x 1536</option>
            <option value="2048x1152">2048 x 1152</option>
          </select>
        </label>
      )}
      <label>
        执行次数
        <select value={String(data.executionCount)} onChange={(event) => data.onExecutionCountChange(id, Number(event.target.value))}>
          <option value="1">1 次</option>
          <option value="2">2 次</option>
          <option value="3">3 次</option>
          <option value="4">4 次</option>
        </select>
      </label>
      <button className="primary-button" disabled={data.disabled || running} onClick={() => data.onGenerate(id)}>
        {task?.status === 'failed' ? <XCircle size={15} /> : <Sparkles size={15} />}
        {running ? `生成中 ${task?.progress ?? 0}%` : task?.status === 'failed' ? '重新生成' : '生成图片'}
      </button>
      {task?.error ? <p className="node-error">{task.error}</p> : <p>基于左侧分镜和精修指令生成新版本。</p>}
    </div>
  )
}

function ImageResultNode({ data, selected }: NodeProps<ImageResultFlowNode>) {
  return (
    <div className="canvas-node result-node">
      {selected ? <div className="node-selected-dot" /> : null}
      <Handle className="node-handle" type="target" position={Position.Left} />
      <Handle className="node-handle" type="source" position={Position.Right} />
      <div className="node-card-head">
        <p className="node-kicker">生成结果</p>
        <span className="status-pill draft">当前版本</span>
      </div>
      {data.imageUrl ? (
        <img src={data.imageUrl} alt={data.shot.description || '镜头结果'} />
      ) : (
        <div className="empty-result">暂无生成图片</div>
      )}
      <p>当前版本 v{data.shot.current_version || data.shot.approved_version || 0}</p>
    </div>
  )
}

function AssetNode({ data, selected }: NodeProps<AssetFlowNode>) {
  return (
    <div className="canvas-node asset-node">
      {selected ? <div className="node-selected-dot" /> : null}
      <Handle className="node-handle" type="source" position={Position.Right} />
      <p className="node-kicker">{data.asset.type === 'character' ? '角色参考' : data.asset.type === 'scene' ? '场景参考' : '道具参考'}</p>
      <img src={data.imageUrl} alt={data.asset.name} />
      <h3>{data.asset.name}</h3>
    </div>
  )
}

const nodeTypes: NodeTypes = {
  shot: ShotNode,
  prompt: PromptNode,
  imageGenerate: ImageGenerateNode,
  imageResult: ImageResultNode,
  asset: AssetNode,
}

const initialViewport: Viewport = { x: 50, y: 54, zoom: 0.62 }

function defaultGenerateData(
  task: TaskRecord | undefined,
  disabled: boolean,
  handlers: Pick<ImageGenerateFlowNode['data'], 'onGenerate' | 'onModelChange' | 'onImageSizeChange' | 'onAspectRatioChange' | 'onExecutionCountChange' | 'onDelete' | 'onDuplicate'>,
): ImageGenerateFlowNode['data'] {
  return {
    task,
    disabled,
    model: 'nano-banana',
    imageSize: '1K',
    aspectRatio: '16:9',
    executionCount: 1,
    ...handlers,
  }
}

function optimizePrompt(prompt: string, fallback: string) {
  const base = (prompt || fallback || '').trim()
  if (!base) return ''
  const styleSuffix = '，3D动画电影分镜，角色一致，构图清晰，空间层次明确，电影级灯光，高质量渲染，无文字，无水印'
  if (base.includes('3D动画电影分镜')) return base
  return `${base}${styleSuffix}`
}

function collectUpstreamNodeIds(nodeId: string, edges: Edge[]) {
  const found = new Set<string>()
  const stack = [nodeId]
  while (stack.length) {
    const target = stack.pop()
    if (!target) continue
    for (const edge of edges) {
      if (edge.target !== target || found.has(edge.source)) continue
      found.add(edge.source)
      stack.push(edge.source)
    }
  }
  return Array.from(found)
}

function getCurrentImageUrl(shot: Shot | undefined) {
  if (!shot) return null
  const versionNo = shot.current_version || shot.approved_version
  if (!versionNo) return null
  const version = shot.versions.find((item) => item.version === versionNo)
  if (!version || (version.media_type ?? 'image') !== 'image') return null
  return `/images/${shot.project_id}/${shot.id}/${version.filename}?t=${encodeURIComponent(shot.updated_at)}`
}

export function ShotCanvasPage() {
  const { projectId = '', shotId = '' } = useParams()
  const queryClient = useQueryClient()
  const storageKey = `storyboard-canvas:v4-production:${projectId}:${shotId}`
  useShotRealtime(queryClient, projectId, shotId)
  const shotQuery = useQuery({
    queryKey: ['shot', projectId, shotId],
    queryFn: () => getShot(projectId, shotId),
    enabled: !!projectId && !!shotId,
  })
  const tasksQuery = useQuery({
    queryKey: ['tasks', projectId, shotId],
    queryFn: () => listTasks({ projectId, shotId }),
    enabled: !!projectId && !!shotId,
  })

  const [composerPrompt, setComposerPrompt] = useState('')
  const [composerModel, setComposerModel] = useState<ImageModel>('nano-banana')
  const [composerImageSize, setComposerImageSize] = useState('2K')
  const [composerAspectRatio, setComposerAspectRatio] = useState<ImageAspectRatio>('16:9')
  const [composerExecutionCount, setComposerExecutionCount] = useState(1)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false)
  const [assetFilter, setAssetFilter] = useState<AssetType | 'all'>('all')
  const [assetAttachTargetId, setAssetAttachTargetId] = useState<string | null>(null)
  const [flowViewport, setFlowViewport] = useState<Viewport>(initialViewport)
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<CanvasNode, Edge> | null>(null)
  const [commandPalette, setCommandPalette] = useState<CommandPaletteState | null>(null)
  const [nodeContextMenu, setNodeContextMenu] = useState<NodeContextMenuState | null>(null)
  const lastPointerPositionRef = useRef<XYPosition>({ x: 680, y: 420 })
  const generateMutation = useMutation({
    mutationFn: (input: {
      prompt: string
      model: ImageModel
      imageSize: string
      aspectRatio: ImageAspectRatio
      executionCount: number
      referenceIds?: string[]
      materials?: MaterialSource[]
      referenceMode?: ReferenceMode
    }) => Promise.all(
      Array.from({ length: Math.max(1, Math.min(input.executionCount, 4)) }, () => generateShotImage(projectId, shotId, {
        prompt: input.prompt,
        model: input.model,
        imageSize: input.model === 'nano-banana' ? input.imageSize : undefined,
        aspectRatio: input.model === 'nano-banana' ? input.aspectRatio : undefined,
        size: input.model === 'gpt-image-2' ? input.imageSize : undefined,
        reference_ids: input.referenceIds,
        materials: input.materials,
        reference_mode: input.referenceMode,
      }))
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', projectId, shotId] })
    },
  })
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const nodesRef = useRef<CanvasNode[]>([])
  const edgesRef = useRef<Edge[]>([])
  const promptFallbackRef = useRef('')
  const refsQuery = useQuery({
    queryKey: ['references'],
    queryFn: () => listReferences(),
  })

  const visibleAssets = useMemo(() => {
    const refs = refsQuery.data ?? []
    return assetFilter === 'all' ? refs : refs.filter((asset) => asset.type === assetFilter)
  }, [assetFilter, refsQuery.data])

  useEffect(() => {
    nodesRef.current = nodes
  }, [nodes])

  useEffect(() => {
    edgesRef.current = edges
  }, [edges])

  useEffect(() => {
    promptFallbackRef.current = shotQuery.data?.prompt ?? ''
  }, [shotQuery.data?.prompt])

  const findPromptForGenerate = useCallback((generateNodeId: string) => {
    const upstreamPromptIds = collectUpstreamNodeIds(generateNodeId, edgesRef.current)
    const promptNode = nodesRef.current.find((node): node is PromptFlowNode =>
      node.type === 'prompt' && upstreamPromptIds.includes(node.id)
    )
    return promptNode?.data.prompt || promptFallbackRef.current || ''
  }, [])

  const collectMaterialsForGenerate = useCallback((generateNodeId: string) => {
    const upstreamNodeIds = collectUpstreamNodeIds(generateNodeId, edgesRef.current)
    const assetIds = Array.from(new Set(nodesRef.current
      .filter((node): node is AssetFlowNode => node.type === 'asset' && upstreamNodeIds.includes(node.id))
      .map((node) => node.data.asset.id)))
    const materials: MaterialSource[] = assetIds.map((assetId) => ({ kind: 'asset', asset_id: assetId }))
    return {
      referenceIds: assetIds.length ? assetIds : undefined,
      materials: materials.length ? materials : undefined,
      referenceMode: materials.length > 3 ? 'light' as const : materials.length ? 'full' as const : undefined,
    }
  }, [])

  const handleGenerateImage = useCallback((nodeId: string) => {
    const node = nodesRef.current.find((item): item is ImageGenerateFlowNode => item.id === nodeId && item.type === 'imageGenerate')
    if (!node) return
    const materialContext = collectMaterialsForGenerate(nodeId)
    generateMutation.mutate({
      prompt: findPromptForGenerate(nodeId),
      model: node.data.model,
      imageSize: node.data.imageSize,
      aspectRatio: node.data.aspectRatio,
      executionCount: node.data.executionCount,
      ...materialContext,
    })
  }, [collectMaterialsForGenerate, findPromptForGenerate, generateMutation.mutate])

  const deleteNode = useCallback((nodeId: string) => {
    setNodes((current) => current.filter((node) => node.id !== nodeId))
    setEdges((current) => current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId))
    setSelectedNodeId((current) => current === nodeId ? null : current)
  }, [setEdges, setNodes])

  const disconnectNode = useCallback((nodeId: string) => {
    setEdges((current) => current.filter((edge) => edge.source !== nodeId && edge.target !== nodeId))
  }, [setEdges])

  const toggleBypassNode = useCallback((nodeId: string) => {
    setNodes((current) => current.map((node) => {
      if (node.id !== nodeId) return node
      const classNames = new Set((node.className ?? '').split(' ').filter(Boolean))
      if (classNames.has('node-bypassed')) classNames.delete('node-bypassed')
      else classNames.add('node-bypassed')
      return { ...node, className: Array.from(classNames).join(' ') }
    }))
  }, [setNodes])

  const duplicateNode = useCallback((nodeId: string, targetPosition?: XYPosition) => {
    const source = nodesRef.current.find((node) => node.id === nodeId)
    if (!source || source.type === 'shot' || source.type === 'imageResult') return
    const copiedId = `${source.type}-${Date.now()}`
    const position = targetPosition
      ? { x: Math.round(targetPosition.x / 10) * 10, y: Math.round(targetPosition.y / 10) * 10 }
      : { x: source.position.x + 40, y: source.position.y + 40 }
    setNodes((current) => [
      ...current,
      {
        ...source,
        id: copiedId,
        position,
        selected: true,
      } as CanvasNode,
    ])
    setSelectedNodeId(copiedId)
  }, [setNodes])

  const optimizePromptNode = useCallback((nodeId: string) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'prompt'
        ? { ...node, data: { ...node.data, prompt: optimizePrompt(node.data.prompt, shotQuery.data?.prompt ?? '') } }
        : node
    )))
  }, [setNodes, shotQuery.data?.prompt])

  const handlePromptChange = useCallback((nodeId: string, prompt: string) => {
    setComposerPrompt(prompt)
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'prompt'
        ? { ...node, data: { ...node.data, prompt } }
        : node
    )))
  }, [setNodes])

  const handleModelChange = useCallback((nodeId: string, model: ImageModel) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'imageGenerate'
        ? {
          ...node,
          data: {
            ...node.data,
            model,
            imageSize: model === 'nano-banana' ? '2K' : '1024x1024',
          },
        }
        : node
    )))
  }, [setNodes])

  const handleImageSizeChange = useCallback((nodeId: string, imageSize: string) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'imageGenerate'
        ? { ...node, data: { ...node.data, imageSize } }
        : node
    )))
  }, [setNodes])

  const handleAspectRatioChange = useCallback((nodeId: string, aspectRatio: ImageAspectRatio) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'imageGenerate'
        ? { ...node, data: { ...node.data, aspectRatio } }
        : node
    )))
  }, [setNodes])

  const handleExecutionCountChange = useCallback((nodeId: string, executionCount: number) => {
    setNodes((current) => current.map((node) => (
      node.id === nodeId && node.type === 'imageGenerate'
        ? { ...node, data: { ...node.data, executionCount } }
        : node
    )))
  }, [setNodes])

  const generateHandlers = useMemo(() => ({
    onGenerate: handleGenerateImage,
    onModelChange: handleModelChange,
    onImageSizeChange: handleImageSizeChange,
    onAspectRatioChange: handleAspectRatioChange,
    onExecutionCountChange: handleExecutionCountChange,
    onDelete: deleteNode,
    onDuplicate: duplicateNode,
  }), [deleteNode, duplicateNode, handleAspectRatioChange, handleExecutionCountChange, handleGenerateImage, handleImageSizeChange, handleModelChange])

  const promptHandlers = useMemo(() => ({
    onPromptChange: handlePromptChange,
    onDelete: deleteNode,
    onDuplicate: duplicateNode,
    onOptimize: optimizePromptNode,
  }), [deleteNode, duplicateNode, handlePromptChange, optimizePromptNode])

  const activeImageTask = useMemo(() => {
    const tasks = tasksQuery.data?.filter((task) => task.type === 'image.generate') ?? []
    return tasks
      .filter((task) => task.status === 'pending' || task.status === 'running' || task.status === 'failed')
      .sort((a, b) => b.createdAt - a.createdAt)[0]
  }, [tasksQuery.data])

  const buildDefaultNodes = useCallback((shot: Shot): CanvasNode[] => [
    { id: 'shot', type: 'shot', position: { x: 240, y: 150 }, data: { shot } },
    { id: 'prompt', type: 'prompt', position: { x: 610, y: 190 }, data: { prompt: shot.prompt, ...promptHandlers } },
    {
      id: 'image-generate',
      type: 'imageGenerate',
      position: { x: 610, y: 480 },
      data: defaultGenerateData(activeImageTask, generateMutation.isPending, generateHandlers),
    },
    { id: 'image-result', type: 'imageResult', position: { x: 970, y: 170 }, data: { shot, imageUrl: getCurrentImageUrl(shot) } },
  ], [activeImageTask, generateHandlers, generateMutation.isPending, promptHandlers])

  const buildDefaultEdges = useCallback((): Edge[] => [
    { id: 'shot-prompt', source: 'shot', target: 'prompt', animated: true },
    { id: 'prompt-generate', source: 'prompt', target: 'image-generate', animated: true },
    { id: 'generate-result', source: 'image-generate', target: 'image-result', animated: true },
  ], [])

  useEffect(() => {
    const shot = shotQuery.data
    if (!shot || nodes.length > 0) return
    const raw = localStorage.getItem(storageKey)
    if (raw) {
      try {
        const saved = JSON.parse(raw) as { nodes: CanvasNode[]; edges: Edge[] }
        setNodes(saved.nodes.map((node) => {
          if (node.type === 'shot') return { ...node, data: { shot } }
          if (node.type === 'prompt') return { ...node, data: { ...node.data, ...promptHandlers } }
          if (node.type === 'imageGenerate') {
            return {
              ...node,
              data: {
                ...defaultGenerateData(activeImageTask, generateMutation.isPending, generateHandlers),
                model: node.data.model ?? 'nano-banana',
                imageSize: node.data.imageSize ?? '1K',
                aspectRatio: node.data.aspectRatio ?? '16:9',
                executionCount: node.data.executionCount ?? 1,
              },
            }
          }
          if (node.type === 'imageResult') return { ...node, data: { shot, imageUrl: getCurrentImageUrl(shot) } }
          return node
        }))
        setEdges(saved.edges ?? buildDefaultEdges())
        return
      } catch {
        localStorage.removeItem(storageKey)
      }
    }
    setNodes(buildDefaultNodes(shot))
    setEdges(buildDefaultEdges())
  }, [
    activeImageTask,
    buildDefaultEdges,
    buildDefaultNodes,
    generateHandlers,
    generateMutation.isPending,
    nodes.length,
    promptHandlers,
    setEdges,
    setNodes,
    shotQuery.data,
    storageKey,
  ])

  useEffect(() => {
    const shot = shotQuery.data
    if (!shot || nodes.length === 0) return
    setNodes((current) => current.map((node) => {
      if (node.type === 'shot') return { ...node, data: { shot } }
      if (node.type === 'imageGenerate') {
        const sameTask = node.data.task?.id === activeImageTask?.id && node.data.task?.status === activeImageTask?.status && node.data.task?.progress === activeImageTask?.progress
        if (sameTask && node.data.disabled === generateMutation.isPending) return node
        return { ...node, data: { ...node.data, task: activeImageTask, disabled: generateMutation.isPending, ...generateHandlers } }
      }
      if (node.type === 'imageResult') return { ...node, data: { shot, imageUrl: getCurrentImageUrl(shot) } }
      return node
    }))
  }, [activeImageTask, generateHandlers, generateMutation.isPending, nodes.length, setNodes, shotQuery.data])

  useEffect(() => {
    if (!shotQuery.data) return
    setComposerPrompt((current) => current || shotQuery.data?.prompt || '')
  }, [shotQuery.data])

  useEffect(() => {
    if (!nodes.length) return
    const serializableNodes = nodes.map((node) => {
      if (node.type === 'prompt') return { ...node, data: { prompt: node.data.prompt } }
      if (node.type === 'imageGenerate') {
        return {
          ...node,
          data: {
            model: node.data.model,
            imageSize: node.data.imageSize,
            aspectRatio: node.data.aspectRatio,
            executionCount: node.data.executionCount,
          },
        }
      }
      return node
    })
    localStorage.setItem(storageKey, JSON.stringify({ nodes: serializableNodes, edges }))
  }, [edges, nodes, storageKey])

  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge({ ...connection, animated: true }, current))
  }, [setEdges])

  const handleNodesChange = useCallback((changes: Parameters<typeof onNodesChange>[0]) => {
    onNodesChange(changes)
    const selected = changes.find((change) => (
      change.type === 'select' && 'selected' in change && change.selected
    ))
    if (!selected || !('id' in selected)) return
    setSelectedNodeId(selected.id)
    const node = nodesRef.current.find((item) => item.id === selected.id)
    if (node?.type === 'prompt') {
      setComposerPrompt(node.data.prompt)
    }
    if (node?.type === 'imageGenerate') {
      setComposerPrompt(findPromptForGenerate(node.id))
      setComposerModel(node.data.model)
      setComposerImageSize(node.data.imageSize)
      setComposerAspectRatio(node.data.aspectRatio)
      setComposerExecutionCount(node.data.executionCount)
    }
  }, [findPromptForGenerate, onNodesChange])

  const addPromptNode = useCallback((position?: XYPosition) => {
    setNodes((current) => [
      ...current,
      {
        id: `prompt-${Date.now()}`,
        type: 'prompt',
        position: position ?? { x: 610, y: 430 + current.length * 16 },
        data: { prompt: composerPrompt, ...promptHandlers },
      },
    ])
  }, [composerPrompt, promptHandlers, setNodes])

  const addGenerateNode = useCallback((position?: XYPosition) => {
    setNodes((current) => [
      ...current,
      {
        id: `image-generate-${Date.now()}`,
        type: 'imageGenerate',
        position: position ?? { x: 970, y: 430 + current.length * 16 },
        data: defaultGenerateData(activeImageTask, generateMutation.isPending, generateHandlers),
      },
    ])
  }, [activeImageTask, generateHandlers, generateMutation.isPending, setNodes])

  const addAssetNode = useCallback((asset: RefAsset) => {
    const targetNode = assetAttachTargetId
      ? nodesRef.current.find((node) => node.id === assetAttachTargetId)
      : null
    const id = `asset-${asset.id}-${Date.now()}`
    const position = targetNode
      ? { x: targetNode.position.x - 270, y: targetNode.position.y + 32 }
      : { x: 360 + nodesRef.current.length * 18, y: 430 + nodesRef.current.length * 12 }
    setNodes((current) => [
      ...current,
      {
        id,
        type: 'asset',
        position,
        data: {
          asset,
          imageUrl: `/images/refs/${asset.filename}`,
        },
      },
    ])
    if (targetNode?.type === 'imageGenerate') {
      setEdges((current) => addEdge({
        id: `${id}-${targetNode.id}`,
        source: id,
        target: targetNode.id,
        animated: true,
      }, current))
    }
    setAssetDrawerOpen(false)
    setAssetAttachTargetId(null)
  }, [assetAttachTargetId, setEdges, setNodes])

  const selectedNode = useMemo(() => (
    selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) ?? null : null
  ), [nodes, selectedNodeId])

  const paletteItems = useMemo(() => {
    const items = [
      { id: 'prompt', label: '提示词节点', desc: '编写或拆分单镜头生图提示词', icon: FileText, action: addPromptNode },
      { id: 'imageGenerate', label: '图片生成节点', desc: '选择模型、画幅和执行次数', icon: ImagePlus, action: addGenerateNode },
    ]
    const keyword = commandPalette?.query.trim().toLowerCase() ?? ''
    if (!keyword) return items
    return items.filter((item) => `${item.label} ${item.desc} ${item.id}`.toLowerCase().includes(keyword))
  }, [addGenerateNode, addPromptNode, commandPalette?.query])

  const openCommandPalette = useCallback((event: ReactMouseEvent) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('.react-flow__node, .react-flow__controls, .react-flow__minimap, .command-palette, .canvas-toolstrip, .canvas-left-rail, .canvas-inspector')) {
      return
    }
    const flowPosition = flowInstance?.screenToFlowPosition(
      { x: event.clientX, y: event.clientY },
      { snapToGrid: true },
    ) ?? { x: 620, y: 420 }
    setCommandPalette({
      open: true,
      screenX: event.clientX,
      screenY: event.clientY,
      flowPosition,
      query: '',
    })
  }, [flowInstance])

  const runPaletteItem = useCallback((item: typeof paletteItems[number]) => {
    if (!commandPalette) return
    item.action(commandPalette.flowPosition)
    setCommandPalette(null)
  }, [commandPalette])

  const dockGenerateNodeId = useMemo(() => {
    if (selectedNode?.type === 'imageGenerate') return selectedNode.id
    if (selectedNode?.type === 'prompt') {
      return edges.find((edge) => edge.source === selectedNode.id && nodes.some((node) => node.id === edge.target && node.type === 'imageGenerate'))?.target ?? null
    }
    return null
  }, [edges, nodes, selectedNode])

  const selectedMaterialCount = useMemo(() => {
    if (!dockGenerateNodeId) return 0
    return collectMaterialsForGenerate(dockGenerateNodeId).materials?.length ?? 0
  }, [collectMaterialsForGenerate, dockGenerateNodeId, edges, nodes])

  // 这些统计只服务右侧生产看板，方便导演和美术快速判断当前镜头有没有素材、提示词和生成结果。
  const canvasStats = useMemo(() => ({
    promptCount: nodes.filter((node) => node.type === 'prompt').length,
    generateCount: nodes.filter((node) => node.type === 'imageGenerate').length,
    assetCount: nodes.filter((node) => node.type === 'asset').length,
    resultCount: nodes.filter((node) => node.type === 'imageResult').length,
  }), [nodes])

  const selectedNodeLabel = useMemo(() => {
    if (!selectedNode) return '未选中节点'
    if (selectedNode.type === 'shot') return '镜头说明'
    if (selectedNode.type === 'prompt') return '提示词节点'
    if (selectedNode.type === 'imageGenerate') return '图片生成节点'
    if (selectedNode.type === 'imageResult') return '结果预览'
    return '资产参考'
  }, [selectedNode])

  const handleComposerGenerate = useCallback(() => {
    const materialContext = dockGenerateNodeId ? collectMaterialsForGenerate(dockGenerateNodeId) : {}
    generateMutation.mutate({
      prompt: composerPrompt || shotQuery.data?.prompt || '',
      model: composerModel,
      imageSize: composerImageSize,
      aspectRatio: composerAspectRatio,
      executionCount: composerExecutionCount,
      ...materialContext,
    })
  }, [
    collectMaterialsForGenerate,
    composerAspectRatio,
    composerExecutionCount,
    composerImageSize,
    composerModel,
    composerPrompt,
    dockGenerateNodeId,
    generateMutation,
    shotQuery.data?.prompt,
  ])

  const selectedDockStyle = useMemo(() => {
    if (!selectedNode || selectedNode.type !== 'prompt' && selectedNode.type !== 'imageGenerate') return undefined
    const nodeHeight = selectedNode.type === 'imageGenerate' ? 300 : 180
    const left = selectedNode.position.x * flowViewport.zoom + flowViewport.x + 18 * flowViewport.zoom
    const top = (selectedNode.position.y + nodeHeight) * flowViewport.zoom + flowViewport.y + 16
    return {
      left: Math.max(120, Math.min(left, window.innerWidth - 760)),
      top: Math.max(140, Math.min(top, window.innerHeight - 260)),
    }
  }, [flowViewport, selectedNode])

  const shouldShowNodeDock = selectedNode?.type === 'prompt' || selectedNode?.type === 'imageGenerate'

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (commandPalette?.open && event.key === 'Escape') {
        setCommandPalette(null)
        return
      }
      const duplicatePressed = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd'
      if (!duplicatePressed || !selectedNodeId) return
      event.preventDefault()
      const target = flowInstance?.screenToFlowPosition(lastPointerPositionRef.current, { snapToGrid: true })
      duplicateNode(selectedNodeId, target)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [commandPalette?.open, duplicateNode, flowInstance, selectedNodeId])

  return (
    <main className={`canvas-page production-canvas ${flowViewport.zoom < 0.5 ? 'canvas-zoomed-out' : ''}`}>
      <section
        className="flow-wrap"
        onClickCapture={(event) => {
          if (event.detail === 2) openCommandPalette(event)
        }}
        onDoubleClickCapture={openCommandPalette}
        onMouseMove={(event) => {
          lastPointerPositionRef.current = { x: event.clientX, y: event.clientY }
        }}
      >
        <div className="canvas-titlebar">
          <div>
            <p className="eyebrow">Storyboard Refinement Canvas</p>
            <h1>{shotQuery.data?.description || '单镜头制作台'}</h1>
            <div className="canvas-meta-row">
              <span><Film size={13} /> 镜头精修</span>
              <span><Users size={13} /> 局域网协作</span>
              <span><CheckCircle2 size={13} /> 待导演审核</span>
            </div>
          </div>
          <div className="canvas-title-actions">
            <button className="ghost-button" onClick={() => {
              setAssetAttachTargetId(null)
              setAssetDrawerOpen(true)
            }}>
              <Layers size={16} />
              素材库
            </button>
            <button className="ghost-button">
              <Maximize2 size={16} />
            </button>
          </div>
        </div>
        <div className="canvas-left-rail">
          <button title="选择 / 拖动画布"><MousePointer2 size={21} /></button>
          <button title="添加提示词" onClick={() => addPromptNode()}><FileText size={21} /></button>
          <button title="添加图片生成" onClick={() => addGenerateNode()}><ImagePlus size={21} /></button>
          <button title="打开素材库" onClick={() => {
            setAssetAttachTargetId(null)
            setAssetDrawerOpen(true)
          }}><FolderOpen size={21} /></button>
          <button title="导出"><Download size={21} /></button>
        </div>
        <div className="canvas-board-tag">
          <span>无限画布</span>
          <strong>像摆分镜板一样，把分镜、参考、指令和结果放在一起</strong>
        </div>
        <div className="canvas-toolstrip">
          <button className="ghost-button" onClick={() => addPromptNode()}>
            <FileText size={15} />
            精修指令
          </button>
          <button className="ghost-button" onClick={() => addGenerateNode()}>
            <ImagePlus size={15} />
            生成新版本
          </button>
          <button
            className="ghost-button"
            onClick={() => {
              if (!shotQuery.data) return
              setNodes(buildDefaultNodes(shotQuery.data))
              setEdges(buildDefaultEdges())
            }}
          >
            <SquarePlus size={15} />
            重置画布
          </button>
        </div>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onInit={setFlowInstance}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, node) => {
            setSelectedNodeId(node.id)
            if (node.type === 'prompt') {
              const promptNode = node as PromptFlowNode
              setComposerPrompt(promptNode.data.prompt)
            }
            if (node.type === 'imageGenerate') {
              const generateNode = node as ImageGenerateFlowNode
              setComposerPrompt(findPromptForGenerate(generateNode.id))
              setComposerModel(generateNode.data.model)
              setComposerImageSize(generateNode.data.imageSize)
              setComposerAspectRatio(generateNode.data.aspectRatio)
              setComposerExecutionCount(generateNode.data.executionCount)
            }
          }}
          onPaneClick={(event) => {
            if (event.detail === 2) {
              openCommandPalette(event)
              return
            }
            setSelectedNodeId(null)
            setNodeContextMenu(null)
          }}
          onNodeContextMenu={(event, node) => {
            event.preventDefault()
            setSelectedNodeId(node.id)
            setNodeContextMenu({
              nodeId: node.id,
              screenX: Math.min(event.clientX, window.innerWidth - 220),
              screenY: Math.min(event.clientY, window.innerHeight - 190),
            })
          }}
          onMove={(_, viewport) => setFlowViewport(viewport)}
          deleteKeyCode={['Backspace', 'Delete']}
          connectOnClick
          defaultViewport={initialViewport}
          minZoom={0.1}
          maxZoom={3}
          snapToGrid
          snapGrid={[10, 10]}
          panActivationKeyCode="Space"
          selectionKeyCode="Shift"
        >
          <Background gap={28} size={1.2} color="rgba(156, 168, 186, 0.16)" />
          <MiniMap pannable zoomable />
          <Controls />
        </ReactFlow>
        {commandPalette?.open ? (
          <div
            className="command-palette"
            style={{
              left: Math.min(commandPalette.screenX, window.innerWidth - 360),
              top: Math.min(commandPalette.screenY, window.innerHeight - 260),
            }}
          >
            <input
              autoFocus
              value={commandPalette.query}
              onChange={(event) => setCommandPalette((current) => current ? { ...current, query: event.target.value } : current)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && paletteItems[0]) runPaletteItem(paletteItems[0])
              }}
              placeholder="搜索节点，例如：提示词、图片生成"
            />
            <div className="command-list">
              {paletteItems.map((item) => {
                const Icon = item.icon
                return (
                  <button key={item.id} onClick={() => runPaletteItem(item)}>
                    <Icon size={17} />
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.desc}</small>
                    </span>
                  </button>
                )
              })}
              {!paletteItems.length ? <p>没有匹配的节点</p> : null}
            </div>
          </div>
        ) : null}
        {nodeContextMenu ? (
          <div
            className="node-context-menu"
            style={{ left: nodeContextMenu.screenX, top: nodeContextMenu.screenY }}
          >
            <button onClick={() => {
              toggleBypassNode(nodeContextMenu.nodeId)
              setNodeContextMenu(null)
            }}>
              跳过 / 静音
            </button>
            <button onClick={() => {
              const target = flowInstance?.screenToFlowPosition(lastPointerPositionRef.current, { snapToGrid: true })
              duplicateNode(nodeContextMenu.nodeId, target)
              setNodeContextMenu(null)
            }}>
              克隆节点
            </button>
            <button onClick={() => {
              disconnectNode(nodeContextMenu.nodeId)
              setNodeContextMenu(null)
            }}>
              断开所有连接
            </button>
            <button className="danger" onClick={() => {
              deleteNode(nodeContextMenu.nodeId)
              setNodeContextMenu(null)
            }}>
              删除节点
            </button>
          </div>
        ) : null}
        <aside className="canvas-inspector">
          <div className="inspector-section">
                <p className="eyebrow">Director Review</p>
                <h2>导演审核</h2>
            <div className="inspector-shot-preview">
              {getCurrentImageUrl(shotQuery.data) ? (
                <img src={getCurrentImageUrl(shotQuery.data) ?? ''} alt="当前镜头" />
              ) : (
                <div><Eye size={18} /> 暂无成片</div>
              )}
            </div>
          </div>
          <div className="inspector-grid">
            <span><strong>{canvasStats.promptCount}</strong>提示词</span>
            <span><strong>{canvasStats.assetCount}</strong>资产</span>
            <span><strong>{canvasStats.generateCount}</strong>生成器</span>
            <span><strong>{canvasStats.resultCount}</strong>结果</span>
          </div>
          <div className="inspector-section">
            <p className="eyebrow">Selected</p>
            <h3>{selectedNodeLabel}</h3>
              <p>{selectedNode ? '可以继续生成、添加参考、复制或断开。' : '点击分镜卡、参考图或生成结果后，这里会变成当前对象的助手面板。'}</p>
          </div>
          <div className="inspector-section">
              <p className="eyebrow">Shot Flow</p>
            <ol className="review-steps">
              <li className="done"><span /> 分镜表格已生成</li>
              <li className={canvasStats.assetCount ? 'done' : ''}><span /> 资产绑定</li>
              <li className={canvasStats.resultCount ? 'done' : ''}><span /> 分镜精修</li>
              <li><span /> 导演审核</li>
            </ol>
          </div>
          <button
            className="primary-button inspector-action"
            onClick={() => {
              setAssetAttachTargetId(dockGenerateNodeId)
              setAssetDrawerOpen(true)
            }}
          >
            <MessageSquareText size={16} />
            添加参考素材
          </button>
        </aside>
        {shouldShowNodeDock ? <div className="prompt-dock node-dock" style={selectedDockStyle}>
          <div className="prompt-dock-assets">
            <button
              className="asset-chip"
              onClick={() => {
                setAssetAttachTargetId(dockGenerateNodeId)
                setAssetDrawerOpen(true)
              }}
              disabled={!dockGenerateNodeId}
              title={dockGenerateNodeId ? '添加参考素材并自动连接' : '先连接到图片生成节点'}
            >
              +
            </button>
            <span className="asset-chip muted">参考图</span>
            <span className="asset-chip muted">角色</span>
            <span className="asset-chip muted">场景</span>
            {selectedMaterialCount ? <span className="asset-chip active">已连 {selectedMaterialCount}</span> : null}
          </div>
          <textarea
            value={composerPrompt}
            onChange={(event) => {
              setComposerPrompt(event.target.value)
              if (selectedNode?.type === 'prompt') handlePromptChange(selectedNode.id, event.target.value)
            }}
            placeholder="输入制作提示词，或从提示词节点连到图片生成节点..."
          />
          <div className="prompt-dock-footer">
            <select value={composerModel} onChange={(event) => {
              const nextModel = event.target.value as ImageModel
              setComposerModel(nextModel)
              setComposerImageSize(nextModel === 'nano-banana' ? '2K' : '1024x1024')
              if (selectedNode?.type === 'imageGenerate') handleModelChange(selectedNode.id, nextModel)
            }}>
              <option value="nano-banana">Nano Banana</option>
              <option value="gpt-image-2">GPT Image 2</option>
            </select>
            {composerModel === 'nano-banana' ? (
              <>
                <select value={composerAspectRatio} onChange={(event) => {
                  const next = event.target.value as ImageAspectRatio
                  setComposerAspectRatio(next)
                  if (selectedNode?.type === 'imageGenerate') handleAspectRatioChange(selectedNode.id, next)
                }}>
                  <option value="16:9">16:9</option>
                  <option value="9:16">9:16</option>
                  <option value="1:1">1:1</option>
                  <option value="21:9">21:9</option>
                </select>
                <select value={composerImageSize} onChange={(event) => {
                  setComposerImageSize(event.target.value)
                  if (selectedNode?.type === 'imageGenerate') handleImageSizeChange(selectedNode.id, event.target.value)
                }}>
                  <option value="1K">1K</option>
                  <option value="2K">2K</option>
                  <option value="4K">4K</option>
                </select>
              </>
            ) : (
              <select value={composerImageSize} onChange={(event) => {
                setComposerImageSize(event.target.value)
                if (selectedNode?.type === 'imageGenerate') handleImageSizeChange(selectedNode.id, event.target.value)
              }}>
                <option value="1024x1024">1024 x 1024</option>
                <option value="1536x1024">1536 x 1024</option>
                <option value="1024x1536">1024 x 1536</option>
              </select>
            )}
            <select value={String(composerExecutionCount)} onChange={(event) => {
              const next = Number(event.target.value)
              setComposerExecutionCount(next)
              if (selectedNode?.type === 'imageGenerate') handleExecutionCountChange(selectedNode.id, next)
            }}>
              <option value="1">1x</option>
              <option value="2">2x</option>
              <option value="3">3x</option>
              <option value="4">4x</option>
            </select>
            <button
              className="ghost-button"
              type="button"
              onClick={() => {
                const optimized = optimizePrompt(composerPrompt, shotQuery.data?.prompt ?? '')
                setComposerPrompt(optimized)
                if (selectedNodeId) handlePromptChange(selectedNodeId, optimized)
              }}
            >
              <WandSparkles size={15} />
              优化
            </button>
            <button className="primary-button run-button" disabled={!composerPrompt.trim() || generateMutation.isPending} onClick={handleComposerGenerate}>
              <Sparkles size={17} />
              {generateMutation.isPending ? '提交中' : '生成'}
            </button>
          </div>
        </div> : null}
        {assetDrawerOpen ? (
          <aside className="asset-drawer">
            <div className="asset-drawer-head">
              <div>
                <p className="eyebrow">Reference Assets</p>
                <h2>素材库</h2>
              </div>
              <button className="ghost-button" onClick={() => setAssetDrawerOpen(false)}>关闭</button>
            </div>
            <div className="asset-filter-row">
              {([
                ['all', '全部'],
                ['character', '角色'],
                ['scene', '场景'],
                ['prop', '道具'],
              ] as Array<[AssetType | 'all', string]>).map(([value, label]) => (
                <button
                  key={value}
                  className={assetFilter === value ? 'primary-button small' : 'ghost-button small'}
                  onClick={() => setAssetFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="asset-grid">
              {visibleAssets.map((asset) => (
                <button key={asset.id} className="asset-card" onClick={() => addAssetNode(asset)}>
                  <img src={`/images/refs/${asset.filename}`} alt={asset.name} />
                  <span>{asset.name}</span>
                </button>
              ))}
              {!visibleAssets.length ? <div className="empty-assets">暂无素材</div> : null}
            </div>
          </aside>
        ) : null}
      </section>
    </main>
  )
}
