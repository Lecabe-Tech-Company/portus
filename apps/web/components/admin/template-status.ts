import type { StatusTone } from '@/components/ui/badge';
import type { Template } from '@/lib/types';

export const TEMPLATE_STATUS: Record<Template['status'], { tone: StatusTone; label: string }> = {
  pending: { tone: 'warning', label: 'Em revisão' },
  approved: { tone: 'positive', label: 'Aprovado' },
  rejected: { tone: 'destructive', label: 'Recusado' },
};
