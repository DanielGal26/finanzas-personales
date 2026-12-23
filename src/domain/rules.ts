import type { Category, CategoryRule } from './schema'
import { normalize } from './text'

/** Categoría sugerida para un comercio. Gana el texto más largo, por ser el más específico. */
export function suggestCategory(
  payee: string,
  kind: Category['kind'],
  rules: readonly CategoryRule[],
  categories: readonly Category[],
): string | null {
  const text = normalize(payee)
  if (!text.trim()) return null
  const active = new Set(categories.filter((c) => c.kind === kind && !c.archivedAt).map((c) => c.id))
  return (
    rules
      .filter((r) => active.has(r.categoryId) && text.includes(normalize(r.text.trim())))
      .sort((a, b) => b.text.length - a.text.length || a.createdAt.localeCompare(b.createdAt))[0]?.categoryId ?? null
  )
}
