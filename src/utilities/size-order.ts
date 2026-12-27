const APPAREL_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

// Display order: apparel letters first (S < M < L), then numeric sizes ascending, then anything else A–Z.
export class SizeOrder {
  static compare(a: string, b: string): number {
    const rankA = SizeOrder.rank(a)
    const rankB = SizeOrder.rank(b)
    if (rankA.group !== rankB.group) return rankA.group - rankB.group
    if (rankA.value !== rankB.value) return rankA.value - rankB.value
    return a.localeCompare(b)
  }

  static distinctSorted(sizes: string[]): string[] {
    return [...new Set(sizes)].sort(SizeOrder.compare)
  }

  private static rank(size: string) {
    const apparelIndex = APPAREL_ORDER.indexOf(size.toUpperCase())
    if (apparelIndex >= 0) return { group: 0, value: apparelIndex }
    const numeric = Number(size)
    if (Number.isFinite(numeric)) return { group: 1, value: numeric }
    return { group: 2, value: 0 }
  }
}
