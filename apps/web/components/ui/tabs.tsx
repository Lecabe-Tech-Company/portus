'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

/** Abas sobre uma linha: a escolhida ganha um traço em cobre. Setas navegam entre abas. */
export const Tabs = TabsPrimitive.Root;

export const TabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      'flex h-10 w-full max-w-full items-stretch gap-6 overflow-x-auto overflow-y-hidden border-b border-[var(--border-field)] text-[var(--muted)] [scrollbar-width:none] max-sm:gap-4',
      className,
    )}
    {...props}
  />
));
TabsList.displayName = 'TabsList';

export const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-[14px] font-[475] hover:text-[var(--title)] focus-visible:-outline-offset-2',
      "after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:scale-x-0 after:bg-[var(--accent)] after:transition-transform after:duration-300 after:ease-[cubic-bezier(.2,.8,.2,1)] after:content-['']",
      'disabled:pointer-events-none disabled:opacity-50',
      'data-[state=active]:font-semibold data-[state=active]:text-[var(--title)] data-[state=active]:after:scale-x-100',
      "[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = 'TabsTrigger';

export const TabsContent = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content> & { fill?: boolean }
>(({ className, children, fill, ...props }, ref) => (
  <TabsPrimitive.Content ref={ref} className={cn('outline-none', fill && 'flex min-h-0 flex-1 flex-col', className)} {...props}>
    {/* Radix monta só a aba ativa: a troca entra com um fade curto. */}
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16, ease: 'easeOut' }} className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}>
      {children}
    </motion.div>
  </TabsPrimitive.Content>
));
TabsContent.displayName = 'TabsContent';
