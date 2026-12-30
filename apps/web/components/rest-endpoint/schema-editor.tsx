'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { schemaFromSample, schemaProblem } from './draft';
import { FormSection } from './section';

/** Formato em JSON Schema, escrito à mão ou deduzido de um exemplo. */
export function SchemaEditor({ id, title, description, value, onChange, error }: { id: string; title: string; description: string; value: string; onChange: (value: string) => void; error?: string }) {
  const [sampling, setSampling] = useState(false);
  const [sample, setSample] = useState('');
  const problem = schemaProblem(value);

  function generate() {
    try {
      onChange(JSON.stringify(schemaFromSample(JSON.parse(sample)), null, 2));
      setSampling(false);
      setSample('');
    } catch {
      toast.error('O exemplo não é um JSON válido.');
    }
  }

  return (
    <FormSection title={title} description={description} actions={(
      <>
        {value.trim() && !problem && !sampling && <Button type="button" variant="ghost" className="max-lg:h-10" onClick={() => onChange(JSON.stringify(JSON.parse(value), null, 2))}>Arrumar</Button>}
        <Button type="button" variant="outline" className="max-lg:h-10" aria-expanded={sampling} onClick={() => setSampling(!sampling)}><Sparkles aria-hidden="true" /> {sampling ? 'Voltar ao formato' : 'Criar de um exemplo'}</Button>
      </>
    )}>
      {sampling ? (
        <div className="grid justify-items-start gap-3 rounded-[var(--radius-tile)] bg-[var(--tile)] p-4">
          <FormField id={`${id}-sample`} label="Cole um exemplo em JSON" className="w-full">
            <Textarea autoFocus rows={8} spellCheck={false} className="code-block" placeholder='{"id": "ord_123", "total": 149.9}' value={sample} onChange={(event) => setSample(event.target.value)} />
          </FormField>
          <Button type="button" className="max-lg:h-10" onClick={generate} disabled={!sample.trim()}>Criar formato</Button>
        </div>
      ) : (
        <FormField id={id} label="Formato em JSON Schema" optional error={error ?? problem}>
          <Textarea rows={12} spellCheck={false} className="code-block" placeholder={'{\n  "type": "object",\n  "properties": {\n    "id": { "type": "string" }\n  }\n}'} value={value} onChange={(event) => onChange(event.target.value)} />
        </FormField>
      )}
    </FormSection>
  );
}
