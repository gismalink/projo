import { Module, OnModuleInit } from '@nestjs/common';
import { UsersService } from './users.service';
import { WorkspaceAccessService } from './workspace-access.service';

@Module({
  providers: [UsersService, WorkspaceAccessService],
  exports: [UsersService, WorkspaceAccessService],
})
export class UsersModule implements OnModuleInit {
  constructor(private readonly usersService: UsersService) {}

  async onModuleInit() {
    await this.usersService.ensureBootstrapAdmin();
  }
}
