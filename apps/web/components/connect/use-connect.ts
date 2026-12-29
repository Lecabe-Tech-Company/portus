'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';
import { reconnectHref } from '@/components/connector/connector-summary';
import { diagnoseConnector } from '@/components/connector/diagnosis';
import { ApiError, api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { InstallationDetail, OAuthRegistrationInfo } from '@/lib/types';
import {
  availableMethods, createBody, currentMethod, initialValues, isHttps, isLogin, nameFromUrl, savedCredential, updateBody, validate,
  type ConnectErrors, type ConnectMethod, type ConnectTarget, type ConnectValues,
} from './connect-model';

const POLL_MS = 1500;
const POLL_TRIES = 60;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type ConnectPhase = 'form' | 'saving' | 'testing' | 'done';
export type ServerFinding = 'oauth' | 'app' | 'unknown';

/** Estado e envio da tela de conexão. O mesmo caminho serve para conectar, reconectar e adicionar por URL. */
export function useConnect(target: ConnectTarget, reloadTarget?: () => Promise<unknown>) {
  const router = useRouter();
  const [values, setValues] = useState(() => initialValues(target));
  const [slugTouched, setSlugTouched] = useState(false);
  const [chosen, setChosen] = useState<ConnectMethod | null>(null);
  const [changing, setChanging] = useState(false);
  const [errors, setErrors] = useState<ConnectErrors>({});
  const [phase, setPhase] = useState<ConnectPhase>('form');
  const [result, setResult] = useState<InstallationDetail | null>(null);
  const [finding, setFinding] = useState<ServerFinding | null>(null);
  const { registration, checking, verifyUrl, clear } = useRegistration(target);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // Voltar do provedor pelo navegador pode reabrir esta tela congelada no meio do login.
    const onShow = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    window.addEventListener('pageshow', onShow);
    return () => {
      alive.current = false;
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  const methods = useMemo(() => availableMethods(target, registration), [target, registration]);
  const usual = target.kind === 'installed' ? currentMethod(target.inst) : null;
  // O login automático não serve quando o provedor exige um app; já abre na forma que resolve.
  const suggested = registration?.needsClient && (usual === 'oauth' || !usual) ? 'app' : usual;
  const method = [chosen, suggested].find((option) => option && methods.includes(option)) ?? methods[0];
  const savedText = changing ? null : savedCredential(target, method);

  function edit(patch: Partial<ConnectValues>) {
    setErrors({});
    if (patch.url !== undefined) {
      setFinding(null);
      clear();
    }
    if (patch.slug !== undefined) setSlugTouched(true);
    setValues((current) => ({ ...current, ...patch, ...(patch.name !== undefined && !slugTouched ? { slug: slugify(patch.name) } : {}) }));
  }

  function pick(next: ConnectMethod) {
    setChosen(next);
    setChanging(false);
    setErrors({});
  }

  /** Pergunta ao servidor se ele usa login OAuth e já deixa a forma certa escolhida. */
  async function verify(): Promise<ServerFinding | null> {
    if (!isHttps(values.url)) {
      setErrors({ url: 'Informe um endereço que comece com https://.' });
      return null;
    }
    setErrors({});
    try {
      const info = await verifyUrl(values.url.trim());
      const found = info.mode === 'unknown' ? 'unknown' : info.needsClient ? 'app' : 'oauth';
      setFinding(found);
      if (found !== 'unknown') setChosen(found);
      if (!values.name.trim()) edit({ name: nameFromUrl(values.url) });
      return found;
    } catch (err) {
      setErrors({ url: fieldErrors(err).url ?? errorMessage(err) });
      return null;
    }
  }

  async function submit() {
    const invalid = validate(target, method, values, registration, Boolean(savedText));
    if (Object.keys(invalid).length) return setErrors(invalid);
    // Login sem ter verificado antes: descobre se falta um app próprio enquanto nada foi criado.
    if (target.kind === 'url' && method === 'oauth' && !finding) {
      const found = await verify();
      if (found !== 'oauth') return;
    }
    setErrors({});
    setPhase('saving');
    let id = target.kind === 'installed' ? target.inst.id : null;
    try {
      if (target.kind === 'installed') {
        const changes = updateBody(target.inst, method, values, Boolean(savedText));
        // Desativado não testa nem busca ferramentas; reconectar também religa.
        const body = target.inst.status === 'disabled' ? { ...changes, enabled: true } : changes;
        if (body) await api.patch(`/installations/${id}`, body);
      } else {
        id = (await api.post<{ id: string }>('/installations', createBody(target, method, values))).id;
      }
      setPhase('testing');
      const inst = isLogin(method) ? await login(id!) : await test(id!, target.kind === 'installed');
      if (!inst || !alive.current) return;
      if (inst.status === 'ok') {
        setResult(inst);
        setPhase('done');
        return;
      }
      throw new ApiError(502, diagnoseConnector(inst)?.text ?? 'O conector foi salvo, mas não respondeu.');
    } catch (err) {
      if (alive.current) await recover(err, id);
    }
  }

  /** O que já foi criado continua na tela de reconexão; o que nem saiu daqui volta para o formulário. */
  async function recover(err: unknown, id: string | null) {
    const fields = fieldErrors(err);
    if (target.kind !== 'installed' && id) {
      toast.error(errorMessage(err));
      return router.replace(reconnectHref(id));
    }
    if (err instanceof ApiError && err.code === 'oauth_client_required') setChosen('app');
    // Erro de campo aparece no próprio campo; o resto fica ao lado do botão até a próxima tentativa.
    setErrors(Object.keys(fields).length ? fields : { form: errorMessage(err) });
    await reloadTarget?.();
    setPhase('form');
  }

  return {
    values, edit, method, methods, pick, usual, suggested, errors, phase, result, finding, registration, checking, verify, submit,
    savedText, change: () => setChanging(true),
  };
}

export type ConnectState = ReturnType<typeof useConnect>;

/** Abre o login do provedor. Só volta com um valor quando o acesso guardado ainda servia. */
async function login(id: string) {
  const { authorizationUrl } = await api.post<{ authorizationUrl?: string }>(`/installations/${id}/oauth/start`);
  if (!authorizationUrl) return api.get<InstallationDetail>(`/installations/${id}`);
  // Se a pessoa voltar sem concluir, cai na reconexão deste conector, e não em um formulário vazio.
  window.history.replaceState(null, '', reconnectHref(id));
  window.location.href = authorizationUrl;
  return null;
}

async function test(id: string, existing: boolean) {
  if (existing) return api.post<InstallationDetail>(`/installations/${id}/refresh`);
  // Conector novo: a API testa em segundo plano, e um pacote pode levar até um minuto na primeira vez.
  let inst = await api.get<InstallationDetail>(`/installations/${id}`);
  for (let i = 0; inst.status === 'pending' && i < POLL_TRIES; i++) {
    await pause(POLL_MS);
    inst = await api.get<InstallationDetail>(`/installations/${id}`);
  }
  return inst;
}

/** Se o provedor cadastra o Plugway sozinho ou exige um app próprio. Falha na consulta não impede a conexão. */
function useRegistration(target: ConnectTarget) {
  const lookup =
    target.kind === 'catalog' && target.template.upstreamAuth === 'oauth' && !target.template.hasStaticOAuthClient ? { templateId: target.template.id } :
    target.kind === 'installed' && target.inst.upstreamAuth === 'oauth' ? { installationId: target.inst.id } : null;
  const key = lookup && JSON.stringify(lookup);
  const [registration, setRegistration] = useState<OAuthRegistrationInfo | null>(null);
  const [checking, setChecking] = useState(Boolean(lookup));

  useEffect(() => {
    if (!key) return setChecking(false);
    let current = true;
    const { templateId, installationId } = JSON.parse(key) as { templateId?: string; installationId?: string };
    const request = installationId
      ? api.get<OAuthRegistrationInfo>(`/installations/${installationId}/oauth/registration`)
      : api.post<OAuthRegistrationInfo>('/installations/oauth/probe', { templateId });
    request.then((info) => current && setRegistration(info)).catch(() => undefined).finally(() => current && setChecking(false));
    return () => {
      current = false;
    };
  }, [key]);

  async function verifyUrl(url: string) {
    setChecking(true);
    try {
      const info = await api.post<OAuthRegistrationInfo>('/installations/oauth/probe', { url });
      setRegistration(info);
      return info;
    } finally {
      setChecking(false);
    }
  }

  return { registration, checking, verifyUrl, clear: () => target.kind === 'url' && setRegistration(null) };
}
