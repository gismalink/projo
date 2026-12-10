import type { DepartmentItem } from '../api/client';

const palette = [
  '#2458A6', '#9E3D60', '#087465', '#8444A1', '#A64C13', '#3F7025',
  '#006A91', '#B12F38', '#6150B2', '#886315', '#277578', '#824E36',
];

export function withDepartmentColors(departments: DepartmentItem[]) {
  const colors = new Map<string, string>();
  const used = new Set<string>();
  const ordered = [...departments].sort((a, b) => a.id.localeCompare(b.id));
  for (const { id, colorHex } of ordered) {
    const color = colorHex?.toUpperCase();
    if (color && /^#[0-9A-F]{6}$/.test(color) && !used.has(color)) {
      used.add(color);
      colors.set(id, color);
    }
  }

  for (const { id } of ordered) {
    if (colors.has(id)) continue;
    // A stable starting slot keeps colors independent of list order and filtering.
    let hash = 0;
    for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    let color = palette[hash % palette.length];
    for (let offset = 1; used.has(color); offset++) {
      if (offset < palette.length) {
        color = palette[(hash + offset) % palette.length];
      } else {
        const rgb = ((hash + Math.imul(offset, 0x9e3779)) & 0x7f7f7f) | 0x202020;
        color = '#' + rgb.toString(16).toUpperCase();
      }
    }
    colors.set(id, color);
    used.add(color);
  }
  return departments.map(department => ({ ...department, colorHex: colors.get(department.id) }));
}
