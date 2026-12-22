// 统一的节点标签解析与免费节点判定，供展示层与财务模块共享（避免循环依赖）

export function parseServerTags(tags?: string | null): string[] {
  if (!tags) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags.split(/[,，;；]/)) {
    const tag = raw.trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

export function isFreeServer(server: { tags?: string }): boolean {
  return parseServerTags(server.tags).includes('白嫖中')
}

// 列表展示层去除与当前可见分组胶囊完全同名的标签，保留原始数据与财务/搜索语义
export function filterDisplayTags(
  tags: string[],
  visibleGroup?: string | null
): string[] {
  const normalizedGroup = visibleGroup?.trim().toLowerCase()
  if (!normalizedGroup) return tags
  return tags.filter((tag) => tag.toLowerCase() !== normalizedGroup)
}
