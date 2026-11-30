import { Body, Controller, Delete, Get, Header, HttpCode, HttpException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { createStoredValue, listStoredValues, getStoredValue, updateStoredValue, removeStoredValue, StoredValueError, prisma, type User, type CreateStoredValueInput, type UpdateStoredValueInput } from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

const name = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
const kind = z.enum(['secret','variable']);
const description = z.string().max(500);
const value = z.string().max(8192);
const allowedOrigins = z.array(z.string().max(512)).max(50);
const revision = z.number().int().min(1).max(2147483647);
const create = z.object({name,kind,description:description.optional(),value,allowedOrigins:allowedOrigins.optional()}).strict();
const update = z.object({revision,description:description.optional(),value:value.optional(),allowedOrigins:allowedOrigins.optional()}).strict();
const remove = z.object({revision}).strict();

async function run<T>(fn:()=>Promise<T>):Promise<T>{
  try{return await fn();}
  catch(error){
    if(error instanceof StoredValueError){
      const status = error.code==='STORED_VALUE_NOT_FOUND'?404:
        ['STORED_VALUE_NAME_CONFLICT','STORED_VALUE_REVISION_CONFLICT','STORED_VALUE_IN_USE'].includes(error.code)?409:
        error.code==='STORED_VALUE_UNAVAILABLE'?503:400;
      throw new HttpException({message:error.message,code:error.code},status);
    }
    throw new HttpException({message:'Não foi possível acessar os valores armazenados.',code:'STORED_VALUE_UNAVAILABLE'},503);
  }
}

@Controller('stored-values')
export class StoredValuesController {
  @Get()
  @Header('Cache-Control','no-store')
  list(@CurrentUser() user:User,@Query('kind') filter?:string){
    return run(()=>listStoredValues(user.id,filter as 'secret'|'variable'|undefined));
  }
  @Post()
  @Header('Cache-Control','no-store')
  create(@CurrentUser() user:User,@Body(new ZodPipe(create)) input:CreateStoredValueInput){
    return run(()=>createStoredValue(user.id,input));
  }
  @Get(':id')
  @Header('Cache-Control','no-store')
  get(@CurrentUser() user:User,@Param('id',ParseUUIDPipe) id:string){
    return run(()=>getStoredValue(user.id,id));
  }
  @Patch(':id')
  @Header('Cache-Control','no-store')
  update(@CurrentUser() user:User,@Param('id',ParseUUIDPipe) id:string,@Body(new ZodPipe(update)) input:UpdateStoredValueInput){
    return run(()=>updateStoredValue(user.id,id,input));
  }
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user:User,@Param('id',ParseUUIDPipe) id:string,@Body(new ZodPipe(remove)) input:z.infer<typeof remove>){
    return run(()=>removeStoredValue(user.id,id,input.revision));
  }
  @Get(':id/where-used')
  @Header('Cache-Control','no-store')
  whereUsed(@CurrentUser() user:User,@Param('id',ParseUUIDPipe) id:string){
    return run(async()=>{
      await getStoredValue(user.id,id);
      const refs=await prisma.restEndpointStoredValueRef.findMany({
        where:{userId:user.id,storedValueId:id},
        select:{endpoint:{select:{id:true,slug:true,name:true,method:true,enabled:true}}},
        orderBy:{endpointId:'asc'},
      });
      return refs.map(r=>r.endpoint);
    });
  }
}
