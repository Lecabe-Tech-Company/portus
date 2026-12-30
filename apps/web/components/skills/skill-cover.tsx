import { motion } from 'motion/react';

/** Capa em líquen: o que é e para que serve, antes de qualquer configuração. */
export function SkillCover({ title, description, meta }: { title: string; description?: string; meta: string }) {
  return (
    <motion.header initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.24, ease: 'easeOut' }}
      className="@container shrink-0 rounded-[var(--radius-tile)] bg-[var(--lichen)] p-4 text-[var(--graphite)] lg:px-8 lg:py-6">
      <p className="text-[13px] leading-5 [overflow-wrap:anywhere]">{meta}</p>
      <h2 className="mt-2 text-balance break-words text-[clamp(24px,5cqi,40px)] leading-tight">{title}</h2>
      {description && <p className="mt-2 line-clamp-3 max-w-[80ch] text-[14px] leading-5 lg:text-[16px] lg:leading-6" title={description}>{description}</p>}
    </motion.header>
  );
}
