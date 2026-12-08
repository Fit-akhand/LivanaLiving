// How a visit moves a lead along. A booked, joined or closed lead is not moved back by a visit.
export const statusAfterVisit = (current, outcome) => {
  if (['BOOKED', 'CONVERTED', 'LOST'].includes(current)) return current
  if (['LIKED', 'THINKING', 'NOT_LIKED'].includes(outcome)) return 'VISITED'
  if (outcome === 'PLANNED') return current === 'VISITED' ? current : 'VISIT_SCHEDULED'
  // Did not turn up: back to being followed up.
  return current === 'VISIT_SCHEDULED' ? 'CONTACTED' : current
}
