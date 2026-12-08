import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '../common/error-codes';
import { PrismaService } from '../common/prisma.service';
import { CreateSkillDto } from './dto/create-skill.dto';
import { UpdateSkillDto } from './dto/update-skill.dto';

const DEFAULT_SKILLS = [
  { name: 'C#', description: 'Core language for Unity and backend tooling' },
  { name: 'Unity', description: 'Unity engine development' },
  { name: 'UI Design', description: 'Interface design systems and layouts' },
  { name: 'UX Research', description: 'User research and UX validation' },
  { name: 'Node.js', description: 'Backend API development' },
  { name: 'SQL', description: 'Data modeling and query optimization' },
  { name: 'QA Automation', description: 'Automated testing and test pipelines' },
  { name: 'Product Analytics', description: 'Funnel and product metrics analysis' },
  { name: '3D Modeling', description: '3D modeling and asset production' },
];
const SHARED_SKILLS = { companyId: null, name: { in: DEFAULT_SKILLS.map(skill => skill.name) } };

@Injectable()
export class SkillsService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaultSkills() {
    await this.prisma.skill.createMany({ data: DEFAULT_SKILLS, skipDuplicates: true });
  }

  private async scope(workspaceId: string) {
    return this.prisma.workspace.findUniqueOrThrow({
      where: { id: workspaceId }, select: { companyId: true },
    });
  }

  async create(workspaceId: string, dto: CreateSkillDto) {
    const { companyId } = await this.scope(workspaceId);
    if (!companyId) throw new NotFoundException(ErrorCode.AUTH_COMPANY_NOT_FOUND);
    return this.prisma.skill.create({ data: { ...dto, companyId } });
  }

  async findAll(workspaceId: string) {
    const { companyId } = await this.scope(workspaceId);
    return this.prisma.skill.findMany({
      where: { OR: [{ companyId }, SHARED_SKILLS] },
      orderBy: { name: 'asc' },
      include: { _count: { select: { employees: {
        where: { employee: companyId ? { workspace: { companyId } } : { workspaceId } },
      } } } },
    });
  }

  private async editable(workspaceId: string, id: string) {
    const { companyId } = await this.scope(workspaceId);
    if (!companyId || !await this.prisma.skill.findFirst({ where: { id, companyId } })) {
      throw new NotFoundException(ErrorCode.SKILL_NOT_FOUND);
    }
  }

  async update(workspaceId: string, id: string, dto: UpdateSkillDto) {
    await this.editable(workspaceId, id);
    return this.prisma.skill.update({ where: { id }, data: dto });
  }

  async remove(workspaceId: string, id: string) {
    await this.editable(workspaceId, id);
    return this.prisma.skill.delete({ where: { id } });
  }

  private async checkAssignment(workspaceId: string, skillId: string, employeeId: string) {
    const { companyId } = await this.scope(workspaceId);
    const [skill, employee] = await Promise.all([
      this.prisma.skill.findFirst({ where: { id: skillId, OR: [{ companyId }, SHARED_SKILLS] }, select: { id: true } }),
      this.prisma.employee.findFirst({
        where: { id: employeeId, ...(companyId ? { workspace: { companyId } } : { workspaceId }) },
        select: { id: true },
      }),
    ]);
    if (!skill) throw new NotFoundException(ErrorCode.SKILL_NOT_FOUND);
    if (!employee) throw new NotFoundException(ErrorCode.EMPLOYEE_NOT_FOUND);
  }

  async assignToEmployee(workspaceId: string, skillId: string, employeeId: string) {
    await this.checkAssignment(workspaceId, skillId, employeeId);
    return this.prisma.employeeSkill.upsert({
      where: {
        employeeId_skillId: { employeeId, skillId },
      },
      update: {},
      create: { employeeId, skillId },
      include: {
        employee: {
          select: { id: true, fullName: true },
        },
        skill: true,
      },
    });
  }

  async unassignFromEmployee(workspaceId: string, skillId: string, employeeId: string) {
    await this.checkAssignment(workspaceId, skillId, employeeId);
    const assignment = await this.prisma.employeeSkill.findUnique({
      where: {
        employeeId_skillId: { employeeId, skillId },
      },
    });

    if (!assignment) {
      throw new NotFoundException(ErrorCode.SKILL_NOT_FOUND);
    }

    return this.prisma.employeeSkill.delete({
      where: {
        employeeId_skillId: { employeeId, skillId },
      },
    });
  }
}
