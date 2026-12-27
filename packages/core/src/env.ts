function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`variável de ambiente ${name} ausente`);
  return v;
}

export const env = {
  get appUrl() {
    return (process.env.APP_URL ?? 'http://localhost:8080').replace(/\/$/, '');
  },
  get encryptionKey() {
    return required('ENCRYPTION_KEY');
  },
  get runnerUrl() {
    return process.env.RUNNER_URL ?? 'http://plugway-runner:3003';
  },
  get runnerSecret() {
    return required('RUNNER_SHARED_SECRET');
  },
  get redisUrl() {
    return process.env.REDIS_URL ?? 'redis://localhost:6379';
  },
};
