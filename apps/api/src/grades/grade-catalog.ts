export const DEFAULT_GRADES = [
  { name: 'junior', colorHex: '#64B5F6' },
  { name: 'junior+', colorHex: '#42A5F5' },
  { name: 'middle', colorHex: '#4DB6AC' },
  { name: 'middle+', colorHex: '#26A69A' },
  { name: 'senior', colorHex: '#FFB74D' },
  { name: 'senior+', colorHex: '#FFA726' },
  { name: 'team lead', colorHex: '#BA68C8' },
  { name: 'head of', colorHex: '#9575CD' },
];

export const LEGACY_GRADE_RENAMES: Array<{ from: string; to: string }> = [
  { from: 'джу', to: 'junior' },
  { from: 'джун+', to: 'junior+' },
  { from: 'мидл', to: 'middle' },
  { from: 'мидл+', to: 'middle+' },
  { from: 'синьйор', to: 'senior' },
  { from: 'синьйор+', to: 'senior+' },
  { from: 'лид', to: 'team lead' },
  { from: 'рук-отдела', to: 'head of' },
];
