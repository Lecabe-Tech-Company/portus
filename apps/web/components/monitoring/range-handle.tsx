const STEP = 2;
const KEYS: Record<string, (position: number) => number> = {
  ArrowLeft: (position) => position - STEP,
  ArrowDown: (position) => position - STEP,
  ArrowRight: (position) => position + STEP,
  ArrowUp: (position) => position + STEP,
  Home: () => 0,
  End: () => 100,
};

/** Alça do período para teclado e leitor de tela. Fica invisível até receber foco; com o ponteiro, basta arrastar no gráfico. */
export function RangeHandle({ label, position, text, onMove }: {
  label: string;
  /** De 0 a 100, da esquerda para a direita. */
  position: number;
  text: string;
  onMove: (position: number) => void;
}) {
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(position)} aria-valuetext={text}
      onKeyDown={(event) => {
        const move = KEYS[event.key];
        if (!move) return;
        event.preventDefault();
        onMove(Math.min(100, Math.max(0, move(position))));
      }}
      style={{ left: `${position}%` }}
      className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 rounded-full opacity-0 focus-visible:bg-[var(--accent-strong)] focus-visible:opacity-100" />
  );
}
