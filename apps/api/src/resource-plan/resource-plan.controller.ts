import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { ResourceTransfer } from '@projo/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { suggestions } from './balance';
import { Actor, ResourcePlanService } from './resource-plan.service';
import { ResourceWorkbookService } from './workbook.service';
import { checkPercent } from './monthly';
import { exportWorkbook } from './workbook';

type Request = { user: Actor };
const fileUpload = FileInterceptor('file', { limits: { fileSize: 12 * 1024 * 1024, files: 1 } });
@Controller('resource-plan')
@UseGuards(JwtAuthGuard)
export class ResourcePlanController {
  constructor(
    private readonly plans: ResourcePlanService,
    private readonly books: ResourceWorkbookService,
  ) {}
  @Get(':year')
  read(@Req() r: Request, @Param('year', ParseIntPipe) year: number) {
    return this.plans.view(r.user, year);
  }
  @Patch(':year/cell')
  cell(
    @Req() r: Request,
    @Param('year', ParseIntPipe) year: number,
    @Body() b: Parameters<ResourcePlanService['cell']>[2],
  ) {
    return this.plans.cell(r.user, year, b);
  }
  @Patch(':year/settings')
  settings(
    @Req() r: Request,
    @Param('year', ParseIntPipe) year: number,
    @Body() b: Parameters<ResourcePlanService['settings']>[2],
  ) {
    return this.plans.settings(r.user, year, b);
  }
  @Patch('employee/:id/dates')
  dates(
    @Req() r: Request,
    @Param('id') id: string,
    @Body() b: Parameters<ResourcePlanService['employment']>[2],
  ) {
    return this.plans.employment(r.user, id, b);
  }
  @Get(':year/proposals/:month')
  async proposals(
    @Req() r: Request,
    @Param('year', ParseIntPipe) year: number,
    @Param('month', ParseIntPipe) month: number,
  ) {
    return suggestions(await this.plans.view(r.user, year), month);
  }
  @Post(':year/quote')
  async quote(@Req() r: Request, @Param('year', ParseIntPipe) year: number, @Body() b: ResourceTransfer) {
    checkPercent(b.amount);
    return (
      suggestions(await this.plans.view(r.user, year), b.month, b).find(
        (s) => s.projectId === b.projectId && s.from === b.from && s.to === b.to,
      ) ?? null
    );
  }
  @Post(':year/transfer')
  transfer(@Req() r: Request, @Param('year', ParseIntPipe) year: number, @Body() b: ResourceTransfer) {
    return this.plans.transfer(r.user, year, b);
  }
  @Post(':year/undo/:id')
  undo(@Req() r: Request, @Param('year', ParseIntPipe) year: number, @Param('id') id: string) {
    return this.plans.undo(r.user, year, id);
  }
  @Get(':year/export')
  async export(@Req() r: Request, @Param('year', ParseIntPipe) year: number, @Res() res: Response) {
    const buffer = await exportWorkbook(await this.plans.view(r.user, year, true));
    res
      .set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'attachment; filename="resource-plan-' + year + '.xlsx"',
      })
      .send(buffer);
  }
  @Post(':year/preview')
  @UseInterceptors(fileUpload)
  preview(
    @Req() r: Request,
    @Param('year', ParseIntPipe) year: number,
    @Body('destination') destination: string,
    @UploadedFile() f?: { buffer: Buffer },
  ) {
    return this.books.process(
      r.user,
      year,
      f?.buffer ?? Buffer.alloc(0),
      false,
      undefined,
      destination === 'new',
    );
  }
  @Post(':year/import')
  @UseInterceptors(fileUpload)
  import(
    @Req() r: Request,
    @Param('year', ParseIntPipe) year: number,
    @Body('digest') digest: string,
    @Body('destination') destination: string,
    @UploadedFile() f?: { buffer: Buffer },
  ) {
    return this.books.process(
      r.user,
      year,
      f?.buffer ?? Buffer.alloc(0),
      true,
      digest,
      destination === 'new',
    );
  }
}
