import { Module } from '@nestjs/common';
import { BoardsModule } from '../boards/boards.module.js';
import { KeycloakUsersClient } from './keycloak-users.client.js';
import { SignUpController } from './sign-up.controller.js';

/** Sign-up from an invitation link (ADR 0035). */
@Module({
  imports: [BoardsModule],
  controllers: [SignUpController],
  providers: [KeycloakUsersClient],
})
export class SignUpModule {}
