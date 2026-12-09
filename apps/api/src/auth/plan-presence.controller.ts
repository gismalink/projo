import { Controller, Delete, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PlanPresenceService } from './plan-presence.service';

type PlanRequest = { user: { workspaceId: string; userId: string } };

@UseGuards(JwtAuthGuard)
@Controller('presence')
export class PlanPresenceController {
  constructor(private readonly presence: PlanPresenceService) {}

  @Post(':tabId')
  @HttpCode(200)
  visit(@Req() { user }: PlanRequest, @Param('tabId', ParseUUIDPipe) tabId: string) {
    return this.presence.visit(user.workspaceId, user.userId, tabId);
  }

  @Delete(':tabId')
  @HttpCode(204)
  leave(@Req() { user }: PlanRequest, @Param('tabId', ParseUUIDPipe) tabId: string) {
    return this.presence.leave(user.workspaceId, user.userId, tabId);
  }
}
