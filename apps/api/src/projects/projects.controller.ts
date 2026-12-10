import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, ParseIntPipe, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AppRoleValue, Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AddProjectMemberDto } from './dto/add-project-member.dto';
import { CopyProjectDto } from './dto/copy-project.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectsService } from './projects.service';

type AuthenticatedRequest = {
  user: {
    workspaceId: string;
    role: AppRoleValue;
    userId: string;
  };
};

@Controller('projects')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(req.user, dto);
  }

  @Get()
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR, AppRoleValue.VIEWER, AppRoleValue.FINANCE)
  findAll(@Req() req: AuthenticatedRequest) {
    return this.projectsService.findAll(req.user.workspaceId);
  }

  @Get('year/:year/details')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR, AppRoleValue.VIEWER, AppRoleValue.FINANCE)
  yearDetails(@Req() req: AuthenticatedRequest, @Param('year', ParseIntPipe) year: number) {
    return this.projectsService.yearDetails(req.user.workspaceId, year, [AppRoleValue.ADMIN, AppRoleValue.FINANCE].includes(req.user.role));
  }

  @Get(':id')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR, AppRoleValue.VIEWER, AppRoleValue.FINANCE)
  findOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectsService.findOne(req.user.workspaceId, id, [AppRoleValue.ADMIN, AppRoleValue.FINANCE].includes(req.user.role));
  }

  @Get(':id/members')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR, AppRoleValue.VIEWER, AppRoleValue.FINANCE)
  listMembers(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectsService.listMembers(req.user.workspaceId, id);
  }

  @Post(':id/members')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  addMember(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AddProjectMemberDto) {
    return this.projectsService.addMember(req.user, id, dto.employeeId);
  }

  @Delete(':id/members/:employeeId')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  removeMember(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('employeeId') employeeId: string) {
    return this.projectsService.removeMember(req.user, id, employeeId);
  }

  @Patch(':id')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query('version') version: string, @Body() dto: UpdateProjectDto) {
    return this.projectsService.update(req.user, id, dto, Number(version));
  }

  @Post(':id/copy')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  copy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: CopyProjectDto) {
    return this.projectsService.copy(req.user, id, dto.name);
  }

  @Delete(':id')
  @Roles(AppRoleValue.ADMIN, AppRoleValue.EDITOR)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query('version') version: string) {
    return this.projectsService.remove(req.user, id, Number(version));
  }
}
