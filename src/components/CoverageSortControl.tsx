import { useTranslation, type TranslationKey } from '../i18n'
import { COVERAGE_SORTS, type CoverageOrder, type CoverageSort } from '../utils/coverageSort'

const LABELS: Record<CoverageSort, TranslationKey> = {
  played: 'overview.sortPlayed', due: 'overview.sortDue', progress: 'overview.sortProgress', title: 'overview.sortTitle', size: 'overview.sortSize',
}
/** Ce que dit le bouton de sens : [sens naturel, sens inversé]. */
const DIRECTIONS: Record<CoverageSort, [TranslationKey, TranslationKey]> = {
  played: ['overview.orderRecent', 'overview.orderOldest'],
  due: ['overview.orderMost', 'overview.orderFewest'],
  progress: ['overview.orderMostAdvanced', 'overview.orderLeastAdvanced'],
  title: ['overview.orderAz', 'overview.orderZa'],
  size: ['overview.orderLargest', 'overview.orderSmallest'],
}

/** La liste « Trier par » et le bouton qui inverse le sens ; le bouton dit le sens en cours. Changer de critère repart du sens naturel. */
export function CoverageSortControl({ order, onChange }: { order: CoverageOrder; onChange: (order: CoverageOrder) => void }) {
  const { t } = useTranslation()
  const direction = t(DIRECTIONS[order.by][order.reversed ? 1 : 0])
  return <div className="overview-sort">
    <label>{t('overview.sortLabel')}
      <select value={order.by} onChange={(event) => onChange({ by: event.target.value as CoverageSort, reversed: false })}>
        {COVERAGE_SORTS.map((sort) => <option key={sort} value={sort}>{t(LABELS[sort])}</option>)}
      </select>
    </label>
    <button type="button" className="secondary" aria-label={t('overview.orderToggle', direction)} onClick={() => onChange({ ...order, reversed: !order.reversed })}>⇅ {direction}</button>
  </div>
}
