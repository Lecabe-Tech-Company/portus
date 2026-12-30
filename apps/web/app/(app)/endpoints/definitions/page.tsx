import { redirect } from 'next/navigation';

/** Os modelos importados agora aparecem na página de APIs, com ou sem instância. Links antigos continuam funcionando. */
export default function ApiDefinitionsRedirect() {
  redirect('/endpoints');
}
