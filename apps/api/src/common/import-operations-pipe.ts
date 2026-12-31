import { BadRequestException } from '@nestjs/common';
import type { ZodSchema } from 'zod';
import { ZodPipe } from './zod';

export const MAX_IMPORT_OPERATIONS = 1000;

export class ImportOperationsPipe<T> extends ZodPipe<T> {
  constructor(schema: ZodSchema<T>) {
    super(schema);
  }

  transform(value: unknown): T {
    if (value && typeof value === 'object' && 'operations' in value
      && Array.isArray(value.operations) && value.operations.length > MAX_IMPORT_OPERATIONS) {
      throw new BadRequestException(`Selecione no máximo ${MAX_IMPORT_OPERATIONS} endpoints por importação.`);
    }
    return super.transform(value);
  }
}
