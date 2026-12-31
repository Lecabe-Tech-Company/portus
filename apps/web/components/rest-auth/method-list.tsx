import type { RestServiceAuthType } from '@/lib/types';

const METHODS: { value: RestServiceAuthType; label: string; text: string }[] = [
  { value: 'none', label: 'Sem token', text: 'Cada endpoint usa só os próprios cabeçalhos.' },
  { value: 'bearer_token', label: 'Token fixo', text: 'O mesmo token vai em toda chamada.' },
  { value: 'custom_token', label: 'Endereço de login', text: 'A API devolve um token quando recebe usuário e senha.' },
  { value: 'oauth2_client_credentials', label: 'OAuth do sistema', text: 'Client ID e secret, sem ninguém entrar.' },
  { value: 'oauth2_authorization_code', label: 'OAuth com login', text: 'Uma pessoa entra na conta do provedor uma vez.' },
];

/** Como a API reconhece quem chama. As setas andam entre as opções, como em qualquer grupo de rádio. */
export function MethodList({ value, onChange }: { value: RestServiceAuthType; onChange: (value: RestServiceAuthType) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[16px] leading-6 display text-[var(--title)]">Como a API reconhece você</legend>
      <div className="grid gap-1">
        {METHODS.map((method) => (
          <label key={method.value} className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] px-3 py-2 hover:bg-[var(--surface-hover)] has-checked:bg-[var(--selected)] has-checked:text-[var(--on-selected)] has-focus-visible:outline-2 has-focus-visible:outline-[var(--focus-ring)]">
            <input type="radio" name="auth-method" value={method.value} checked={value === method.value} onChange={() => onChange(method.value)} className="mt-1 size-4 shrink-0 accent-[var(--graphite)] outline-none in-data-[theme=dark]:accent-[var(--copper)]" />
            <span className="min-w-0 text-[13px] leading-5"><strong className="block text-[14px]">{method.label}</strong>{method.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
