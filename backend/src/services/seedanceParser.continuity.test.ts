import assert from 'node:assert/strict'
import test from 'node:test'
import { validateWorkflowStructure } from './seedanceParser.js'

const prompt = [
  '【视觉风格】三维动画',
  '【资产引用】参考资产',
  '【连续性承接】承接上一镜头',
  '【镜头列表】（共 1 个镜头，总时长 5 秒）',
  '镜头1（0-5秒） 近景，角色表演。',
  '【声音总设计】环境音',
  '【禁止项】无水印',
  '【强制声明】仅包含剧情内容',
].join('\n')

function state(character: string) {
  return {
    character,
    opening_pose: '悬浮',
    opening_position: '画面中央',
    opening_facing: '面向镜头',
    opening_props: [],
    closing_pose: '悬浮',
    closing_position: '画面中央',
    closing_facing: '面向镜头',
    closing_props: [],
    transition_from_previous: '保持上一镜头状态',
  }
}

function sequence(options: {
  id: string
  sceneId: string
  sceneAsset: string
  present: string[]
  offscreen?: string[]
  exiting?: string[]
  referencedCharacters?: string[]
}) {
  const referencePack: Record<string, string> = { '@图片1': `${options.sceneAsset}场景资产图` }
  for (const [index, character] of (options.referencedCharacters ?? []).entries()) {
    referencePack[`@图片${index + 2}`] = `${character}角色资产图`
  }
  return {
    sequence_id: options.id,
    scene_id: options.sceneId,
    reference_pack: referencePack,
    seedance_prompt: prompt,
    continuity_state: {
      scene_continuity_id: options.sceneId,
      characters_present: options.present,
      characters_enter: [],
      characters_exit: options.exiting ?? [],
      characters_offscreen: options.offscreen ?? [],
      character_states: options.present.map(state),
    },
  }
}

test('画外角色保留连续性状态，但不强制占用参考图卡槽', () => {
  const workflow = {
    sequences: [sequence({
      id: 'SEQ01', sceneId: 'S1', sceneAsset: '宝石村广场',
      present: ['萤石', '黑曜石'], offscreen: ['黑曜石'], referencedCharacters: ['萤石'],
    })],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石', '黑曜石'])
  assert.equal(issues.some((issue) => issue.includes('黑曜石') && issue.includes('reference_pack')), false)
})

test('画面内角色有资产却漏绑时仍保持严格报错', () => {
  const workflow = {
    sequences: [sequence({
      id: 'SEQ01', sceneId: 'S1', sceneAsset: '宝石村广场',
      present: ['萤石', '黑曜石'], referencedCharacters: ['萤石'],
    })],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石', '黑曜石'])
  assert.equal(issues.some((issue) => issue.includes('黑曜石') && issue.includes('reference_pack')), true)
})

test('同一场次的不同实体地点不会被误判为角色无故消失', () => {
  const workflow = {
    sequences: [
      sequence({ id: 'SEQ05', sceneId: 'S3', sceneAsset: '宝石村小桥', present: ['萤石', '黑曜石'], referencedCharacters: ['萤石', '黑曜石'] }),
      sequence({ id: 'SEQ06', sceneId: 'S3', sceneAsset: '茶饮店门口', present: ['萤石', '冬眠'], exiting: ['黑曜石'], referencedCharacters: ['萤石', '冬眠'] }),
    ],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石', '黑曜石', '冬眠'])
  assert.equal(issues.some((issue) => issue.includes('黑曜石') && (issue.includes('离场角色') || issue.includes('无故消失'))), false)
})

test('同一实体地点内角色无故消失仍会阻断', () => {
  const workflow = {
    sequences: [
      sequence({ id: 'SEQ01', sceneId: 'S1', sceneAsset: '宝石村广场', present: ['萤石', '黑曜石'], referencedCharacters: ['萤石', '黑曜石'] }),
      sequence({ id: 'SEQ02', sceneId: 'S1', sceneAsset: '宝石村广场', present: ['萤石'], referencedCharacters: ['萤石'] }),
    ],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石', '黑曜石'])
  assert.equal(issues.some((issue) => issue.includes('黑曜石') && issue.includes('无故消失')), true)
})

test('同一实体地点内无效离场仍会阻断', () => {
  const workflow = {
    sequences: [
      sequence({ id: 'SEQ01', sceneId: 'S1', sceneAsset: '宝石村广场', present: ['萤石', '黑曜石'], referencedCharacters: ['萤石', '黑曜石'] }),
      sequence({ id: 'SEQ02', sceneId: 'S1', sceneAsset: '宝石村广场', present: ['萤石'], exiting: ['黑曜石'], referencedCharacters: ['萤石'] }),
    ],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石', '黑曜石'])
  assert.equal(issues.some((issue) => issue.includes('黑曜石') && issue.includes('离场角色')), true)
})
