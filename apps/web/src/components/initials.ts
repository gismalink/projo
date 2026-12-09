export function toInitials(fullName: string) {
  const [first, second] = fullName.trim().split(/\s+/);
  return (second ? first[0] + second[0] : first.slice(0, 2)).toUpperCase();
}
