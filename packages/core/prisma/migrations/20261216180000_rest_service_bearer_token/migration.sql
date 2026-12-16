-- Adiciona suporte a Bearer Token fixo no cabeçalho em nível de serviço REST (RestService).
ALTER TYPE "RestServiceAuthType" ADD VALUE IF NOT EXISTS 'bearer_token';
