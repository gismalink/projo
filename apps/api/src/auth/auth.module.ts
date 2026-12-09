import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { PlanPresenceController } from './plan-presence.controller';
import { PlanPresenceService } from './plan-presence.service';
import { SsoController } from './sso.controller';
import { resolveJwtConfig } from './jwt.config';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => resolveJwtConfig(configService),
    }),
  ],
  controllers: [AuthController, SsoController, PlanPresenceController],
  providers: [AuthService, JwtStrategy, PlanPresenceService],
  exports: [AuthService],
})
export class AuthModule {}
