import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AppRoleValue, Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateSkillDto } from './dto/create-skill.dto';
import { UpdateSkillDto } from './dto/update-skill.dto';
import { SkillsService } from './skills.service';

type WorkspaceRequest = { user: { workspaceId: string } };

@Controller('skills')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SkillsController {
  constructor(private readonly skillsService: SkillsService) {}

  @Post()
  @Roles(AppRoleValue.ADMIN)
  create(@Req() req: WorkspaceRequest, @Body() dto: CreateSkillDto) {
    return this.skillsService.create(req.user.workspaceId, dto);
  }

  @Get()
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR, AppRoleValue.VIEWER, AppRoleValue.FINANCE)
  findAll(@Req() req: WorkspaceRequest) {
    return this.skillsService.findAll(req.user.workspaceId);
  }

  @Patch(':id')
  @Roles(AppRoleValue.ADMIN)
  update(@Req() req: WorkspaceRequest, @Param('id') id: string, @Body() dto: UpdateSkillDto) {
    return this.skillsService.update(req.user.workspaceId, id, dto);
  }

  @Delete(':id')
  @Roles(AppRoleValue.ADMIN)
  remove(@Req() req: WorkspaceRequest, @Param('id') id: string) {
    return this.skillsService.remove(req.user.workspaceId, id);
  }

  @Post(':id/employees/:employeeId')
  @Roles(AppRoleValue.ADMIN)
  assignToEmployee(@Req() req: WorkspaceRequest, @Param('id') id: string, @Param('employeeId') employeeId: string) {
    return this.skillsService.assignToEmployee(req.user.workspaceId, id, employeeId);
  }

  @Delete(':id/employees/:employeeId')
  @Roles(AppRoleValue.ADMIN)
  unassignFromEmployee(@Req() req: WorkspaceRequest, @Param('id') id: string, @Param('employeeId') employeeId: string) {
    return this.skillsService.unassignFromEmployee(req.user.workspaceId, id, employeeId);
  }
}
