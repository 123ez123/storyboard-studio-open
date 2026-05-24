import { listAssetEntities, type AssetEntityDetail } from './assetCatalogDb.js'
import type { Character, Prop, Scene, ShotTableRow } from '../types/index.js'

interface ProjectEntities {
  characters: Character[]
  scenes: Scene[]
  props: Prop[]
}

interface BindResult {
  rows: ShotTableRow[]
  boundCount: number
}

function normalizeName(value: string | undefined) {
  return (value ?? '')
    .toLowerCase()
    .replace(/[\s"'“”‘’【】[\]{}()（）:：,，.。_\-—/\\|]+/g, '')
    .trim()
}

function contextText(row: ShotTableRow) {
  return normalizeName(`${row.description} ${row.dialogue} ${row.prompt}`)
}

function explicitCharacterText(row: ShotTableRow) {
  return normalizeName(`${row.description} ${row.dialogue} ${row.prompt}`)
}

function entityNames(entity: AssetEntityDetail) {
  return [
    entity.display_name,
    ...entity.aliases.map((alias) => alias.alias),
  ].map(normalizeName).filter(Boolean)
}

function characterNames(character: Character) {
  return [character.name].map(normalizeName).filter(Boolean)
}

function findExplicitCharacters(row: ShotTableRow, characters: Character[]) {
  const text = explicitCharacterText(row)
  if (!text) return []
  return characters.filter((character) => (
    characterNames(character).some((name) => name.length >= 2 && text.includes(name))
  ))
}

function defaultVariantId(character: Character) {
  return character.default_variant_id
    ?? character.variants.find((variant) => variant.id === character.default_variant_id)?.id
    ?? character.variants[0]?.id
}

function syncExplicitCharacterBindings(row: ShotTableRow, characters: Character[]) {
  const explicitCharacters = findExplicitCharacters(row, characters)
  if (explicitCharacters.length === 0) return

  const explicitIds = new Set(explicitCharacters.map((character) => character.id))

  // 中文说明：LLM 有时会把提示词里出现的配角漏掉，只保留镜头描述里的主角。
  // 所以这里同时检查描述、对白和 prompt，只要明确写了角色名，就把对应角色图带进生成链路。
  row.character_bindings = row.character_bindings.filter((binding) => explicitIds.has(binding.character_id))

  const existingIds = new Set(row.character_bindings.map((binding) => binding.character_id))
  for (const character of explicitCharacters) {
    if (existingIds.has(character.id)) continue
    row.character_bindings.push({
      character_id: character.id,
      variant_id: defaultVariantId(character),
    })
  }
}

function matchEntity(sourceName: string | undefined, rowContext: string, candidates: AssetEntityDetail[], options: {
  allowContextFallback?: boolean
} = {}) {
  const source = normalizeName(sourceName)
  if (!source) return undefined

  let best: { entity: AssetEntityDetail; score: number } | undefined
  for (const entity of candidates) {
    const names = entityNames(entity)
    let score = 0

    for (const name of names) {
      if (!name) continue
      if (name === source) score = Math.max(score, 100)
      else if (source.includes(name) || name.includes(source)) score = Math.max(score, 86)
      else if (options.allowContextFallback && rowContext.includes(name) && name.length >= 2) score = Math.max(score, 58)
    }

    if (!best || score > best.score) {
      best = { entity, score }
    }
  }

  return best && best.score >= 58 ? best.entity : undefined
}

function chooseVariant(entity: AssetEntityDetail | undefined, rowContext: string) {
  if (!entity) return undefined

  let best: { id: string; score: number } | undefined
  for (const variant of entity.variants) {
    const words = [
      variant.name,
      variant.description,
      ...variant.tags,
    ].map(normalizeName).filter((word) => word.length >= 2)

    const score = words.some((word) => rowContext.includes(word)) ? 90 : 0
    if (!best || score > best.score) {
      best = { id: variant.id, score }
    }
  }

  if (best && best.score > 0) return best.id
  return entity.default_variant_id
    ?? entity.variants.find((variant) => variant.is_default)?.id
    ?? entity.variants[0]?.id
}

function collectPreferredFileId(entity: AssetEntityDetail | undefined, variantId: string | undefined) {
  if (!entity) return undefined
  const usableFiles = entity.files.filter((file) => {
    if (file.status === 'deprecated') return false
    if (!variantId) return !file.variant_id || file.variant_id === entity.default_variant_id
    return file.variant_id === variantId || (!file.variant_id && variantId === entity.default_variant_id)
  })
  return (usableFiles.find((file) => file.status === 'approved') ?? usableFiles[0])?.id
}

function addFileId(ids: Set<string>, entity: AssetEntityDetail | undefined, variantId: string | undefined) {
  const fileId = collectPreferredFileId(entity, variantId)
  if (fileId) ids.add(fileId)
}

function prependPromptMentions(prompt: string, names: string[]) {
  const unique = Array.from(new Set(names.map((name) => name.trim()).filter(Boolean)))
    .filter((name) => !prompt.includes(`@${name}`))
  if (unique.length === 0) return prompt
  return `参考${unique.map((name) => `@${name}`).join(' ')}。${prompt}`
}

export function bindShotRowsToAssetCatalog(rows: ShotTableRow[], projectEntities: ProjectEntities): BindResult {
  const catalog = listAssetEntities({ includeArchived: false })
  const characterAssets = catalog.filter((entity) => entity.type === 'character')
  const sceneAssets = catalog.filter((entity) => entity.type === 'scene')
  const propAssets = catalog.filter((entity) => entity.type === 'prop')
  let boundCount = 0

  const boundRows = rows.map((row) => {
    const next: ShotTableRow = {
      ...row,
      character_bindings: row.character_bindings.map((binding) => ({ ...binding })),
      prop_asset_bindings: { ...(row.prop_asset_bindings ?? {}) },
      asset_catalog_file_ids: [...(row.asset_catalog_file_ids ?? [])],
    }
    syncExplicitCharacterBindings(next, projectEntities.characters)
    const ctx = contextText(next)
    let rowBoundCount = 0

    // 这里做的是“预绑定”：自动填一个最可能的资产，后续在分镜表格里仍然可以人工修改。
    const scene = projectEntities.scenes.find((item) => item.id === next.scene_id)
    const matchedScene = matchEntity(scene?.name, ctx, sceneAssets)
    if (matchedScene) {
      next.scene_asset_entity_id = matchedScene.id
      next.scene_asset_variant_id = chooseVariant(matchedScene, ctx)
      boundCount++
      rowBoundCount++
    }

    for (const binding of next.character_bindings) {
      const character = projectEntities.characters.find((item) => item.id === binding.character_id)
      // 中文说明：角色绑定必须按角色名/别名精确靠近匹配，不能因为同一镜头文本里出现了别的角色，就把当前角色错绑过去。
      const matchedCharacter = matchEntity(character?.name, ctx, characterAssets)
      if (matchedCharacter) {
        binding.asset_entity_id = matchedCharacter.id
        binding.asset_variant_id = chooseVariant(matchedCharacter, ctx)
        boundCount++
        rowBoundCount++
      }
    }

    for (const propId of next.prop_ids) {
      const prop = projectEntities.props.find((item) => item.id === propId)
      const matchedProp = matchEntity(prop?.name, ctx, propAssets)
      if (matchedProp) {
        next.prop_asset_bindings![propId] = {
          asset_entity_id: matchedProp.id,
          asset_variant_id: chooseVariant(matchedProp, ctx),
        }
        boundCount++
        rowBoundCount++
      }
    }

    const fileIds = new Set(next.asset_catalog_file_ids)
    const mentionNames: string[] = []
    addFileId(fileIds, matchedScene, next.scene_asset_variant_id)
    if (matchedScene) mentionNames.push(matchedScene.display_name)
    for (const binding of next.character_bindings) {
      const entity = catalog.find((item) => item.id === binding.asset_entity_id)
      addFileId(fileIds, entity, binding.asset_variant_id)
      if (entity) mentionNames.push(entity.display_name)
    }
    for (const propId of next.prop_ids) {
      const binding = next.prop_asset_bindings?.[propId]
      const entity = catalog.find((item) => item.id === binding?.asset_entity_id)
      addFileId(fileIds, entity, binding?.asset_variant_id)
      if (entity) mentionNames.push(entity.display_name)
    }
    next.asset_catalog_file_ids = Array.from(fileIds)
    next.prompt = prependPromptMentions(next.prompt, mentionNames)
    next.asset_binding_status = rowBoundCount > 0 || next.asset_catalog_file_ids.length > 0 ? 'auto' : 'unbound'
    next.asset_binding_note = next.asset_binding_status === 'auto'
      ? '系统根据资产名称、别名和变体自动预绑定，请人工确认。'
      : '未匹配到资产库绑定。'

    return next
  })

  return { rows: boundRows, boundCount }
}
