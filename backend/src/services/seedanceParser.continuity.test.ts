import assert from 'node:assert/strict'
import test from 'node:test'
import { extractScriptCues, strengthenSeedancePrompt, validateWorkflowStructure } from './seedanceParser.js'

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

test('同行格式的角色对白、OS、VO 会被完整提取', () => {
  const cues = extractScriptCues([
    '黑曜石（拿起琉璃珠）：好漂亮啊！',
    '手机（VO）：收钱包到账，五元。',
    '萤石（OS）：这是我的专属月亮。',
    '精灵图鉴：',
    '桃子（VO）：萤石精灵，来自宝石族。',
  ].join('\n'))
  assert.deepEqual(cues.map((cue) => [cue.speaker, cue.type, cue.text]), [
    ['黑曜石', 'dialogue', '好漂亮啊！'],
    ['手机', 'vo', '收钱包到账，五元'],
    ['萤石', 'os', '这是我的专属月亮'],
    ['桃子', 'vo', '萤石精灵，来自宝石族'],
  ])
})

test('质量门会拦截总时长不足、cue 漏失和图鉴未独立拆分', () => {
  const seq: any = sequence({
    id: 'SEQ01', sceneId: 'S1', sceneAsset: '宝石村广场',
    present: ['萤石'], referencedCharacters: ['萤石'],
  })
  seq.duration_seconds = 5
  const workflow = {
    estimated_total_duration_seconds: 20,
    sequence_count: 1,
    source_cues: [{ cue_id: 'cue_1', speaker: '桃子', type: 'vo', text: '萤石精灵，来自宝石族。她有一段很长的图鉴介绍。' }],
    required_special_sections: ['精灵图鉴'],
    shot_table: [{ shot_id: 'SH01' }, { shot_id: 'SH02' }],
    sequences: [{ ...seq, included_shots: ['SH01'], source_cues: ['cue_1'] }],
  }
  const issues = validateWorkflowStructure(workflow, ['萤石'])
  assert.equal(issues.some((issue) => issue.includes('总时长不足')), true)
  assert.equal(issues.some((issue) => issue.includes('漏掉镜头') && issue.includes('SH02')), true)
  assert.equal(issues.some((issue) => issue.includes('漏掉声音 cue')), true)
  assert.equal(issues.some((issue) => issue.includes('缺少独立') && issue.includes('精灵图鉴')), true)
})

test('声音总设计会收束为音效总结，不重复对白原文', () => {
  const normalized = strengthenSeedancePrompt([
    '【视觉风格】三维动画',
    '【资产引用】',
    '- @图片1 = 精灵花店场景资产图',
    '【镜头列表】（共 1 个镜头，总时长 5 秒）',
    '镜头1（0-5秒） 近景 平视·固定 — 冰麒麟看着通讯卡，指尖有灵力电流。',
    '        角色对白（口型同步）：冰麒麟「太像命令了。」',
    '        音效：灵力电流声，轻微呼吸停顿声。',
    '【声音总设计】',
    '角色对白（口型同步）：冰麒麟「太像命令了。」',
    '旁白OS（画外音，不要求角色张嘴）：桃子「她有点紧张。」',
    '【禁止项】无水印',
    '【强制声明】仅包含剧情内容',
  ].join('\n'))

  const soundSection = normalized.match(/【声音总设计】([\s\S]*?)(?=\n【|$)/u)?.[1] ?? ''
  assert.equal(/角色对白|旁白OS/u.test(soundSection), false)
  assert.equal(soundSection.includes('无背景音乐'), true)
  assert.equal(soundSection.includes('灵力'), true)
})
