import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  NetworkPolicyError, RestApiDefinitionError, SpecImportError,
  discoverApiSpecFromUrl, parseApiSpec, saveRestApiDefinition, type RestApiDefinitionInput, type User,
} from '@plugway/core';
import { previewOfficialRestPreset } from './official-rest-presets';

export type ImportPreviewInput =
  | { mode: 'url'; url: string; headers?: Record<string, string> }
  | { mode: 'document'; content: string }
  | { mode: 'official'; slug: string };

@Injectable()
export class RestImportService {
  async preview(user: User, input: ImportPreviewInput) {
    let previewResult;
    try {
      if (input.mode === 'url') {
        const discovered = await discoverApiSpecFromUrl(input.url, { headers: input.headers });
        previewResult = discovered.preview;
      } else if (input.mode === 'document') {
        previewResult = parseApiSpec(input.content);
      } else {
        previewResult = previewOfficialRestPreset(input.slug);
        if (!previewResult) throw new NotFoundException('API oficial não encontrada no catálogo.');
      }
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      if (err instanceof SpecImportError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      if (err instanceof NetworkPolicyError) {
        throw new BadRequestException({ message: err.message, code: err.code });
      }
      throw new BadRequestException({ message: 'Não foi possível analisar a especificação da API.', code: 'SPEC_PARSE_FAILED' });
    }

    return {
      ...previewResult,
      operations: previewResult.operations.map(op => ({ ...op, slugConflict: false })),
      matchedService: null,
      maxCommitOperations: null,
    };
  }

  async commit(user: User, input: RestApiDefinitionInput) {
    try {
      return await saveRestApiDefinition(user.id, input);
    } catch (err) {
      if (!(err instanceof RestApiDefinitionError)) throw err;
      if (err.conflict) throw new ConflictException(err.message);
      throw new BadRequestException(err.message);
    }
  }
}
