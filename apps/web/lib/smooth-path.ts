/** Curva cúbica monótona: suaviza as quinas sem passar dos valores reais. O(n). */
export function smoothPath(points: readonly (readonly [x: number, y: number])[]) {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0] ?? 0;
    if (i === points.length - 1) return slopes[i - 1];
    const before = slopes[i - 1];
    const after = slopes[i];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.reduce((path, [x, y], i) => {
    if (!i) return `M${x},${y}`;
    const [px, py] = points[i - 1];
    const third = (x - px) / 3;
    return `${path}C${px + third},${py + tangents[i - 1] * third} ${x - third},${y - tangents[i] * third} ${x},${y}`;
  }, '');
}
